import { describe, it, expect, vi } from 'vitest';
import { listDevices, onlineDevices } from './device-discovery';

import type { CloudClient } from './cloud-client';

describe('device-discovery', () => {
  it('should parse devices.json and map fields', async () => {
    const mockClient = {
      request: vi.fn().mockImplementation(async (path, init, parse) => {
        return parse([
          {
            device: {
              dsn: 'DSN1',
              model: 'model1',
              oem_model: 'oem1',
              lan_ip: '10.0.0.1',
              connection_status: 'Online',
              name: 'model1',
            },
          },
          {
            device: {
              dsn: 'DSN2',
              model: 'model2',
              oem_model: 'oem2',
              lan_ip: null,
              connection_status: 'Offline',
              name: 'model2',
            },
          },
        ]);
      }),
      stop: vi.fn(),
    } as unknown as CloudClient;

    const devices = await listDevices(mockClient);

    expect(devices).toHaveLength(2);
    expect(devices[0]).toEqual({
      dsn: 'DSN1',
      model: 'model1',
      oemModel: 'oem1',
      lanIp: '10.0.0.1',
      connectionStatus: 'Online',
      name: 'model1',
    });
    expect(devices[1]!.lanIp).toBeNull();
  });

  it('should filter online devices', () => {
    const devices = [
      {
        dsn: 'dsn1',
        model: 'model1',
        oemModel: 'oem1',
        lanIp: '10.0.0.1',
        connectionStatus: 'Online',
        name: 'model1',
      },
      {
        dsn: 'dsn2',
        model: 'model2',
        oemModel: 'oem2',
        lanIp: null,
        connectionStatus: 'Offline',
        name: 'model2',
      },
    ];

    const online = onlineDevices(devices);
    expect(online).toHaveLength(1);
    expect(online[0]!.dsn).toBe('dsn1');
  });
});
