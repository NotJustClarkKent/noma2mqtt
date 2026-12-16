import { CLOUD_TELEMETRY_SYNCED_AT_PROP } from '@/lib/constants';
import { deviceProfiles } from '@/profile/devices';
import { findProfile } from '@/profile/registry';
import { fetchAccountDevices, fetchLiveProperties, withCloudClient } from './capture-api';
import { CAPTURE_FILE_VERSION } from './capture-constants';
import { CaptureUsageError } from './capture-errors';
import { createSalt, hashText, redactProperties } from './fingerprint';
import { printable } from './format';
import { formatPropertyTable } from './property-table';

import type { CaptureStore } from './capture-store';
import type { CaptureDependencies, CaptureFile, CommandResult } from './capture-types';

export interface StartOptions {
  deviceNumber: number;
  shouldReplace: boolean;
}

/** Products whose every API-sourced property is present on the device. */
function findMatchingProducts(propertyNames: ReadonlySet<string>): string[] {
  return deviceProfiles
    .filter((profile) => {
      const required = profile.entities
        .flatMap((entity) => entity.properties)
        .filter((name) => name !== CLOUD_TELEMETRY_SYNCED_AT_PROP);
      return required.length > 0 && required.every((name) => propertyNames.has(name));
    })
    .map((profile) => profile.product);
}

/**
 * Saves the baseline for one device and prints its property table and any existing profile it fits.
 *
 * @throws CaptureUsageError when a capture exists and replacing was not requested, or the device number is out of range
 *
 * @example
 * ```ts
 * const { lines } = await runStart(dependencies, store, { deviceNumber: 1, shouldReplace: false });
 * ```
 */
export async function runStart(
  dependencies: CaptureDependencies,
  store: CaptureStore,
  options: StartOptions,
): Promise<CommandResult> {
  if ((await store.exists()) && !options.shouldReplace) {
    throw new CaptureUsageError(
      'A capture already exists and its observations would be lost. Pass --replace to discard it.',
    );
  }

  const { device, liveProperties } = await withCloudClient(dependencies, async (client) => {
    const devices = await fetchAccountDevices(client);
    const selected = devices[options.deviceNumber - 1];
    if (!selected) {
      throw new CaptureUsageError(
        `Device number ${options.deviceNumber} is not in the list (1-${devices.length}). Run "devices" to see it.`,
      );
    }
    return { device: selected, liveProperties: await fetchLiveProperties(client, selected.dsn) };
  });

  const salt = createSalt();
  const properties = redactProperties(salt, liveProperties);
  const capture: CaptureFile = {
    version: CAPTURE_FILE_VERSION,
    salt,
    deviceHash: hashText(salt, device.dsn),
    oemModel: device.oemModel,
    model: device.model,
    properties,
    backgroundPropertyNames: [],
    observations: [],
  };
  await store.save(capture);

  const registered = findProfile(device.oemModel, device.model);
  const matchingProducts = findMatchingProducts(new Set(properties.map(({ name }) => name)));

  return {
    lines: [
      `Device ${options.deviceNumber} captured.`,
      `oem_model: ${printable(device.oemModel)}`,
      `model: ${printable(device.model)}`,
      registered
        ? `Identity pair already supported by profile "${registered.product}".`
        : 'Identity pair is not registered in any profile.',
      matchingProducts.length > 0
        ? `Existing profiles whose properties are all present: ${matchingProducts.join(', ')}`
        : 'No existing profile has all of its properties on this device.',
      '',
      `Properties (${properties.length}):`,
      ...formatPropertyTable(properties),
      '',
      'Baseline saved. Next: npm run capture -- diff --label "<what you changed in the app>"',
    ],
    exitCode: 0,
  };
}
