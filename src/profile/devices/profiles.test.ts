import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { deviceProfiles } from '@/profile/devices';
import { buildDiscoveryConfigs } from '@/profile/discovery';

import type { DeviceProfile } from '@/profile/types';

const deviceFolderNames = readdirSync(import.meta.dirname, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const requiredDeviceFiles = [
  'identities.ts',
  'profile.ts',
  'profile.test.ts',
  'README.md',
  'index.ts',
];

const profileCases = deviceProfiles.map((profile) => [profile.product, profile] as const);

/** Builds a fake device whose model matches the profile under test. */
function buildSyntheticDevice(profile: DeviceProfile) {
  return {
    dsn: 'AC000CLARKKENT01',
    model: profile.identities[0].model,
    name: 'Clark Kent Test Device',
  };
}

describe('Device profile registration', () => {
  it.each(deviceFolderNames)(
    'should register the profile exported by the %s device folder',
    async (folderName) => {
      const deviceModule = (await import(join(import.meta.dirname, folderName, 'index.ts'))) as {
        profile?: DeviceProfile;
      };

      expect(deviceModule.profile).toBeDefined();
      expect(deviceProfiles).toContain(deviceModule.profile);
    },
  );

  it('should register exactly one profile per device folder', () => {
    expect(deviceProfiles).toHaveLength(deviceFolderNames.length);
  });

  it('should not register the same oemModel and model pair twice across profiles', () => {
    const pairs = deviceProfiles.flatMap((profile) =>
      profile.identities.map((identity) => `${identity.oemModel}/${identity.model}`),
    );

    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it.each(deviceFolderNames)('should contain the required files in the %s folder', (folderName) => {
    const folderFiles = readdirSync(join(import.meta.dirname, folderName));

    expect(requiredDeviceFiles.filter((file) => !folderFiles.includes(file))).toEqual([]);
  });

  it.each(deviceFolderNames)(
    'should name the product of the %s folder after the folder',
    async (folderName) => {
      const deviceModule = (await import(join(import.meta.dirname, folderName, 'index.ts'))) as {
        profile: DeviceProfile;
      };

      expect(deviceModule.profile.product).toBe(folderName);
    },
  );
});

describe('Device profile contract', () => {
  it.each(profileCases)('should have unique entity ids for %s', (_name, profile) => {
    const ids = profile.entities.map((entity) => entity.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(profileCases)('should have unique state keys for %s', (_name, profile) => {
    const stateKeys = profile.entities.map((entity) => entity.stateKey);

    expect(new Set(stateKeys).size).toBe(stateKeys.length);
  });

  it.each(profileCases)(
    'should back every entity with at least one property for %s',
    (_name, profile) => {
      const entitiesWithoutProperties = profile.entities
        .filter((entity) => entity.properties.length === 0)
        .map((entity) => entity.id);

      expect(entitiesWithoutProperties).toEqual([]);
    },
  );

  it.each(profileCases)(
    'should build discovery configs for a synthetic device for %s',
    (_name, profile) => {
      const configs = buildDiscoveryConfigs({
        device: buildSyntheticDevice(profile),
        profile,
        telemetryEnabled: true,
        telemetryIntervalMs: 3_600_000,
      });

      expect(configs).toHaveLength(profile.entities.length);
    },
  );
});
