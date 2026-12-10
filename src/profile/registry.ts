import { deviceProfiles } from '@/profile/devices';

import type { DeviceProfile } from '@/profile/types';

/**
 * Resolves a device profile based on its OEM model and model strings.
 * Returns undefined if the device is unknown (meaning it should be ignored).
 */
export function findProfile(oemModel: string, model: string): DeviceProfile | undefined {
  return deviceProfiles.find((profile) =>
    profile.identities.some(
      (identity) => identity.oemModel === oemModel && identity.model === model,
    ),
  );
}
