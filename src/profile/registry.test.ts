import { describe, it, expect } from 'vitest';
import { ceilingFanProfile } from '@/profile/devices/ceiling-fan/ceiling-fan';
import { purifierProdProfile } from '@/profile/devices/purifier-prod/purifier-prod';
import { findProfile } from '@/profile/registry';

describe('Profile Registry', () => {
  it('should resolve the purifier-prod AY008ESP1 profile', () => {
    const profile = findProfile('purifier-prod', 'AY008ESP1');
    expect(profile).toBe(purifierProdProfile);
  });

  it('should resolve the ceiling-fan AY028ESP1 profile', () => {
    const profile = findProfile('ceiling-fan', 'AY028ESP1');
    expect(profile).toBe(ceilingFanProfile);
  });

  it('should return undefined for an unknown oem_model', () => {
    const profile = findProfile('unknown-oem', 'AY008ESP1');
    expect(profile).toBeUndefined();
  });

  it('should return undefined for an unknown model', () => {
    const profile = findProfile('purifier-prod', 'unknown-model');
    expect(profile).toBeUndefined();
  });
});
