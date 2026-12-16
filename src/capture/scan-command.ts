import { deviceProfiles } from '@/profile/devices';
import { fetchAccountDevices, withCloudClient } from './capture-api';
import { SCAN_MIN_NEEDLE_LENGTH } from './capture-constants';
import { runReport } from './report-command';
import { collectScanTargets } from './scan-targets';

import type { CaptureStore } from './capture-store';
import type { AccountDevice, CaptureDependencies, CommandResult } from './capture-types';

interface Matcher {
  kind: string;
  matches(line: string): boolean;
}

interface BuiltMatchers {
  matchers: Matcher[];
  skipped: string[];
}

const NON_ALPHANUMERIC = /[^\p{L}\p{N}]/gu;

/** Escapes text for use inside a regular expression. */
function escapePattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lowercases and drops punctuation so "Ceiling Fan" and "ceiling-fan" compare equal. */
function normalizeName(text: string): string {
  return text.toLowerCase().replace(NON_ALPHANUMERIC, '');
}

/** Matches the needle anywhere in a line. */
function substringMatcher(kind: string, needle: string, isCaseSensitive: boolean): Matcher {
  const pattern = new RegExp(escapePattern(needle), isCaseSensitive ? 'u' : 'iu');
  return { kind, matches: (line) => pattern.test(line) };
}

/** Matches the needle only when it is not part of a longer word or number. */
function wholeWordMatcher(kind: string, needle: string): Matcher {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapePattern(needle)}(?![\\p{L}\\p{N}])`, 'iu');
  return { kind, matches: (line) => pattern.test(line) };
}

/** Matches an IPv4 address without matching a longer address that merely contains it. */
function ipMatcher(address: string): Matcher {
  const pattern = new RegExp(`(?<![\\d.])${escapePattern(address)}(?!\\d|\\.\\d)`, 'u');
  return { kind: 'device-lan-ip', matches: (line) => pattern.test(line) };
}

/** Matches a MAC address written with colons, dashes or no separator, in either case. */
function macMatcher(mac: string): Matcher | undefined {
  const hex = mac.replace(/[^0-9a-f]/gi, '');
  if (hex.length !== 12) {
    return undefined;
  }
  const pairs = hex.match(/.{2}/g)!.join('[:-]?');
  const pattern = new RegExp(`(?<![0-9a-f])${pairs}(?![0-9a-f])`, 'iu');
  return { kind: 'device-mac', matches: (line) => pattern.test(line) };
}

/** Product identifiers a device name must not equal, because such a name appears in public docs. */
function collectProductNames(devices: AccountDevice[]): Set<string> {
  const names = new Set<string>();
  for (const profile of deviceProfiles) {
    names.add(normalizeName(profile.product));
  }
  for (const device of devices) {
    names.add(normalizeName(device.model));
    names.add(normalizeName(device.oemModel));
  }
  return names;
}

/** Builds the device-derived matchers and records every check that could not be built. */
function buildDeviceMatchers(devices: AccountDevice[]): BuiltMatchers {
  const matchers: Matcher[] = [];
  const skipped: string[] = [];
  const productNames = collectProductNames(devices);

  devices.forEach((device, index) => {
    const label = `device ${index + 1}`;
    matchers.push(substringMatcher('device-dsn', device.dsn, false));

    if (device.lanIp) {
      matchers.push(ipMatcher(device.lanIp));
    } else {
      skipped.push(`${label} LAN IP: the API reported none`);
    }

    const macMatch = device.mac ? macMatcher(device.mac) : undefined;
    if (macMatch) {
      matchers.push(macMatch);
    } else {
      skipped.push(`${label} MAC: the API did not return a usable one`);
    }

    if (!device.name) {
      skipped.push(`${label} name: the API reported none`);
    } else if (
      device.name.length < SCAN_MIN_NEEDLE_LENGTH ||
      productNames.has(normalizeName(device.name))
    ) {
      skipped.push(
        `${label} name: too short or equal to a product name, so it would match public text`,
      );
    } else {
      matchers.push(wholeWordMatcher('device-name', device.name));
    }
  });

  return { matchers, skipped };
}

const ENV_MATCHERS = [
  { variable: 'AYLA_APP_ID', kind: 'ayla-app-id', isCaseSensitive: true },
  { variable: 'AYLA_APP_SECRET', kind: 'ayla-app-secret', isCaseSensitive: true },
  { variable: 'AYLA_EMAIL', kind: 'ayla-email', isCaseSensitive: false },
  { variable: 'AYLA_PASSWORD', kind: 'ayla-password', isCaseSensitive: true },
  { variable: 'AYLA_TARGET_DSN', kind: 'ayla-target-dsn', isCaseSensitive: false },
] as const;

/** Builds matchers for the user's own AYLA_* values, skipping unset or too-short ones. */
function buildEnvMatchers(env: NodeJS.ProcessEnv): BuiltMatchers {
  const matchers: Matcher[] = [];
  const skipped: string[] = [];

  for (const { variable, kind, isCaseSensitive } of ENV_MATCHERS) {
    const value = env[variable];
    if (!value) {
      skipped.push(`${variable}: not set`);
    } else if (value.length < SCAN_MIN_NEEDLE_LENGTH) {
      skipped.push(`${variable}: shorter than ${SCAN_MIN_NEEDLE_LENGTH} characters`);
    } else {
      matchers.push(substringMatcher(kind, value, isCaseSensitive));
    }
  }

  return { matchers, skipped };
}

/** Builds the label for a finding; a path that contains a matching value is never printed. */
function createPathLabeler(matchers: Matcher[]) {
  const hiddenPathNumbers = new Map<string, number>();

  return {
    containsMatch: (path: string) => matchers.filter((matcher) => matcher.matches(path)),
    label(location: string, path: string): string {
      if (!matchers.some((matcher) => matcher.matches(path))) {
        return `${location} ${path}`;
      }
      const key = `${location}\0${path}`;
      if (!hiddenPathNumbers.has(key)) {
        hiddenPathNumbers.set(key, hiddenPathNumbers.size + 1);
      }
      return `${location} [path hidden #${hiddenPathNumbers.get(key)}]`;
    },
  };
}

/**
 * Searches everything that could become public (every commit on the branch, the index, the working
 * tree, untracked files and the rendered capture report) for this account's own values, in file
 * contents and in file paths. Reports location and kind of match only; the skipped checks are
 * always listed.
 *
 * @example
 * ```ts
 * const { lines, exitCode } = await runScan(dependencies, store);
 * ```
 */
export async function runScan(
  dependencies: CaptureDependencies,
  store: CaptureStore,
): Promise<CommandResult> {
  const devices = await withCloudClient(dependencies, fetchAccountDevices);
  const targets = await collectScanTargets(dependencies.repositoryRoot);

  const sources = [...targets.sources];
  const skipped: string[] = [];
  if (await store.exists()) {
    const { lines } = await runReport(store);
    sources.push({ location: 'capture report', path: '(report)', lines });
  } else {
    skipped.push('capture report: no capture exists, so there was no report to check');
  }

  const deviceMatchers = buildDeviceMatchers(devices);
  const envMatchers = buildEnvMatchers(dependencies.env);
  const matchers = [...deviceMatchers.matchers, ...envMatchers.matchers];
  const labeler = createPathLabeler(matchers);
  skipped.push(...deviceMatchers.skipped, ...envMatchers.skipped);
  for (const { location, path } of targets.unreadable) {
    skipped.push(`${labeler.label(location, path)}: binary or too large, not scanned`);
  }

  const findings = new Set<string>();
  for (const { location, path } of targets.paths) {
    for (const matcher of labeler.containsMatch(path)) {
      findings.add(
        `${labeler.label(location, path)}: path contains a ${matcher.kind} (value hidden)`,
      );
    }
  }
  for (const source of sources) {
    const label = labeler.label(source.location, source.path);
    for (const matcher of matchers) {
      if (source.lines.some((line) => matcher.matches(line))) {
        findings.add(`${label}: ${matcher.kind}`);
      }
    }
  }

  const lines = [
    `Scanned ${sources.length} source(s): every commit since the merge base with ${targets.baseRef} (messages and added lines), staged and unstaged changes, untracked files, and the capture report.`,
    `Checks run: ${matchers.length}`,
    skipped.length > 0 ? 'Checks skipped:' : 'Checks skipped: none',
    ...skipped.map((entry) => `  ${entry}`),
    findings.size > 0 ? `Matches (${findings.size}):` : 'No matches found.',
    ...[...findings].map((finding) => `  ${finding}`),
  ];

  return { lines, exitCode: findings.size > 0 ? 1 : 0 };
}
