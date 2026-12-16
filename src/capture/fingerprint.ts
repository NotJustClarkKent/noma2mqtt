import { createHmac, randomBytes } from 'node:crypto';

import type {
  CapturedProperty,
  LiveProperty,
  PropertyChange,
  ValueFingerprint,
} from './capture-types';

const SALT_BYTES = 16;

/** Creates the random per-capture salt that keys every hash in the capture file. */
export function createSalt(): string {
  return randomBytes(SALT_BYTES).toString('hex');
}

/**
 * Salted hash used to recognise a DSN or detect a changed string without storing it.
 *
 * @example
 * ```ts
 * const deviceHash = hashText(salt, device.dsn);
 * ```
 */
export function hashText(salt: string, text: string): string {
  return createHmac('sha256', salt).update(text).digest('hex');
}

/** Reduces a raw API value to its printable, savable form. */
function fingerprintValue(salt: string, value: unknown): ValueFingerprint {
  if (typeof value === 'number') {
    return { kind: 'number', number: value };
  }
  if (typeof value === 'boolean') {
    return { kind: 'boolean', boolean: value };
  }
  if (value === null || value === undefined) {
    return { kind: 'null' };
  }
  if (typeof value === 'string') {
    return { kind: 'string', length: value.length, hash: hashText(salt, value) };
  }
  const typeName = Array.isArray(value) ? 'array' : typeof value;
  return { kind: 'other', typeName, hash: hashText(salt, JSON.stringify(value)) };
}

/**
 * Redacts live properties: numbers and booleans are kept, everything else becomes type plus hash.
 *
 * @example
 * ```ts
 * const properties = redactProperties(salt, await fetchLiveProperties(client, dsn));
 * ```
 */
export function redactProperties(salt: string, properties: LiveProperty[]): CapturedProperty[] {
  return properties.map((property) => ({
    name: property.name,
    fingerprint: fingerprintValue(salt, property.value),
    metadata: property.metadata,
  }));
}

/** True when two fingerprints describe the same value, including strings of equal length. */
function fingerprintsEqual(left: ValueFingerprint, right: ValueFingerprint): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Lists the properties whose values differ between two snapshots, including ones that appear or vanish.
 *
 * @example
 * ```ts
 * const changes = findChanges(baseline.properties, latestProperties);
 * ```
 */
export function findChanges(
  before: CapturedProperty[],
  after: CapturedProperty[],
): PropertyChange[] {
  const absent: ValueFingerprint = { kind: 'absent' };
  const beforeByName = new Map(before.map((property) => [property.name, property.fingerprint]));
  const afterByName = new Map(after.map((property) => [property.name, property.fingerprint]));
  const names = [...new Set([...beforeByName.keys(), ...afterByName.keys()])];

  const changes: PropertyChange[] = [];
  for (const name of names) {
    const beforeFingerprint = beforeByName.get(name) ?? absent;
    const afterFingerprint = afterByName.get(name) ?? absent;
    if (!fingerprintsEqual(beforeFingerprint, afterFingerprint)) {
      changes.push({ name, before: beforeFingerprint, after: afterFingerprint });
    }
  }
  return changes;
}

/**
 * Describes a fingerprint for output: numbers and booleans as values, everything else as type and length.
 *
 * @example
 * ```ts
 * describeFingerprint({ kind: 'string', length: 5, hash: '…' }); // 'string (5 characters)'
 * ```
 */
export function describeFingerprint(fingerprint: ValueFingerprint): string {
  switch (fingerprint.kind) {
    case 'number':
      return `number ${fingerprint.number}`;
    case 'boolean':
      return `boolean ${fingerprint.boolean}`;
    case 'null':
      return 'null';
    case 'string':
      return `string (${fingerprint.length} characters)`;
    case 'other':
      return fingerprint.typeName;
    case 'absent':
      return 'absent';
  }
}

/** Describes a change, flagging string and structured values whose type and length did not move. */
export function describeChange(change: PropertyChange): string {
  const before = describeFingerprint(change.before);
  const after = describeFingerprint(change.after);
  const isHiddenChange = before === after;
  return isHiddenChange ? `${before} -> ${after} (value changed)` : `${before} -> ${after}`;
}
