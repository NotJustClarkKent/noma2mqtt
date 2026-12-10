import type { DeviceIdentity } from '@/profile/types';

/** Every oem_model/model pair confirmed on hardware to use this profile's property set. */
export const identities = [
  { oemModel: 'purifier-prod', model: 'AY008ESP1' },
] as const satisfies readonly [DeviceIdentity, ...DeviceIdentity[]];
