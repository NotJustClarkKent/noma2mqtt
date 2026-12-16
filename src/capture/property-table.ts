import { describeFingerprint } from './fingerprint';
import { formatTable } from './format';

import type { CapturedProperty, PropertyMetadata } from './capture-types';

const UNKNOWN = 'unknown';

/** Writable only when the API says `input` and not read-only; any missing field leaves it unknown. */
function describeWritable(metadata: PropertyMetadata): string {
  if (metadata.direction === undefined || metadata.isReadOnly === undefined) {
    return UNKNOWN;
  }
  return metadata.direction === 'input' && !metadata.isReadOnly ? 'yes' : 'no';
}

/**
 * Renders captured properties with their metadata; a field the API did not return reads "unknown".
 *
 * @example
 * ```ts
 * const lines = formatPropertyTable(capture.properties);
 * ```
 */
export function formatPropertyTable(
  properties: CapturedProperty[],
  backgroundNames?: ReadonlySet<string>,
): string[] {
  const rows = properties.map(({ name, fingerprint, metadata }) => [
    name,
    describeFingerprint(fingerprint),
    metadata.baseType ?? UNKNOWN,
    metadata.direction ?? UNKNOWN,
    metadata.isReadOnly === undefined ? UNKNOWN : String(metadata.isReadOnly),
    describeWritable(metadata),
    metadata.displayName ?? UNKNOWN,
    ...(backgroundNames ? [backgroundNames.has(name) ? 'yes' : 'no'] : []),
  ]);

  return formatTable(
    [
      'name',
      'value',
      'base_type',
      'direction',
      'read_only',
      'writable',
      'display_name',
      ...(backgroundNames ? ['background'] : []),
    ],
    rows,
  );
}
