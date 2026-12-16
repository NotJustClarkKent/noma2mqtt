import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createFakeAccount,
  createHarness,
  FAKE_ENV,
  MARKERS,
  removeHarnessDirectories,
} from './fake-account.fixtures';
import { createGitRepository } from './git-repository.fixtures';

afterEach(removeHarnessDirectories);

const CHANGED_STRING_MARKER = 'StringMarkerValuf';
const SENSITIVE_MARKERS = [...Object.values(MARKERS), CHANGED_STRING_MARKER];

const COMMANDS: string[][] = [
  ['doctor'],
  ['devices'],
  ['start', '--device', '1'],
  ['diff', '--label', 'toggle'],
  ['diff', '--idle', '--wait', '3'],
  ['report'],
  ['scan'],
];

/** Concatenates every file the capture directory holds. */
async function readSavedFiles(directory: string): Promise<string> {
  const names = await readdir(directory).catch(() => []);
  const contents = await Promise.all(names.map((name) => readFile(join(directory, name), 'utf8')));
  return contents.join('\n');
}

/** Returns the markers that appear in the text, ignoring any listed as allowed. */
function findLeaks(text: string, allowed: string[] = []): string[] {
  return SENSITIVE_MARKERS.filter((marker) => !allowed.includes(marker) && text.includes(marker));
}

describe('capture privacy', () => {
  it('should keep every sensitive value out of output and saved files on the happy path', async () => {
    const repository = await createGitRepository();
    await repository.write('docs/clean.md', 'Nothing personal.\n');
    const harness = await createHarness({
      repositoryRoot: repository.directory,
      env: { ...FAKE_ENV, AYLA_TARGET_DSN: MARKERS.dsn },
      onSleep: (sleepCount) => {
        if (sleepCount === 1) {
          harness.account.propertiesByDsn[MARKERS.dsn] = [
            { name: 'speed', value: 3 },
            { name: 'label', value: CHANGED_STRING_MARKER },
          ];
        }
      },
    });

    let devicesOutput = '';
    for (const command of COMMANDS) {
      const lengthBefore = harness.stdout().length;
      expect(await harness.run(...command)).toBe(0);
      if (command[0] === 'devices') {
        devicesOutput = harness.stdout().slice(lengthBefore);
      }
    }

    expect(devicesOutput).toContain(MARKERS.deviceName);
    expect(findLeaks(harness.stdout().replace(devicesOutput, ''))).toEqual([]);
    expect(findLeaks(harness.stderr())).toEqual([]);
    expect(findLeaks(await readSavedFiles(harness.dependencies.captureDirectory))).toEqual([]);
  });

  it.each([
    ['sign-in rejected', { signInStatus: 401 }],
    ['sign-in server error', { signInStatus: 500 }],
    ['device list failure', { devicesStatus: 500 }],
    ['property fetch failure', { propertiesStatus: 500 }],
  ])(
    'should keep sensitive values out of every command when %s',
    async (_name, accountOverrides) => {
      const repository = await createGitRepository();
      const healthy = await createHarness({ repositoryRoot: repository.directory });
      await healthy.run('start', '--device', '1');
      const harness = await createHarness({
        account: createFakeAccount(accountOverrides),
        repositoryRoot: repository.directory,
      });
      harness.dependencies.captureDirectory = healthy.dependencies.captureDirectory;

      for (const command of COMMANDS) {
        await harness.run(...command);
      }

      const output = `${harness.stdout()}\n${harness.stderr()}`;
      expect(findLeaks(output, [MARKERS.deviceName])).toEqual([]);
      expect(findLeaks(await readSavedFiles(harness.dependencies.captureDirectory))).toEqual([]);
    },
  );

  it('should keep sensitive values out of the output when the network fails with identifying text', async () => {
    const harness = await createHarness();
    harness.dependencies.fetch = async () => {
      throw new TypeError(`fetch failed for ${MARKERS.dsn} ${MARKERS.password}`, {
        cause: Object.assign(new Error(MARKERS.lanIp), { code: 'ECONNRESET' }),
      });
    };

    for (const command of COMMANDS) {
      expect(await harness.run(...command)).toBe(1);
    }

    expect(findLeaks(`${harness.stdout()}\n${harness.stderr()}`)).toEqual([]);
    expect(harness.stderr()).toContain('ECONNRESET');
  });

  it('should keep missing-settings messages free of the settings that are present', async () => {
    const harness = await createHarness({ env: { AYLA_PASSWORD: MARKERS.password } });

    for (const command of COMMANDS) {
      await harness.run(...command);
    }

    expect(findLeaks(`${harness.stdout()}\n${harness.stderr()}`)).toEqual([]);
  });

  it('should hide every matched value in scan output, including in paths and history', async () => {
    const repository = await createGitRepository();
    await repository.write(`docs/${MARKERS.dsn}.md`, `${MARKERS.mac} ${MARKERS.lanIp}\n`);
    repository.git('add', '-A');
    repository.git('commit', '-q', '-m', `about ${MARKERS.deviceName}`);
    await repository.write('docs/removed.md', `${MARKERS.password} ${MARKERS.appSecret}\n`);
    repository.commitAll('add then remove');
    await repository.write('docs/removed.md', 'clean\n');
    repository.commitAll('removed');
    await repository.write('staged.md', `${MARKERS.email} ${MARKERS.appId}\n`);
    repository.git('add', 'staged.md');
    await repository.write('staged.md', 'clean\n');
    await repository.write(`${MARKERS.macBare}.md`, 'clean\n');
    const harness = await createHarness({ repositoryRoot: repository.directory });
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--label', `owner ${MARKERS.email}`, '--wait', '1');

    const lengthBefore = harness.stdout().length;

    const exitCode = await harness.run('scan');

    const scanOutput = harness.stdout().slice(lengthBefore);
    expect(exitCode).toBe(1);
    expect(scanOutput).toContain('Matches (');
    expect(findLeaks(`${scanOutput}\n${harness.stderr()}`)).toEqual([]);
  });
});
