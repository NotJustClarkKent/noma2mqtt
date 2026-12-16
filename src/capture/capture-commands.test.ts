import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CLOUD_TELEMETRY_SYNCED_AT_PROP } from '@/lib/constants';
import { deviceProfiles } from '@/profile/devices';
import { DIFF_DEFAULT_WAIT_SECONDS, DIFF_POLL_INTERVAL_SECONDS } from './capture-constants';
import {
  createFakeAccount,
  createHarness,
  createMarkerDevice,
  MARKERS,
  removeHarnessDirectories,
} from './fake-account.fixtures';

import type { FakeProperty } from './fake-account.fixtures';

afterEach(removeHarnessDirectories);

const ceilingFan = deviceProfiles.find((profile) => profile.product === 'ceiling-fan')!;

/** Replaces the marker device's properties. */
function setProperties(
  harness: Awaited<ReturnType<typeof createHarness>>,
  properties: FakeProperty[],
): void {
  harness.account.propertiesByDsn[MARKERS.dsn] = properties;
}

describe('doctor', () => {
  it('should report the Node version, set variables and a working sign-in', async () => {
    const harness = await createHarness();

    const exitCode = await harness.run('doctor');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('Node: v26.0.0');
    expect(harness.stdout()).toContain('AYLA_APP_ID: set');
    expect(harness.stdout()).toContain('Sign-in: ok, 1 device(s)');
  });

  it('should name missing variables without testing sign-in', async () => {
    const harness = await createHarness({ env: { AYLA_APP_ID: MARKERS.appId } });

    const exitCode = await harness.run('doctor');

    expect(exitCode).toBe(1);
    expect(harness.stdout()).toContain('AYLA_PASSWORD: MISSING');
    expect(harness.stdout()).toContain('Sign-in: not tested');
    expect(harness.account.requests).toEqual([]);
  });

  it('should fail with the status when sign-in is rejected', async () => {
    const harness = await createHarness({ account: createFakeAccount({ signInStatus: 401 }) });

    const exitCode = await harness.run('doctor');

    expect(exitCode).toBe(1);
    expect(harness.stdout()).toContain('Sign-in: FAILED. Sign-in failed: Bad user credentials');
  });
});

describe('devices', () => {
  it('should list a numbered table and mark whether each pair is supported', async () => {
    const account = createFakeAccount({
      devices: [
        createMarkerDevice(),
        createMarkerDevice({
          dsn: 'AC000OTHER00002',
          oem_model: ceilingFan.identities[0].oemModel,
          model: ceilingFan.identities[0].model,
          product_name: undefined,
        }),
      ],
    });
    const harness = await createHarness({ account });

    const exitCode = await harness.run('devices');

    const lines = harness.stdout().split('\n');
    expect(exitCode).toBe(0);
    expect(lines[1]).toMatch(
      /^1\s+Superman Marker Lantern\s+Online\s+marker-lantern\s+AY000TEST1\s+no$/,
    );
    expect(lines[2]).toMatch(/^2\s+unknown\s+Online\s+ceiling-fan\s+AY028ESP1\s+yes$/);
  });

  it('should say so when the account has no devices', async () => {
    const harness = await createHarness({ account: createFakeAccount({ devices: [] }) });

    await harness.run('devices');

    expect(harness.stdout()).toContain('No devices on this account.');
  });

  it('should fail with the status when the device list request fails', async () => {
    const harness = await createHarness({ account: createFakeAccount({ devicesStatus: 500 }) });

    const exitCode = await harness.run('devices');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('Cloud request failed with status 500.');
  });
});

describe('start', () => {
  it('should save a redacted baseline and print the property table', async () => {
    const harness = await createHarness();

    const exitCode = await harness.run('start', '--device', '1');

    const saved = await readFile(
      join(harness.dependencies.captureDirectory, 'capture.json'),
      'utf8',
    );
    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('oem_model: marker-lantern');
    expect(harness.stdout()).toContain('Identity pair is not registered in any profile.');
    expect(harness.stdout()).toMatch(/speed\s+number 2\s+integer\s+input\s+false\s+yes\s+Speed/);
    expect(harness.stdout()).toMatch(
      /label\s+string \(17 characters\)\s+string\s+unknown\s+unknown\s+unknown\s+unknown/,
    );
    expect(saved).not.toContain(MARKERS.stringValue);
  });

  it('should treat missing direction or read_only as unknown, never writable', async () => {
    const harness = await createHarness();
    setProperties(harness, [
      { name: 'only_direction', value: 1, direction: 'input' },
      { name: 'only_read_only', value: 1, read_only: false },
      { name: 'output_side', value: 1, direction: 'output', read_only: false },
      { name: 'locked', value: 1, direction: 'input', read_only: true },
    ]);

    await harness.run('start', '--device', '1');

    const rows = Object.fromEntries(
      harness
        .stdout()
        .split('\n')
        .filter((line) => /^(only_|output_side|locked)/.test(line))
        .map((line) => [line.split(/\s+/)[0], line.split(/\s+/).at(-2)]),
    );
    expect(rows).toEqual({
      only_direction: 'unknown',
      only_read_only: 'unknown',
      output_side: 'no',
      locked: 'no',
    });
  });

  it('should name an existing profile whose properties are all present and flag a registered pair', async () => {
    const properties = ceilingFan.entities
      .flatMap((entity) => entity.properties)
      .filter((name) => name !== CLOUD_TELEMETRY_SYNCED_AT_PROP)
      .map((name) => ({ name, value: 1 }));
    const account = createFakeAccount({
      devices: [
        createMarkerDevice({
          oem_model: ceilingFan.identities[0].oemModel,
          model: ceilingFan.identities[0].model,
        }),
      ],
      propertiesByDsn: { [MARKERS.dsn]: properties },
    });
    const harness = await createHarness({ account });

    await harness.run('start', '--device', '1');

    expect(harness.stdout()).toContain('Identity pair already supported by profile "ceiling-fan".');
    expect(harness.stdout()).toContain('all present: ceiling-fan');
  });

  it('should say no profile fits when properties are missing', async () => {
    const harness = await createHarness();

    await harness.run('start', '--device', '1');

    expect(harness.stdout()).toContain('No existing profile has all of its properties');
  });

  it('should refuse to overwrite an existing capture without --replace', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--label', 'noop', '--wait', '1');

    const exitCode = await harness.run('start', '--device', '1');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('Pass --replace');
    await harness.run('report');
    expect(harness.stdout()).toContain('"noop"');
  });

  it('should replace an existing capture when --replace is given', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--label', 'noop', '--wait', '1');

    const exitCode = await harness.run('start', '--device', '1', '--replace');

    expect(exitCode).toBe(0);
    await harness.run('report');
    expect(harness.stdout()).toContain('none recorded');
  });

  it('should reject a device number outside the list', async () => {
    const harness = await createHarness();

    const exitCode = await harness.run('start', '--device', '4');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('Device number 4 is not in the list (1-1)');
  });

  it('should require --device', async () => {
    const harness = await createHarness();

    const exitCode = await harness.run('start');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('start needs --device <n>');
  });
});

describe('diff', () => {
  it('should record a change once it settles and move the baseline forward', async () => {
    const harness = await createHarness({
      onSleep: (sleepCount) => {
        if (sleepCount === 1) {
          setProperties(harness, [
            { name: 'speed', value: 3, base_type: 'integer', direction: 'input', read_only: false },
          ]);
        }
      },
    });
    await harness.run('start', '--device', '1');

    const exitCode = await harness.run('diff', '--label', 'speed to 3');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('Observation 1 recorded: "speed to 3"');
    expect(harness.stdout()).toMatch(/first change after about 3s, 6s in total, and settled\./);
    expect(harness.stdout()).toMatch(/speed\s+number 2 -> number 3/);

    const secondExitCode = await harness.run('diff', '--label', 'nothing', '--wait', '1');
    expect(secondExitCode).toBe(0);
    expect(harness.stdout()).toContain('No change seen within 1s.');
  });

  it('should wait for a changing value to hold still before recording it', async () => {
    const harness = await createHarness({
      onSleep: (sleepCount) => {
        const speedBySleep: Record<number, number> = { 1: 3, 2: 4 };
        if (speedBySleep[sleepCount] !== undefined) {
          setProperties(harness, [{ name: 'speed', value: speedBySleep[sleepCount] }]);
        }
      },
    });
    await harness.run('start', '--device', '1');

    await harness.run('diff', '--label', 'ramping');

    expect(harness.stdout()).toMatch(/speed\s+number 2 -> number 4/);
  });

  it('should record the last values as unsettled when a value never stops moving', async () => {
    let speed = 2;
    const harness = await createHarness({
      onSleep: () => {
        speed += 1;
        setProperties(harness, [{ name: 'speed', value: speed }]);
      },
    });
    await harness.run('start', '--device', '1');

    const exitCode = await harness.run('diff', '--label', 'drifting');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('did not settle');
  });

  it('should report no change on timeout without calling it unsupported', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');

    const exitCode = await harness.run('diff', '--label', 'idle');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain(
      `No change seen within ${DIFF_DEFAULT_WAIT_SECONDS}s. This does not mean the control is unsupported.`,
    );
    expect(harness.elapsedMs()).toBeGreaterThanOrEqual(DIFF_DEFAULT_WAIT_SECONDS * 1000);
    expect(harness.elapsedMs()).toBeLessThan(
      (DIFF_DEFAULT_WAIT_SECONDS + DIFF_POLL_INTERVAL_SECONDS) * 1000,
    );
  });

  it('should record no net change when a value moves and returns to the baseline', async () => {
    const original = createFakeAccount().propertiesByDsn[MARKERS.dsn]!;
    const harness = await createHarness({
      onSleep: (sleepCount) => {
        if (sleepCount === 1) {
          setProperties(harness, [{ name: 'speed', value: 9 }]);
        }
        if (sleepCount === 2) {
          setProperties(harness, original);
        }
      },
    });
    await harness.run('start', '--device', '1');

    await harness.run('diff', '--label', 'blip', '--wait', '30');

    expect(harness.stdout()).toContain('No change seen within 30s.');
  });

  it('should detect a string that changed to another of the same length', async () => {
    const harness = await createHarness({
      onSleep: (sleepCount) => {
        if (sleepCount === 1) {
          setProperties(harness, [{ name: 'label', value: 'StringMarkerValuf' }]);
        }
      },
    });
    await harness.run('start', '--device', '1');

    await harness.run('diff', '--label', 'rename');

    expect(harness.stdout()).toContain(
      'string (17 characters) -> string (17 characters) (value changed)',
    );
  });

  it('should require a label and a positive whole-number wait', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');

    expect(await harness.run('diff')).toBe(1);
    expect(harness.stderr()).toContain('diff needs --label');
    expect(await harness.run('diff', '--idle', '--label', 'x')).toBe(1);
    expect(harness.stderr()).toContain('either --label or --idle');
    expect(await harness.run('diff', '--label', 'x', '--wait', '0')).toBe(1);
    expect(harness.stderr()).toContain('--wait must be a positive whole number');
  });

  it('should fail when no capture has been started', async () => {
    const harness = await createHarness();

    const exitCode = await harness.run('diff', '--label', 'x');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('No capture found');
  });

  it('should fail when the captured device is no longer on the account', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');
    harness.account.devices = [createMarkerDevice({ dsn: 'AC000SOMEONEELSE' })];

    const exitCode = await harness.run('diff', '--label', 'x');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('no longer on this account');
  });

  it('should fail with the status when the property request fails', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');
    harness.account.propertiesStatus = 503;

    const exitCode = await harness.run('diff', '--label', 'x');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('Cloud request failed with status 503.');
  });
});

describe('report', () => {
  it('should print the identity pair, metadata and labelled observations', async () => {
    const harness = await createHarness({
      onSleep: (sleepCount) => {
        if (sleepCount === 1) {
          setProperties(harness, [{ name: 'speed', value: 3 }]);
        }
      },
    });
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--label', 'speed to 3');
    await harness.run('diff', '--label', 'nothing', '--wait', '1');

    const exitCode = await harness.run('report');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('oem_model: marker-lantern');
    expect(harness.stdout()).toContain('Observations (2):');
    expect(harness.stdout()).toMatch(/1\. "speed to 3"\n\s+Changed: first change after about/);
    expect(harness.stdout()).toMatch(/2\. "nothing"\n\s+No change seen within 1s\./);
  });

  it('should fail when no capture exists', async () => {
    const harness = await createHarness();

    expect(await harness.run('report')).toBe(1);
  });
});

describe('usage', () => {
  it.each([
    [['bogus'], 'Unknown command "bogus".'],
    [[], 'No command given.'],
    [['devices', '--nope'], 'Unknown option'],
    [['devices', 'extra'], 'Unexpected argument "extra".'],
  ])('should print usage and fail for %j', async (argv, message) => {
    const harness = await createHarness();

    const exitCode = await harness.run(...argv);

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain(message);
    expect(harness.stderr()).toContain('Usage: npm run capture');
  });

  it('should never send a datapoint write', async () => {
    const harness = await createHarness();
    await harness.run('doctor');
    await harness.run('devices');
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--label', 'x', '--wait', '1');
    await harness.run('report');

    const writes = harness.account.requests.filter(
      (request) => request.method !== 'GET' && !request.path.startsWith('/users/'),
    );
    expect(writes).toEqual([]);
  });

  it('should fail with a corrupt capture file', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');
    await writeFile(join(harness.dependencies.captureDirectory, 'capture.json'), '{"version":2}');

    const exitCode = await harness.run('report');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('not in the expected format');
  });

  it('should give invalid JSON the same actionable message as a schema mismatch', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');
    await writeFile(join(harness.dependencies.captureDirectory, 'capture.json'), '{not json');

    const exitCode = await harness.run('report');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('not in the expected format');
    expect(harness.stderr()).not.toContain('SyntaxError');
  });
});

/** The default fake properties with some values replaced. */
function propertiesWith(values: Record<string, unknown>): FakeProperty[] {
  return createFakeAccount().propertiesByDsn[MARKERS.dsn]!.map((property) =>
    property.name in values ? { ...property, value: values[property.name] } : property,
  );
}

describe('background properties', () => {
  it('should record every property that moves during an idle run, even if it returns', async () => {
    const harness = await createHarness({
      onSleep: (sleepCount) => {
        const valuesBySleep: Record<number, Record<string, unknown>> = {
          1: { bare: 5 },
          2: {},
        };
        setProperties(harness, propertiesWith(valuesBySleep[sleepCount] ?? {}));
      },
    });
    await harness.run('start', '--device', '1');

    const exitCode = await harness.run('diff', '--idle', '--wait', '9');
    await harness.run('report');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('Properties that moved on their own: bare');
    expect(harness.stdout()).toContain('Background properties (moved on their own in idle runs');
    expect(harness.stdout()).toMatch(/bare\s+null\s+unknown.*\s+yes$/m);
    expect(harness.stdout()).toMatch(/speed\s+number 2.*\s+no$/m);
  });

  it('should say when nothing moved during an idle run', async () => {
    const harness = await createHarness();
    await harness.run('start', '--device', '1');

    await harness.run('diff', '--idle', '--wait', '6');

    expect(harness.stdout()).toContain('No property moved on its own.');
  });

  it('should keep waiting past background drift and report the first change time separately', async () => {
    const queuedActions: Array<() => void> = [];
    const harness = await createHarness({ onSleep: () => queuedActions.shift()?.() });
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--idle', '--wait', '3');
    harness.account.propertiesByDsn[MARKERS.dsn] = propertiesWith({ bare: 1 });
    await harness.run('diff', '--idle', '--wait', '3');
    queuedActions.push(
      () => setProperties(harness, propertiesWith({ bare: 2 })),
      () => setProperties(harness, propertiesWith({ bare: 3, speed: 3 })),
      () => setProperties(harness, propertiesWith({ bare: 4, speed: 3 })),
    );

    await harness.run('diff', '--label', 'speed to 3');

    const output = harness.stdout().split('Observation 3 recorded')[1]!;
    expect(output).toMatch(/first change after about 6s, 9s in total, and settled\./);
    expect(output).toMatch(/speed\s+number 2 -> number 3/);
    expect(output).toContain('Background changes');
    expect(output).toMatch(/bare\s+number 1 -> number 4/);
  });

  it('should record background-only changes on timeout without calling the control unsupported', async () => {
    const harness = await createHarness({
      onSleep: (sleepCount) => setProperties(harness, propertiesWith({ bare: sleepCount })),
    });
    await harness.run('start', '--device', '1');
    harness.account.propertiesByDsn[MARKERS.dsn] = propertiesWith({ bare: 0 });
    await harness.run('diff', '--idle', '--wait', '3');

    await harness.run('diff', '--label', 'nothing visible', '--wait', '6');

    const output = harness.stdout().split('Observation 2 recorded')[1]!;
    expect(output).toContain('Only background values changed within 6s');
    expect(output).toContain('does not mean the control is unsupported');
    expect(output).toMatch(/bare\s+number \d -> number \d/);
  });
});

describe('device numbering', () => {
  it('should number devices by DSN so the list and start agree whatever order the API uses', async () => {
    const account = createFakeAccount({
      devices: [
        createMarkerDevice({ dsn: 'AC000ZZZ00000002', product_name: 'Zed Device Name' }),
        createMarkerDevice({ dsn: 'AC000AAA00000001', product_name: 'Aye Device Name' }),
      ],
      propertiesByDsn: {
        AC000ZZZ00000002: [{ name: 'only_zed', value: 1 }],
        AC000AAA00000001: [{ name: 'only_aye', value: 1 }],
      },
    });
    const harness = await createHarness({ account });

    await harness.run('devices');
    const listing = harness.stdout().split('\n');
    await harness.run('start', '--device', '1');

    expect(listing[1]).toContain('Aye Device Name');
    expect(listing[2]).toContain('Zed Device Name');
    expect(harness.stdout()).toContain('only_aye');
  });
});
