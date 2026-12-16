import { CaptureUsageError } from './capture-errors';
import { hashText } from './fingerprint';

import type { AccountDevice, CaptureFile } from './capture-types';

/** Finds the account device a capture was started from, by salted DSN hash. */
export function findCapturedDevice(devices: AccountDevice[], capture: CaptureFile): AccountDevice {
  const device = devices.find(({ dsn }) => hashText(capture.salt, dsn) === capture.deviceHash);
  if (!device) {
    throw new CaptureUsageError(
      'The captured device is no longer on this account. Run "start --device <n> --replace" to begin again.',
    );
  }
  return device;
}
