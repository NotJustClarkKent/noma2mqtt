import { profile as ceilingFan } from '@/profile/devices/ceiling-fan';
import { profile as iqAirPurifier } from '@/profile/devices/iq-air-purifier';

import type { DeviceProfile } from '@/profile/types';

/**
 * Every device profile the bridge supports. Adding a device means adding its folder under
 * `src/profile/devices/` and one entry here; `profiles.test.ts` fails if either is missing.
 *
 * @example
 * import { profile as newDevice } from '@/profile/devices/new-device';
 *
 * export const deviceProfiles: readonly DeviceProfile[] = [iqAirPurifier, ceilingFan, newDevice];
 */
export const deviceProfiles: readonly DeviceProfile[] = [iqAirPurifier, ceilingFan];
