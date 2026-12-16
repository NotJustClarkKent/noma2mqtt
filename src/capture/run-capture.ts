import { parseArgs } from 'node:util';
import { DIFF_DEFAULT_WAIT_SECONDS } from './capture-constants';
import { CaptureUsageError, describeCaptureError } from './capture-errors';
import { createCaptureStore } from './capture-store';
import { runDevices } from './devices-command';
import { runDiff } from './diff-command';
import { runDoctor } from './doctor-command';
import { runReport } from './report-command';
import { runScan } from './scan-command';
import { runStart } from './start-command';

import type { CaptureDependencies, CommandResult } from './capture-types';

export const CAPTURE_USAGE = [
  'Usage: npm run capture -- <command>',
  '  doctor                          check Node, Ayla settings and sign-in',
  '  devices                         list the account devices',
  '  start --device <n> [--replace]  save a baseline for device n (--replace discards an existing capture)',
  `  diff --label "<action>" [--wait <seconds>]   record what changed (default wait ${DIFF_DEFAULT_WAIT_SECONDS}s)`,
  '  diff --idle [--wait <seconds>]  watch with no action to find values that move on their own',
  '  report                          print the shareable capture',
  '  scan                            check this branch for your own personal data',
];

/** Parses `--wait`/`--device` style positive integers. */
function parsePositiveInteger(flag: string, text: string): number {
  if (!/^[1-9]\d*$/.test(text)) {
    throw new CaptureUsageError(`${flag} must be a positive whole number.`);
  }
  return Number(text);
}

/** Parses a command's flags strictly, turning parser failures into usage errors. */
function parseFlags<const Options extends Record<string, { type: 'string' | 'boolean' }>>(
  args: string[],
  options: Options,
) {
  try {
    const { values, positionals } = parseArgs({
      args,
      options,
      strict: true,
      allowPositionals: true,
    });
    if (positionals.length > 0) {
      throw new CaptureUsageError(`Unexpected argument "${positionals[0]}".`);
    }
    return values;
  } catch (error) {
    if (error instanceof CaptureUsageError) {
      throw error;
    }
    throw new CaptureUsageError(error instanceof Error ? error.message : 'Invalid arguments.');
  }
}

/** Dispatches one command and returns what to print. */
async function dispatch(argv: string[], dependencies: CaptureDependencies): Promise<CommandResult> {
  const [command, ...args] = argv;
  const store = createCaptureStore(dependencies.captureDirectory);

  switch (command) {
    case 'doctor':
      parseFlags(args, {});
      return runDoctor(dependencies);
    case 'devices':
      parseFlags(args, {});
      return runDevices(dependencies);
    case 'start': {
      const flags = parseFlags(args, { device: { type: 'string' }, replace: { type: 'boolean' } });
      if (flags.device === undefined) {
        throw new CaptureUsageError('start needs --device <n>. Run "devices" to see the numbers.');
      }
      return runStart(dependencies, store, {
        deviceNumber: parsePositiveInteger('--device', flags.device),
        shouldReplace: flags.replace === true,
      });
    }
    case 'diff': {
      const flags = parseFlags(args, {
        label: { type: 'string' },
        wait: { type: 'string' },
        idle: { type: 'boolean' },
      });
      const label = flags.label?.trim();
      if (flags.idle && flags.label !== undefined) {
        throw new CaptureUsageError('diff takes either --label or --idle, not both.');
      }
      if (!flags.idle && !label) {
        throw new CaptureUsageError('diff needs --label "<what you did in the app>" or --idle.');
      }
      const waitSeconds =
        flags.wait === undefined
          ? DIFF_DEFAULT_WAIT_SECONDS
          : parsePositiveInteger('--wait', flags.wait);
      return runDiff(
        dependencies,
        store,
        flags.idle ? { mode: 'idle', waitSeconds } : { mode: 'action', label: label!, waitSeconds },
      );
    }
    case 'report':
      parseFlags(args, {});
      return runReport(store);
    case 'scan':
      parseFlags(args, {});
      return runScan(dependencies, store);
    default:
      throw new CaptureUsageError(
        command === undefined ? 'No command given.' : `Unknown command "${command}".`,
      );
  }
}

/**
 * Runs one capture command and returns its exit code; output goes through the two writers.
 * A usage error also prints the usage text.
 *
 * @example
 * ```ts
 * process.exitCode = await runCapture(process.argv.slice(2), dependencies, output);
 * ```
 */
export async function runCapture(
  argv: string[],
  dependencies: CaptureDependencies,
  output: { stdout(text: string): void; stderr(text: string): void },
): Promise<number> {
  try {
    const { lines, exitCode } = await dispatch(argv, dependencies);
    output.stdout(`${lines.join('\n')}\n`);
    return exitCode;
  } catch (error) {
    output.stderr(`${describeCaptureError(error)}\n`);
    if (error instanceof CaptureUsageError) {
      output.stderr(`${CAPTURE_USAGE.join('\n')}\n`);
    }
    return 1;
  }
}
