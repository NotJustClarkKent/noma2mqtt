import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '@/http/server';
import { createLogger } from '@/lib/logger';

describe('buildApp', () => {
  it('should return 200 and ok status from the health endpoint', async () => {
    const app = buildApp(createLogger({ logLevel: 'silent' }));

    const response = await app.request('/api/v1/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('should 404 an unknown route', async () => {
    const app = buildApp(createLogger({ logLevel: 'silent' }));

    const response = await app.request('/nope');

    expect(response.status).toBe(404);
  });

  it('should mount LAN routes if fleet option is provided', async () => {
    const mockTransport = {
      handleKeyExchange: vi.fn(),
      serveCommandPoll: vi.fn().mockReturnValue(null),
      handleDatapointReport: vi.fn(),
    };
    const mockFleet = {
      dsnForIp: vi.fn((ip) => (ip === '127.0.0.1' ? 'DSN1' : null)),
      sessionForDsn: vi.fn().mockReturnValue(mockTransport),
      triggerDiscoveryRefresh: vi.fn(),
    };
    const app = buildApp(createLogger({ logLevel: 'silent' }), {
      fleet: mockFleet,
      getRemoteIp: () => '127.0.0.1',
    });

    const response = await app.request('/local_lan/commands.json');

    expect(response.status).toBe(425); // LAN_COMMANDS_STATUS_NOT_READY
  });

  it('should 404 via the default getConnInfo resolver when no getRemoteIp is provided', async () => {
    const mockFleet = {
      dsnForIp: vi.fn().mockReturnValue('DSN1'),
      sessionForDsn: vi.fn(),
      triggerDiscoveryRefresh: vi.fn(),
    };
    // Omitting getRemoteIp exercises the default getConnInfo closure. Under app.request()
    // there is no connection info, so it resolves to undefined and the router returns 404.
    const app = buildApp(createLogger({ logLevel: 'silent' }), {
      fleet: mockFleet,
    });

    const response = await app.request('/local_lan/commands.json');

    expect(response.status).toBe(404);
    expect(mockFleet.dsnForIp).not.toHaveBeenCalled();
  });
});
