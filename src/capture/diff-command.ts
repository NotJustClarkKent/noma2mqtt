import { fetchAccountDevices, fetchLiveProperties, withCloudClient } from './capture-api';
import {
  DIFF_POLL_INTERVAL_SECONDS,
  DIFF_SETTLE_LIMIT_SECONDS,
  DIFF_STABLE_POLL_COUNT,
} from './capture-constants';
import { findCapturedDevice } from './captured-device';
import { findChanges, redactProperties } from './fingerprint';
import { printable } from './format';
import { formatObservation } from './observation-text';

import type { CaptureStore } from './capture-store';
import type {
  CaptureDependencies,
  CapturedProperty,
  CommandResult,
  LabelledObservation,
} from './capture-types';

export type DiffOptions = { waitSeconds: number } & (
  { mode: 'action'; label: string } | { mode: 'idle' }
);

const POLL_INTERVAL_MS = DIFF_POLL_INTERVAL_SECONDS * 1000;
const SETTLE_LIMIT_MS = DIFF_SETTLE_LIMIT_SECONDS * 1000;

interface WatchResult {
  finalProperties: CapturedProperty[];
  isSettled: boolean;
  firstChangeAtMs?: number;
  movedPropertyNames: string[];
}

interface WatchContext {
  dependencies: CaptureDependencies;
  baseline: CapturedProperty[];
  backgroundNames: ReadonlySet<string>;
  deadlineMs: number;
  poll(): Promise<CapturedProperty[]>;
}

/** Drops the properties known to move by themselves. */
function withoutBackground(properties: CapturedProperty[], names: ReadonlySet<string>) {
  return properties.filter((property) => !names.has(property.name));
}

/** Keeps only the properties known to move by themselves. */
function onlyBackground(properties: CapturedProperty[], names: ReadonlySet<string>) {
  return properties.filter((property) => names.has(property.name));
}

/** Polls until a non-background property differs from baseline and holds still, or the wait ends. */
async function watchForAction(context: WatchContext): Promise<WatchResult> {
  const { dependencies, baseline, backgroundNames, deadlineMs, poll } = context;
  const foreground = (properties: CapturedProperty[]) =>
    withoutBackground(properties, backgroundNames);

  /** Keeps polling until consecutive polls agree on the foreground values, or the settle limit passes. */
  async function settle(first: CapturedProperty[]): Promise<WatchResult> {
    const settleDeadlineMs = dependencies.now() + SETTLE_LIMIT_MS;
    let latest = first;
    let stablePollCount = 1;
    while (stablePollCount < DIFF_STABLE_POLL_COUNT) {
      if (dependencies.now() >= settleDeadlineMs) {
        return { finalProperties: latest, isSettled: false, movedPropertyNames: [] };
      }
      await dependencies.sleep(POLL_INTERVAL_MS);
      const next = await poll();
      const isUnchanged = findChanges(foreground(latest), foreground(next)).length === 0;
      stablePollCount = isUnchanged ? stablePollCount + 1 : 1;
      latest = next;
    }
    return { finalProperties: latest, isSettled: true, movedPropertyNames: [] };
  }

  let snapshot = await poll();
  for (;;) {
    if (findChanges(foreground(baseline), foreground(snapshot)).length > 0) {
      const firstChangeAtMs = dependencies.now();
      const settled = await settle(snapshot);
      if (findChanges(foreground(baseline), foreground(settled.finalProperties)).length > 0) {
        return { ...settled, firstChangeAtMs };
      }
      snapshot = settled.finalProperties;
    }

    const remainingMs = deadlineMs - dependencies.now();
    if (remainingMs <= 0) {
      return { finalProperties: snapshot, isSettled: true, movedPropertyNames: [] };
    }
    await dependencies.sleep(Math.min(POLL_INTERVAL_MS, remainingMs));
    snapshot = await poll();
  }
}

/** Watches for the whole wait and collects every property that moves at any poll. */
async function watchIdle(context: WatchContext): Promise<WatchResult> {
  const { dependencies, baseline, deadlineMs, poll } = context;
  const moved = new Set<string>();

  let previous = baseline;
  let snapshot = await poll();
  for (;;) {
    for (const change of [...findChanges(baseline, snapshot), ...findChanges(previous, snapshot)]) {
      moved.add(change.name);
    }
    previous = snapshot;

    const remainingMs = deadlineMs - dependencies.now();
    if (remainingMs <= 0) {
      return {
        finalProperties: snapshot,
        isSettled: true,
        movedPropertyNames: [...moved].sort(),
      };
    }
    await dependencies.sleep(Math.min(POLL_INTERVAL_MS, remainingMs));
    snapshot = await poll();
  }
}

/**
 * Records what changed after a user action, or with `--idle` which properties move on their own.
 * Background properties never end the wait or block settling; they are recorded separately.
 *
 * @example
 * ```ts
 * const { lines } = await runDiff(dependencies, store, { mode: 'action', label: 'speed to max', waitSeconds: 60 });
 * ```
 */
export async function runDiff(
  dependencies: CaptureDependencies,
  store: CaptureStore,
  options: DiffOptions,
): Promise<CommandResult> {
  const capture = await store.load();
  const startedAtMs = dependencies.now();
  const backgroundNames = new Set(capture.backgroundPropertyNames);

  const watched = await withCloudClient(dependencies, async (client) => {
    const device = findCapturedDevice(await fetchAccountDevices(client), capture);
    const context: WatchContext = {
      dependencies,
      baseline: capture.properties,
      backgroundNames,
      deadlineMs: startedAtMs + options.waitSeconds * 1000,
      poll: async () =>
        redactProperties(capture.salt, await fetchLiveProperties(client, device.dsn)),
    };
    return options.mode === 'idle' ? watchIdle(context) : watchForAction(context);
  });

  const { finalProperties } = watched;
  const isIdle = options.mode === 'idle';
  const changes = isIdle
    ? []
    : findChanges(
        withoutBackground(capture.properties, backgroundNames),
        withoutBackground(finalProperties, backgroundNames),
      );
  const backgroundChanges = isIdle
    ? findChanges(capture.properties, finalProperties)
    : findChanges(
        onlyBackground(capture.properties, backgroundNames),
        onlyBackground(finalProperties, backgroundNames),
      );

  let outcome: LabelledObservation['outcome'] = 'no-change';
  if (changes.length > 0) {
    outcome = 'changed';
  } else if (backgroundChanges.length > 0 || watched.movedPropertyNames.length > 0) {
    outcome = 'background-only';
  }

  const observation: LabelledObservation = {
    kind: options.mode === 'idle' ? 'idle' : 'action',
    label: options.mode === 'idle' ? 'idle' : options.label,
    outcome,
    isSettled: watched.isSettled,
    elapsedSeconds: Math.round((dependencies.now() - startedAtMs) / 1000),
    secondsToFirstChange:
      watched.firstChangeAtMs === undefined
        ? undefined
        : Math.round((watched.firstChangeAtMs - startedAtMs) / 1000),
    changes,
    backgroundChanges,
    movedPropertyNames: watched.movedPropertyNames,
  };

  capture.observations.push(observation);
  capture.properties = finalProperties;
  capture.backgroundPropertyNames = [
    ...new Set([...capture.backgroundPropertyNames, ...watched.movedPropertyNames]),
  ].sort();
  await store.save(capture);

  return {
    lines: [
      `Observation ${capture.observations.length} recorded: "${printable(observation.label)}"`,
      ...formatObservation(observation, options.waitSeconds),
    ],
    exitCode: 0,
  };
}
