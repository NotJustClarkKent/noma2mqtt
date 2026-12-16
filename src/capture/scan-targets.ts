import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { SCAN_MAX_FILE_BYTES } from './capture-constants';
import { CaptureUsageError } from './capture-errors';

const execFileAsync = promisify(execFile);
const GIT_MAX_BUFFER_BYTES = 64 * 1024 * 1024;
const BASE_REMOTES = ['upstream', 'origin'] as const;
const BASE_BRANCHES = ['main', 'master'] as const;

/** Where a piece of scanned text came from; commits are named by short id. */
export type ScanLocation = string;

/** Text a scan reads: the added lines of one file in one place, or a commit message. */
export interface ScanSource {
  location: ScanLocation;
  path: string;
  lines: string[];
}

/** Everything the scan will search, plus content it could not read as text. */
export interface ScanTargets {
  baseRef: string;
  sources: ScanSource[];
  unreadable: Array<{ location: ScanLocation; path: string }>;
  /** Every changed path in every location, taken from git's NUL-separated names, readable or not. */
  paths: Array<{ location: ScanLocation; path: string }>;
}

interface ParsedFileDiff {
  path: string;
  addedLines: string[];
  isBinary: boolean;
}

export const COMMIT_MESSAGE_PATH = '(commit message)';
const SHORT_COMMIT_LENGTH = 7;
const DIFF_FLAGS = [
  '--unified=0',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
] as const;

/** Runs git with an argument array (never a shell) and returns stdout. */
async function runGit(directory: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', directory, ...args], {
    maxBuffer: GIT_MAX_BUFFER_BYTES,
  });
  return stdout;
}

/** Resolves a ref to a commit id, or undefined when it does not exist. */
async function resolveCommit(directory: string, ref: string): Promise<string | undefined> {
  try {
    return (
      await runGit(directory, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
    ).trim();
  } catch {
    return undefined;
  }
}

/** Lists remote-tracking refs that could be the default branch, upstream before origin. */
async function listBaseCandidates(directory: string): Promise<string[]> {
  const candidates: string[] = [];
  for (const remote of BASE_REMOTES) {
    try {
      const head = await runGit(directory, [
        'symbolic-ref',
        '--quiet',
        '--short',
        `refs/remotes/${remote}/HEAD`,
      ]);
      candidates.push(head.trim());
    } catch {
      // The remote's HEAD is not set locally; the named branches below are tried instead.
    }
    for (const branch of BASE_BRANCHES) {
      candidates.push(`${remote}/${branch}`);
    }
  }
  return candidates;
}

/** Finds the first base ref that exists; fails loudly when none does. */
async function findBaseRef(directory: string): Promise<string> {
  const candidates = await listBaseCandidates(directory);
  for (const candidate of candidates) {
    if (await resolveCommit(directory, candidate)) {
      return candidate;
    }
  }
  throw new CaptureUsageError(
    `No base branch found to compare against (looked for ${[...new Set(candidates)].join(', ')}). Fetch the default branch from your remote and run scan again.`,
  );
}

/**
 * Extracts each file's added lines from git diff output by reading hunks, so an added line whose
 * text starts with "++" is kept. Combined (merge) diffs count a line as added when any parent
 * column shows "+".
 */
export function parseDiff(diff: string): ParsedFileDiff[] {
  const files: ParsedFileDiff[] = [];
  let current: ParsedFileDiff | undefined;
  let isInHunk = false;
  let parentColumns = 1;

  for (const line of diff.split('\n')) {
    const gitHeader = /^diff --git a\/(.+) b\/\1$/.exec(line);
    const combinedHeader = /^diff --(?:cc|combined) (.+)$/.exec(line);
    if (gitHeader || combinedHeader || line.startsWith('diff --git ')) {
      current = {
        path: gitHeader?.[1] ?? combinedHeader?.[1] ?? '(path not parsed)',
        addedLines: [],
        isBinary: false,
      };
      files.push(current);
      isInHunk = false;
    } else if (current && line.startsWith('@@')) {
      isInHunk = true;
      parentColumns = /^@+/.exec(line)![0].length - 1;
    } else if (current && !isInHunk && /^(Binary files |GIT binary patch)/.test(line)) {
      current.isBinary = true;
    } else if (current && isInHunk && !line.startsWith('\\')) {
      if (line.slice(0, parentColumns).includes('+')) {
        current.addedLines.push(line.slice(parentColumns));
      }
    }
  }
  return files;
}

/** Turns diff output into sources, noting binary files that cannot be scanned. */
function collectDiffSources(
  diff: string,
  location: ScanLocation,
  targets: Pick<ScanTargets, 'sources' | 'unreadable'>,
): void {
  for (const file of parseDiff(diff)) {
    if (file.isBinary) {
      targets.unreadable.push({ location, path: file.path });
    } else if (file.addedLines.length > 0) {
      targets.sources.push({ location, path: file.path, lines: file.addedLines });
    }
  }
}

/** Splits `git log` output written with NUL-delimited commit headers into commits. */
function parseCommitLog(log: string): Array<{ hash: string; message: string; diff: string }> {
  const parts = log.split('\0');
  const commits: Array<{ hash: string; message: string; diff: string }> = [];
  for (let index = 1; index + 2 < parts.length; index += 3) {
    commits.push({ hash: parts[index]!, message: parts[index + 1]!, diff: parts[index + 2]! });
  }
  return commits;
}

/** Splits NUL-separated git output into non-empty entries. */
function splitNul(output: string): string[] {
  return output.split('\0').filter((entry) => entry.length > 0);
}

/** Reads an untracked file as text, or undefined when it is binary or too large. */
async function readUntrackedLines(root: string, path: string): Promise<string[] | undefined> {
  const buffer = await readFile(join(root, path));
  if (buffer.length > SCAN_MAX_FILE_BYTES || buffer.includes(0)) {
    return undefined;
  }
  return buffer.toString('utf8').split('\n');
}

/**
 * Gathers what a scan must search, because all of it can end up public: every commit between the
 * merge base with the default branch and HEAD (messages and added lines, merge resolutions
 * included), the index and the working tree separately, and untracked files that are not ignored.
 *
 * @throws CaptureUsageError when no base branch exists locally
 *
 * @example
 * ```ts
 * const targets = await collectScanTargets(process.cwd());
 * ```
 */
export async function collectScanTargets(directory: string): Promise<ScanTargets> {
  const root = (await runGit(directory, ['rev-parse', '--show-toplevel'])).trim();
  const baseRef = await findBaseRef(root);
  const baseCommit = (await runGit(root, ['merge-base', 'HEAD', baseRef])).trim();
  const git = (args: string[]) => runGit(root, ['-c', 'core.quotePath=false', ...args]);

  const targets: ScanTargets = { baseRef, sources: [], unreadable: [], paths: [] };

  /** Records every path git lists as changed, including binary, empty and specially quoted ones. */
  const recordPaths = (output: string, location: ScanLocation) => {
    for (const path of splitNul(output)) {
      targets.paths.push({ location, path });
    }
  };

  const log = await git([
    'log',
    '--cc',
    '-p',
    ...DIFF_FLAGS,
    '--format=%x00%H%x00%B%x00',
    `${baseCommit}..HEAD`,
  ]);
  for (const commit of parseCommitLog(log)) {
    const location = `commit ${commit.hash.slice(0, SHORT_COMMIT_LENGTH)}`;
    targets.sources.push({
      location,
      path: COMMIT_MESSAGE_PATH,
      lines: commit.message.split('\n'),
    });
    collectDiffSources(commit.diff, location, targets);
    recordPaths(
      await git([
        'diff-tree',
        '-r',
        '-m',
        '--root',
        '--no-commit-id',
        '--name-only',
        '-z',
        '--no-renames',
        commit.hash,
      ]),
      location,
    );
  }

  collectDiffSources(await git(['diff', '--cached', ...DIFF_FLAGS]), 'staged', targets);
  collectDiffSources(await git(['diff', ...DIFF_FLAGS]), 'unstaged', targets);
  recordPaths(await git(['diff', '--cached', '--name-only', '-z', '--no-renames']), 'staged');
  recordPaths(await git(['diff', '--name-only', '-z', '--no-renames']), 'unstaged');

  const untrackedPaths = splitNul(
    await git(['ls-files', '--others', '--exclude-standard', '--full-name', '-z']),
  );
  for (const path of untrackedPaths) {
    targets.paths.push({ location: 'untracked', path });
    const lines = await readUntrackedLines(root, path);
    if (lines) {
      targets.sources.push({ location: 'untracked', path, lines });
    } else {
      targets.unreadable.push({ location: 'untracked', path });
    }
  }

  return targets;
}
