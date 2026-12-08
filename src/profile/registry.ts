import { ceilingFanProfile } from '@/profile/ceiling-fan';
import { purifierProdProfile } from '@/profile/purifier-prod';

import type { DeviceProfile } from '@/profile/types';

/**
 * Resolves a device profile based on its OEM model and model strings.
 * Returns undefined if the device is unknown (meaning it should be ignored).
 */
export function findProfile(oemModel: string, model: string): DeviceProfile | undefined {
  if (oemModel === purifierProdProfile.oemModel && model === purifierProdProfile.model) {
    return purifierProdProfile;
  }
  if (oemModel === ceilingFanProfile.oemModel && model === ceilingFanProfile.model) {
    return ceilingFanProfile;
  }
  return undefined;
}
