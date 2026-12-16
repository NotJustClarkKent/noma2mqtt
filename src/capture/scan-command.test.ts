import {
  createFakeAccount,
  createHarness,
  createMarkerDevice,
  MARKERS,
  removeHarnessDirectories,
} from './fake-account.fixtures';
import { createGitRepository } from './git-repository.fixtures';

afterEach(removeHarnessDirectories);

/** Builds a harness whose repository root is a fresh git repository. */
async function createScanSetup(options: Parameters<typeof createGitRepository>[0] = undefined) {
  const repository = await createGitRepository(options);
  const harness = await createHarness({ repositoryRoot: repository.directory });
  return { repository, harness };
}

describe('scan', () => {
  it('should report no matches and no skipped device checks for a clean branch', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('docs/notes.md', 'Nothing personal here.\n');

    const exitCode = await harness.run('scan');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('No matches found.');
    expect(harness.stdout()).toContain('Scanned 1 source(s)');
    expect(harness.stdout()).toContain('capture report: no capture exists');
  });

  it('should find matches in committed, staged, unstaged and untracked files by kind', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('committed.md', `dsn ${MARKERS.dsn}\n`);
    repository.commitAll('add dsn');
    await repository.write('README.md', `Placeholder readme.\nip ${MARKERS.lanIp}\n`);
    await repository.write('staged.md', `mac ${MARKERS.macBare}\n`);
    repository.git('add', 'staged.md');
    await repository.write('untracked.md', `named ${MARKERS.deviceName}\nmail ${MARKERS.email}\n`);
    await repository.write(
      'config.txt',
      `${MARKERS.password} ${MARKERS.appSecret} ${MARKERS.appId}\n`,
    );

    const exitCode = await harness.run('scan');

    expect(exitCode).toBe(1);
    const output = harness.stdout();
    expect(output).toContain('committed.md: device-dsn');
    expect(output).toContain('README.md: device-lan-ip');
    expect(output).toContain('staged.md: device-mac');
    expect(output).toContain('untracked.md: device-name');
    expect(output).toContain('untracked.md: ayla-email');
    expect(output).toContain('config.txt: ayla-password');
    expect(output).toContain('config.txt: ayla-app-secret');
    expect(output).toContain('config.txt: ayla-app-id');
    for (const marker of Object.values(MARKERS)) {
      expect(output).not.toContain(marker);
    }
  });

  it('should match a MAC address written with colons or dashes in any case', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('a.md', 'aa-bb-cc-dd-ee-01\n');
    await repository.write('b.md', 'AA:BB:CC:DD:EE:01\n');

    await harness.run('scan');

    expect(harness.stdout()).toContain('a.md: device-mac');
    expect(harness.stdout()).toContain('b.md: device-mac');
  });

  it('should not match an IP address that only contains the device address as a prefix', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('a.md', 'host 192.0.2.2019 and 10.192.0.2.201\n');

    expect(await harness.run('scan')).toBe(0);
  });

  it('should not scan git-ignored files', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('ignored/secret.md', `dsn ${MARKERS.dsn}\n`);

    expect(await harness.run('scan')).toBe(0);
  });

  it('should not flag values already present in the base branch', async () => {
    const { repository, harness } = await createScanSetup(undefined);
    await repository.write('old.md', `dsn ${MARKERS.dsn}\n`);
    repository.commitAll('old content');
    repository.git('update-ref', 'refs/remotes/upstream/main', 'HEAD');

    expect(await harness.run('scan')).toBe(0);
  });

  it('should skip a device name that matches a product name and say so without printing it', async () => {
    const account = createFakeAccount({
      devices: [createMarkerDevice({ product_name: 'Ceiling Fan' })],
    });
    const repository = await createGitRepository();
    const harness = await createHarness({ account, repositoryRoot: repository.directory });
    await repository.write('docs/fan.md', 'The Ceiling Fan profile.\n');

    const exitCode = await harness.run('scan');

    expect(exitCode).toBe(0);
    expect(harness.stdout()).toContain('device 1 name: too short or equal to a product name');
    expect(harness.stdout()).not.toContain('Ceiling Fan');
  });

  it('should skip a short device name', async () => {
    const account = createFakeAccount({ devices: [createMarkerDevice({ product_name: 'Fan' })] });
    const repository = await createGitRepository();
    const harness = await createHarness({ account, repositoryRoot: repository.directory });
    await repository.write('docs/fan.md', 'Fan speed.\n');

    expect(await harness.run('scan')).toBe(0);
    expect(harness.stdout()).toContain('device 1 name: too short');
  });

  it('should list every check it could not run', async () => {
    const account = createFakeAccount({
      devices: [createMarkerDevice({ lan_ip: null, mac: undefined, product_name: undefined })],
    });
    const repository = await createGitRepository();
    const harness = await createHarness({
      account,
      repositoryRoot: repository.directory,
      env: {
        AYLA_APP_ID: 'short',
        AYLA_APP_SECRET: MARKERS.appSecret,
        AYLA_EMAIL: MARKERS.email,
        AYLA_PASSWORD: MARKERS.password,
      },
    });

    await harness.run('scan');

    const output = harness.stdout();
    expect(output).toContain('device 1 LAN IP: the API reported none');
    expect(output).toContain('device 1 MAC: the API did not return a usable one');
    expect(output).toContain('device 1 name: the API reported none');
    expect(output).toContain('AYLA_APP_ID: shorter than 8 characters');
    expect(output).toContain('AYLA_TARGET_DSN: not set');
  });

  it('should list binary files it could not read', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('image.bin', Buffer.from([0, 1, 2, 3]));

    await harness.run('scan');

    expect(harness.stdout()).toContain('image.bin: binary or too large, not scanned');
  });

  it('should compare against origin/main when there is no upstream remote', async () => {
    const { repository, harness } = await createScanSetup('refs/remotes/origin/main');
    await repository.write('a.md', `dsn ${MARKERS.dsn}\n`);

    await harness.run('scan');

    expect(harness.stdout()).toContain('merge base with origin/main');
    expect(harness.stdout()).toContain('a.md: device-dsn');
  });

  it('should follow the remote HEAD when it names a differently named default branch', async () => {
    const { repository, harness } = await createScanSetup('refs/remotes/origin/trunk');
    repository.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');

    await harness.run('scan');

    expect(harness.stdout()).toContain('merge base with origin/trunk');
  });

  it('should fail loudly when no base branch can be found', async () => {
    const { harness } = await createScanSetup('');

    const exitCode = await harness.run('scan');

    expect(exitCode).toBe(1);
    expect(harness.stderr()).toContain('No base branch found');
  });

  it('should fail when sign-in is rejected rather than scan without the account', async () => {
    const repository = await createGitRepository();
    const harness = await createHarness({
      account: createFakeAccount({ signInStatus: 401 }),
      repositoryRoot: repository.directory,
    });

    const exitCode = await harness.run('scan');

    expect(exitCode).toBe(1);
    expect(harness.stdout()).toBe('');
  });

  it('should find a value on an added line that itself starts with "++"', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('plus.md', `++${MARKERS.dsn}\n`);
    repository.commitAll('plus line');

    expect(await harness.run('scan')).toBe(1);
    expect(harness.stdout()).toMatch(/commit [0-9a-f]{7} plus\.md: device-dsn/);
  });

  it('should find a value committed and removed again on the branch', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('leak.md', `dsn ${MARKERS.dsn}\n`);
    repository.commitAll('add');
    await repository.write('leak.md', 'clean\n');
    repository.commitAll('remove');

    expect(await harness.run('scan')).toBe(1);
    expect(harness.stdout()).toMatch(/commit [0-9a-f]{7} leak\.md: device-dsn/);
  });

  it('should find a value in a commit message', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('a.md', 'x\n');
    repository.git('add', '-A');
    repository.git('commit', '-q', '-m', `fix for ${MARKERS.dsn}`);

    expect(await harness.run('scan')).toBe(1);
    expect(harness.stdout()).toMatch(/commit [0-9a-f]{7} \(commit message\): device-dsn/);
  });

  it('should find a value only a merge-commit resolution introduced', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('README.md', 'feature side\n');
    repository.commitAll('feature');
    repository.git('checkout', '-q', '-b', 'side', 'main');
    await repository.write('README.md', 'other side\n');
    repository.commitAll('side');
    repository.git('checkout', '-q', 'feature');
    expect(() => repository.git('merge', '-q', 'side')).toThrow();
    await repository.write('README.md', `resolved ${MARKERS.dsn}\n`);
    repository.commitAll('merge side');
    await repository.write('README.md', 'clean again\n');
    repository.commitAll('clean');

    expect(await harness.run('scan')).toBe(1);
    expect(harness.stdout()).toMatch(/commit [0-9a-f]{7} README\.md: device-dsn/);
  });

  it('should find a staged value that was edited out of the working tree', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write('staged.md', `dsn ${MARKERS.dsn}\n`);
    repository.git('add', 'staged.md');
    await repository.write('staged.md', 'clean\n');

    expect(await harness.run('scan')).toBe(1);
    expect(harness.stdout()).toContain('staged staged.md: device-dsn');
  });

  it('should report a matching path without printing it', async () => {
    const { repository, harness } = await createScanSetup();
    await repository.write(`docs/${MARKERS.dsn}.md`, 'clean\n');
    repository.commitAll('path');
    await repository.write(`docs/${MARKERS.deviceName}.md`, 'clean\n');

    expect(await harness.run('scan')).toBe(1);
    const output = harness.stdout();
    expect(output).toMatch(
      /commit [0-9a-f]{7} \[path hidden #1\]: path contains a device-dsn \(value hidden\)/,
    );
    expect(output).toMatch(
      /untracked \[path hidden #2\]: path contains a device-name \(value hidden\)/,
    );
    expect(output).not.toContain(MARKERS.dsn);
    expect(output).not.toContain(MARKERS.deviceName);
  });

  it('should scan the rendered capture report, labels included', async () => {
    const repository = await createGitRepository();
    const harness = await createHarness({ repositoryRoot: repository.directory });
    await harness.run('start', '--device', '1');
    await harness.run('diff', '--label', `owner ${MARKERS.email}`, '--wait', '1');

    const lengthBefore = harness.stdout().length;

    expect(await harness.run('scan')).toBe(1);
    const scanOutput = harness.stdout().slice(lengthBefore);
    expect(scanOutput).toContain('capture report (report): ayla-email');
    expect(scanOutput).not.toContain(MARKERS.email);
  });

  it.each([
    ['a committed binary file', 'docs/D.bin', Buffer.from([0, 1, 2]), 'commit'],
    ['a committed empty file', 'docs/D.md', '', 'commit'],
    ['a committed path git quotes', 'd "q"/D.md', 'clean\n', 'commit'],
    ['a staged binary file', 'docs/D.bin', Buffer.from([0, 1, 2]), 'staged'],
    ['an untracked binary file', 'docs/D.bin', Buffer.from([0, 1, 2]), 'untracked'],
    ['an untracked empty file', 'docs/D.md', '', 'untracked'],
  ])(
    'should flag the device DSN in the path of %s without printing it',
    async (_name, template, content, stage) => {
      const { repository, harness } = await createScanSetup();
      await repository.write(template.replace('D', MARKERS.dsn), content);
      if (stage === 'commit') {
        repository.commitAll('add');
      } else if (stage === 'staged') {
        repository.git('add', '-A');
      }

      const exitCode = await harness.run('scan');

      expect(exitCode).toBe(1);
      expect(harness.stdout()).toMatch(
        /\[path hidden #\d\]: path contains a device-dsn \(value hidden\)/,
      );
      expect(harness.stdout()).not.toContain(MARKERS.dsn);
    },
  );
});
