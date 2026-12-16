import { join } from 'node:path';
import { withRequestTimeout } from './capture-api';
import { CAPTURE_DIRECTORY_NAME, CAPTURE_REQUEST_TIMEOUT_MS } from './capture-constants';
import { runCapture } from './run-capture';

/** Loads a local .env into process.env when present; a missing file is a no-op. */
function loadLocalEnv(): void {
  try {
    process.loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
}

loadLocalEnv();

const repositoryRoot = process.cwd();

process.exitCode = await runCapture(
  process.argv.slice(2),
  {
    fetch: withRequestTimeout(globalThis.fetch, CAPTURE_REQUEST_TIMEOUT_MS),
    env: process.env,
    now: () => Date.now(),
    sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    captureDirectory: join(repositoryRoot, CAPTURE_DIRECTORY_NAME),
    repositoryRoot,
    nodeVersion: process.version,
  },
  {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  },
);
