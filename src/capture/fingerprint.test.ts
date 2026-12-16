import {
  describeChange,
  describeFingerprint,
  findChanges,
  hashText,
  redactProperties,
} from './fingerprint';

import type { LiveProperty } from './capture-types';

const SALT = 'test-salt';

/** Builds a live property with no metadata. */
function property(name: string, value: unknown): LiveProperty {
  return { name, value, metadata: {} };
}

describe('fingerprint', () => {
  it('should keep numbers and booleans and reduce strings to a length', () => {
    const [speed, power, label] = redactProperties(SALT, [
      property('speed', 3),
      property('power', false),
      property('label', 'Superman'),
    ]);

    expect(describeFingerprint(speed!.fingerprint)).toBe('number 3');
    expect(describeFingerprint(power!.fingerprint)).toBe('boolean false');
    expect(describeFingerprint(label!.fingerprint)).toBe('string (8 characters)');
    expect(JSON.stringify(label)).not.toContain('Superman');
  });

  it('should describe objects and arrays by type only', () => {
    const [config, list] = redactProperties(SALT, [
      property('config', { secret: 'Superman' }),
      property('list', ['Superman']),
    ]);

    expect(describeFingerprint(config!.fingerprint)).toBe('object');
    expect(describeFingerprint(list!.fingerprint)).toBe('array');
    expect(JSON.stringify([config, list])).not.toContain('Superman');
  });

  it('should detect a string change even when the length is unchanged', () => {
    const before = redactProperties(SALT, [property('label', 'Clark')]);
    const after = redactProperties(SALT, [property('label', 'Kents')]);

    const [change] = findChanges(before, after);

    expect(describeChange(change!)).toBe(
      'string (5 characters) -> string (5 characters) (value changed)',
    );
  });

  it('should report no change for identical values', () => {
    const snapshot = redactProperties(SALT, [property('label', 'Clark'), property('speed', 1)]);

    expect(
      findChanges(
        snapshot,
        redactProperties(SALT, [property('label', 'Clark'), property('speed', 1)]),
      ),
    ).toEqual([]);
  });

  it('should report properties that appear or vanish', () => {
    const before = redactProperties(SALT, [property('old', 1)]);
    const after = redactProperties(SALT, [property('new', 1)]);

    expect(findChanges(before, after).map((change) => describeChange(change))).toEqual([
      'number 1 -> absent',
      'absent -> number 1',
    ]);
  });

  it('should produce different hashes under different salts', () => {
    expect(hashText('one', 'Clark')).not.toBe(hashText('two', 'Clark'));
  });
});
