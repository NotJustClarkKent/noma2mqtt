import { findProfile } from '@/profile/registry';
import { fetchAccountDevices, withCloudClient } from './capture-api';
import { formatTable } from './format';

import type { CaptureDependencies, CommandResult } from './capture-types';

/**
 * Lists the account's devices as a numbered table; the number is what `start --device` takes.
 *
 * @example
 * ```ts
 * const { lines } = await runDevices(dependencies);
 * ```
 */
export async function runDevices(dependencies: CaptureDependencies): Promise<CommandResult> {
  const devices = await withCloudClient(dependencies, fetchAccountDevices);
  if (devices.length === 0) {
    return { lines: ['No devices on this account.'], exitCode: 0 };
  }

  const rows = devices.map((device, index) => [
    String(index + 1),
    device.name ?? 'unknown',
    device.connectionStatus,
    device.oemModel,
    device.model,
    findProfile(device.oemModel, device.model) ? 'yes' : 'no',
  ]);

  return {
    lines: formatTable(['#', 'name', 'status', 'oem_model', 'model', 'supported'], rows),
    exitCode: 0,
  };
}
