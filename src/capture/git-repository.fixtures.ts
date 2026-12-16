import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { trackDirectoryForRemoval } from './fake-account.fixtures';

/** A throwaway git repository with a `main` base commit and a checked-out `feature` branch. */
export async function createGitRepository(baseRemoteRef = 'refs/remotes/upstream/main') {
  const directory = await mkdtemp(join(tmpdir(), 'noma-capture-repo-'));
  trackDirectoryForRemoval(directory);

  /** Runs git in the repository with a fixed identity and no user config. */
  function git(...args: string[]): string {
    return execFileSync(
      'git',
      [
        '-C',
        directory,
        '-c',
        'user.name=Clark Kent',
        '-c',
        'user.email=clark@example.com',
        ...args,
      ],
      {
        env: {
          PATH: process.env.PATH,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_SYSTEM: '/dev/null',
        },
        encoding: 'utf8',
      },
    );
  }

  /** Writes a file, creating parent directories. */
  async function write(path: string, content: string | Buffer): Promise<void> {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  }

  git('init', '-q', '-b', 'main');
  await write('.gitignore', 'ignored/\n');
  await write('README.md', 'Placeholder readme.\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  if (baseRemoteRef) {
    git('update-ref', baseRemoteRef, 'HEAD');
  }
  git('checkout', '-q', '-b', 'feature');

  return {
    directory,
    git,
    write,
    commitAll: (message: string) => {
      git('add', '-A');
      git('commit', '-q', '-m', message);
    },
  };
}
