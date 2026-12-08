import { describe, expect, it, vi } from 'vitest';
import {
  LAN_COMMANDS_STATUS_DONE,
  LAN_COMMANDS_STATUS_NOT_READY,
  LAN_ROUTE_COMMANDS,
  LAN_ROUTE_DATAPOINT,
  LAN_ROUTE_DATAPOINT_ACK,
  LAN_ROUTE_KEY_EXCHANGE,
} from '@/lib/constants';
import { buildLanRoutes } from './lan-routes';
import { LanHandshakeError } from './lan-session';

import type { LanTransportApi, LanFleetApi, GetRemoteIp } from './lan-routes';
import type { KeyExchangeRequest } from './lan-session';

describe('LanRoutes', () => {
  const mockIp = '10.0.0.100';
  const mockDsn = 'AC000123';

  const createMockTransport = (overrides: Partial<LanTransportApi> = {}): LanTransportApi => ({
    handleKeyExchange: vi.fn(),
    serveCommandPoll: vi.fn().mockReturnValue(null),
    handleDatapointReport: vi.fn(),
    enqueueCommand: vi.fn(),
    handleCommandAck: vi.fn(),
    ...overrides,
  });

  const createMockFleet = (
    transport: LanTransportApi | null,
    dsnMap: Record<string, string> = { [mockIp]: mockDsn },
  ): LanFleetApi => ({
    dsnForIp: vi.fn((ip) => dsnMap[ip] || null),
    sessionForDsn: vi.fn((dsn) => (dsn === mockDsn ? transport : null)),
    triggerDiscoveryRefresh: vi.fn(),
  });

  const createGetRemoteIp = (ip: string | undefined): GetRemoteIp => {
    return () => ip;
  };

  it('should return 404 if IP is unknown and trigger discovery refresh', async () => {
    const fleet = createMockFleet(null, {});
    const app = buildLanRoutes(fleet, createGetRemoteIp('unknown-ip'));

    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, { method: 'POST' });
    expect(res.status).toBe(404);
    expect(fleet.triggerDiscoveryRefresh).toHaveBeenCalled();
  });

  it('should return 425 for commands.json when inactive', async () => {
    const mockTransport = createMockTransport({
      serveCommandPoll: vi.fn().mockReturnValue(null),
    });
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_COMMANDS);
    expect(res.status).toBe(LAN_COMMANDS_STATUS_NOT_READY);
    expect(await res.json()).toEqual({});
  });

  it('should return 200 and envelope for commands.json when active and hasMore is false', async () => {
    const env = { enc: 'enc', sign: 'sign' };
    const mockTransport = createMockTransport({
      serveCommandPoll: vi.fn().mockReturnValue({ envelope: env, hasMore: false }),
    });
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_COMMANDS);
    expect(res.status).toBe(LAN_COMMANDS_STATUS_DONE);
    expect(await res.json()).toEqual(env);
  });

  it('should return 206 and envelope for commands.json when active and hasMore is true', async () => {
    const env = { enc: 'enc', sign: 'sign' };
    const mockTransport = createMockTransport({
      serveCommandPoll: vi.fn().mockReturnValue({ envelope: env, hasMore: true }),
    });
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_COMMANDS);
    expect(res.status).toBe(206);
    expect(await res.json()).toEqual(env);
  });

  it('should extract time_1 as exact string and respond with bare literal', async () => {
    const rawJson =
      '{"keyExchange":{"key_id":1234,"random_1":"r1","time_1":9007199254740999123,"proto":1,"ver":1}}';

    const mockTransport = createMockTransport({
      handleKeyExchange: vi.fn((req: KeyExchangeRequest) => {
        expect(req.time_1).toBe('9007199254740999123'); // Exact string extracted
        return { random_2: 'r2', time_2: '12345' };
      }),
    });
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, {
      method: 'POST',
      body: rawJson,
      headers: { 'Content-Type': 'application/json' },
    });

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toBe('{"random_2":"r2","time_2":12345}'); // Bare literal!
  });

  it('should return 400 for invalid JSON in key_exchange', async () => {
    const fleet = createMockFleet(createMockTransport());
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));
    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, {
      method: 'POST',
      body: 'bad json',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON' });
  });

  it('should return 400 if keyExchange object is missing', async () => {
    const fleet = createMockFleet(createMockTransport());
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));
    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, {
      method: 'POST',
      body: '{"other":{}}',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Missing keyExchange object' });
  });

  it('should return 400 when time_1 cannot be extracted as an integer', async () => {
    const fleet = createMockFleet(createMockTransport());
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));
    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, {
      method: 'POST',
      body: '{"keyExchange":{"key_id":1234,"random_1":"r1","proto":1,"ver":1}}',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Missing or invalid time_1' });
  });

  it('should return 400 on LanHandshakeError', async () => {
    const mockTransport = createMockTransport({
      handleKeyExchange: vi.fn(() => {
        throw new LanHandshakeError('Bad proto');
      }),
    });
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, {
      method: 'POST',
      body: '{"keyExchange":{"time_1":123}}',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Bad proto' });
  });

  it('should return 500 on other errors during key_exchange', async () => {
    const mockTransport = createMockTransport({
      handleKeyExchange: vi.fn(() => {
        throw new Error('Boom');
      }),
    });
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_KEY_EXCHANGE, {
      method: 'POST',
      body: '{"keyExchange":{"time_1":123}}',
    });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });

  it('should accept datapoint report and call transport', async () => {
    const mockTransport = createMockTransport();
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_DATAPOINT, {
      method: 'POST',
      body: JSON.stringify({ enc: 'enc', sign: 'sign' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(mockTransport.handleDatapointReport).toHaveBeenCalledWith({ enc: 'enc', sign: 'sign' });
  });

  it('should handle invalid JSON in datapoint report gracefully', async () => {
    const fleet = createMockFleet(createMockTransport());
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_DATAPOINT, {
      method: 'POST',
      body: 'bad json',
    });
    expect(res.status).toBe(200); // Still 200
  });

  it('should not call transport if enc/sign are missing in datapoint report', async () => {
    const mockTransport = createMockTransport();
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_DATAPOINT, {
      method: 'POST',
      body: JSON.stringify({ wrong: 'format' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(200);
    expect(mockTransport.handleDatapointReport).not.toHaveBeenCalled();
  });

  it('should accept plaintext ACK and call handleCommandAck, returning 200', async () => {
    const mockTransport = createMockTransport();
    const fleet = createMockFleet(mockTransport);
    const app = buildLanRoutes(fleet, createGetRemoteIp(mockIp));

    const res = await app.request(LAN_ROUTE_DATAPOINT_ACK, {
      method: 'POST',
      body: JSON.stringify({ id: 'cmd12345', ack_status: 0, ack_message: 2 }),
      headers: { 'Content-Type': 'application/json' },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(mockTransport.handleCommandAck).toHaveBeenCalledWith({
      id: 'cmd12345',
      ackStatus: 0,
      ackMessage: 2,
    });
  });
});
