import { describe, expect, it, vi } from 'vitest';
import { TRANSPORT_SOURCE_LAN, TRANSPORT_SOURCE_CLOUD } from '@/lib/constants';
import { DeviceLanState } from './lan/device-lan-state';
import { TransportSelector } from './transport-selector';

import type { LanFleet } from './lan/lan-fleet';
import type { DatapointWrite } from './lan/types';
import type { CloudClient } from '@/cloud/cloud-client';
import type { Logger } from 'pino';

describe('TransportSelector', () => {
  it('should select LAN transport when device is active on LAN', () => {
    const mockState = new DeviceLanState();
    mockState.localRegAccepted();
    mockState.handshakeSuccess(); // Sets state to Active

    const mockFleet = {
      stateForDsn: vi.fn().mockReturnValue(mockState),
    } as unknown as LanFleet;

    const selector = new TransportSelector({ fleet: mockFleet });
    const transport = selector.selectTransport('DSN1');

    expect(transport.type).toBe(TRANSPORT_SOURCE_LAN);
    expect(mockFleet.stateForDsn).toHaveBeenCalledWith('DSN1');
  });

  it('should select Cloud transport when device is not active on LAN', () => {
    const mockState = new DeviceLanState();
    mockState.offline(); // Sets state to OfflineOnLan

    const mockFleet = {
      stateForDsn: vi.fn().mockReturnValue(mockState),
    } as unknown as LanFleet;

    const selector = new TransportSelector({ fleet: mockFleet });
    const transport = selector.selectTransport('DSN1');

    expect(transport.type).toBe(TRANSPORT_SOURCE_CLOUD);
  });

  it('should call enqueueCommand on LAN session when writing to active LAN device', async () => {
    const mockState = new DeviceLanState();
    mockState.localRegAccepted();
    mockState.handshakeSuccess();

    const mockSession = {
      enqueueCommand: vi.fn(),
    };
    const mockFleet = {
      stateForDsn: vi.fn().mockReturnValue(mockState),
      sessionForDsn: vi.fn().mockReturnValue(mockSession),
    } as unknown as LanFleet;

    const selector = new TransportSelector({ fleet: mockFleet });
    const transport = selector.selectTransport('DSN1');

    const write: DatapointWrite = { name: 'power_prop', value: 1, baseType: 'integer' };
    await transport.writeDatapoint(write, 'cmd12345');
    expect(mockFleet.sessionForDsn).toHaveBeenCalledWith('DSN1');
    expect(mockSession.enqueueCommand).toHaveBeenCalledWith(write, 'cmd12345');
  });

  it('should call cloudClient.request when writing to offline LAN device', async () => {
    const mockState = new DeviceLanState();
    mockState.offline();

    const mockFleet = {
      stateForDsn: vi.fn().mockReturnValue(mockState),
    } as unknown as LanFleet;

    const mockCloudClient = {
      request: vi.fn().mockResolvedValue({}),
    } as unknown as CloudClient;

    const selector = new TransportSelector({ fleet: mockFleet, cloudClient: mockCloudClient });
    const transport = selector.selectTransport('DSN1');

    const write: DatapointWrite = { name: 'power_prop', value: 1, baseType: 'integer' };
    await transport.writeDatapoint(write, 'cmd12345');
    expect(mockCloudClient.request).toHaveBeenCalledWith(
      '/apiv1/dsns/DSN1/properties/power_prop/datapoints.json',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ datapoint: { value: 1 } }),
      },
    );
  });

  it('should log a warning and no-op without crash when cloud client is missing on offline device', async () => {
    const mockState = new DeviceLanState();
    mockState.offline();

    const mockFleet = {
      stateForDsn: vi.fn().mockReturnValue(mockState),
    } as unknown as LanFleet;

    const mockLogger = {
      warn: vi.fn(),
    } as unknown as Logger;

    const selector = new TransportSelector({ fleet: mockFleet, logger: mockLogger });
    const transport = selector.selectTransport('DSN1');

    const write: DatapointWrite = { name: 'power_prop', value: 1, baseType: 'integer' };
    await transport.writeDatapoint(write, 'cmd12345');
    expect(mockLogger.warn).toHaveBeenCalled();
  });

  it('should throw an error when writing to active LAN device but session is not available', async () => {
    const mockState = new DeviceLanState();
    mockState.localRegAccepted();
    mockState.handshakeSuccess();

    const mockFleet = {
      stateForDsn: vi.fn().mockReturnValue(mockState),
      sessionForDsn: vi.fn().mockReturnValue(null),
    } as unknown as LanFleet;

    const selector = new TransportSelector({ fleet: mockFleet });
    const transport = selector.selectTransport('DSN1');

    const write: DatapointWrite = { name: 'power_prop', value: 1, baseType: 'integer' };
    await expect(transport.writeDatapoint(write, 'cmd12345')).rejects.toThrow(
      'LAN session not available for DSN DSN1',
    );
  });
});
