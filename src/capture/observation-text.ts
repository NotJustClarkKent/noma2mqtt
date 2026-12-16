import { describeChange } from './fingerprint';
import { formatTable } from './format';

import type { LabelledObservation, PropertyChange } from './capture-types';

/** Renders changes as a two-column table. */
function formatChanges(changes: PropertyChange[]): string[] {
  return formatTable(
    ['property', 'change'],
    changes.map((change) => [change.name, describeChange(change)]),
  );
}

/**
 * Describes what one observation recorded, in neutral terms: a background property can still be a control.
 *
 * @example
 * ```ts
 * const lines = formatObservation(observation, 60);
 * ```
 */
export function formatObservation(
  observation: LabelledObservation,
  waitSeconds?: number,
): string[] {
  const lines: string[] = [];

  if (observation.kind === 'idle') {
    lines.push(
      observation.movedPropertyNames.length > 0
        ? `Properties that moved on their own: ${observation.movedPropertyNames.join(', ')}`
        : 'No property moved on its own.',
    );
  } else if (observation.outcome === 'changed') {
    const timing = `first change after about ${observation.secondsToFirstChange}s, ${observation.elapsedSeconds}s in total`;
    lines.push(
      observation.isSettled
        ? `Changed: ${timing}, and settled.`
        : `Changed: ${timing}; it did not settle, so the last values were recorded.`,
      ...formatChanges(observation.changes),
    );
  } else if (observation.outcome === 'background-only') {
    lines.push(
      `Only background values changed within ${waitSeconds ?? observation.elapsedSeconds}s; nothing else was seen. This does not mean the control is unsupported.`,
    );
  } else {
    lines.push(
      `No change seen within ${waitSeconds ?? observation.elapsedSeconds}s. This does not mean the control is unsupported.`,
    );
  }

  if (observation.backgroundChanges.length > 0) {
    lines.push(
      'Background changes (these properties moved on their own in an idle run; they can still be controls):',
      ...formatChanges(observation.backgroundChanges),
    );
  }
  return lines;
}
