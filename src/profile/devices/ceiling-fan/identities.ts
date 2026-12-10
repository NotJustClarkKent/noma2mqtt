import type { DeviceIdentity } from '@/profile/types';

/** Every oem_model/model pair confirmed on hardware to use this profile's property set. */
export const identities = [
  { oemModel: 'ceiling-fan', model: 'AY028ESP1' },
] as const satisfies readonly [DeviceIdentity, ...DeviceIdentity[]];
