import { printable } from './format';
import { formatObservation } from './observation-text';
import { formatPropertyTable } from './property-table';

import type { CaptureStore } from './capture-store';
import type { CommandResult } from './capture-types';

/**
 * Prints the shareable capture: identity pair, property metadata and labelled observations.
 *
 * @example
 * ```ts
 * const { lines } = await runReport(store);
 * ```
 */
export async function runReport(store: CaptureStore): Promise<CommandResult> {
  const capture = await store.load();

  const observationLines = capture.observations.flatMap((observation, index) => [
    `${index + 1}. ${observation.kind === 'idle' ? 'idle run' : `"${printable(observation.label)}"`}`,
    ...formatObservation(observation).map((line) => `   ${line}`),
  ]);

  return {
    lines: [
      `oem_model: ${printable(capture.oemModel)}`,
      `model: ${printable(capture.model)}`,
      '',
      `Properties as last seen (${capture.properties.length}):`,
      ...formatPropertyTable(capture.properties, new Set(capture.backgroundPropertyNames)),
      capture.backgroundPropertyNames.length > 0
        ? `Background properties (moved on their own in idle runs; they can still be controls): ${capture.backgroundPropertyNames.join(', ')}`
        : 'Background properties: none recorded (run diff --idle to find them).',
      '',
      `Observations (${capture.observations.length}):`,
      ...(observationLines.length > 0 ? observationLines : ['none recorded']),
    ],
    exitCode: 0,
  };
}
