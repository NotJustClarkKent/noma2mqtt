import { fetchAccountDevices, withCloudClient } from './capture-api';
import { OPTIONAL_AYLA_VARIABLES, REQUIRED_AYLA_VARIABLES } from './capture-constants';
import { describeCaptureError } from './capture-errors';

import type { CaptureDependencies, CommandResult } from './capture-types';

/**
 * Reports the Node version and which Ayla settings are set (never their values), then tests sign-in.
 *
 * @example
 * ```ts
 * const { lines, exitCode } = await runDoctor(dependencies);
 * ```
 */
export async function runDoctor(dependencies: CaptureDependencies): Promise<CommandResult> {
  const lines = [`Node: ${dependencies.nodeVersion}`];

  const missing = REQUIRED_AYLA_VARIABLES.filter((variable) => !dependencies.env[variable]);
  for (const variable of REQUIRED_AYLA_VARIABLES) {
    lines.push(`${variable}: ${dependencies.env[variable] ? 'set' : 'MISSING'}`);
  }
  for (const variable of Object.values(OPTIONAL_AYLA_VARIABLES)) {
    lines.push(`${variable}: ${dependencies.env[variable] ? 'set' : 'not set (optional)'}`);
  }

  if (missing.length > 0) {
    lines.push('Sign-in: not tested, settings are missing. Add them to .env with your own editor.');
    return { lines, exitCode: 1 };
  }

  try {
    const devices = await withCloudClient(dependencies, fetchAccountDevices);
    lines.push(`Sign-in: ok, ${devices.length} device(s) on the account.`);
    return { lines, exitCode: 0 };
  } catch (error) {
    lines.push(`Sign-in: FAILED. ${describeCaptureError(error)}`);
    return { lines, exitCode: 1 };
  }
}
