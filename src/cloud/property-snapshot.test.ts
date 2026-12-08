import { describe, it, expect, vi } from 'vitest';
import { fetchDeviceProperties } from './property-snapshot';

import type { CloudClient } from './cloud-client';

describe('fetchDeviceProperties', () => {
  it('should parse properties.json into name/value pairs', async () => {
    const mockClient = {
      request: vi.fn().mockImplementation(async (path, init, parse) => {
        expect(path).toBe('/apiv1/dsns/DSN1/properties.json');
        return parse([
          { property: { name: 'power_prop', value: 1, base_type: 'boolean' } },
          { property: { name: 'motorSpeed_prop', value: 1600, base_type: 'integer' } },
          { property: { name: 'version', value: '1.2.3', base_type: 'string' } },
        ]);
      }),
      stop: vi.fn(),
    } as unknown as CloudClient;

    const properties = await fetchDeviceProperties(mockClient, 'DSN1');

    expect(properties).toEqual([
      { name: 'power_prop', value: 1 },
      { name: 'motorSpeed_prop', value: 1600 },
      { name: 'version', value: '1.2.3' },
    ]);
  });

  it('should return an empty array when the device has no properties', async () => {
    const mockClient = {
      request: vi.fn().mockImplementation(async (path, init, parse) => parse([])),
      stop: vi.fn(),
    } as unknown as CloudClient;

    expect(await fetchDeviceProperties(mockClient, 'DSN1')).toEqual([]);
  });
});
