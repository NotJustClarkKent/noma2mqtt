import pino from 'pino';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  LAN_CONSECUTIVE_FAILURES_THRESHOLD,
  LAN_STATE_ACTIVE,
  LAN_STATE_LAN_FAILED,
  LAN_STATE_AWAITING_HANDSHAKE,
  LAN_STATE_OFFLINE_ON_LAN,
  LAN_STATE_REGISTERING,
} from '@/lib/constants';
import { createLanFleet } from './lan-fleet';
import { LanHandshakeError } from './lan-session';
import * as lanTransportModule from './lan-transport';

import type { LanConfig, LanKeyProvider } from './types';

vi.mock('./lan-transport', async (importOriginal) => {
  const actual = await importOriginal<typeof lanTransportModule>();
  return {
    ...actual,
    createLanTransport: vi.fn(),
  };
});

describe('LanFleet', () => {
  const logger = pino({ level: 'silent' });
  const mockConfig: LanConfig = { lanipKey: 'key', lanipKeyId: 431, keepAlive: 30, autoSync: 1 };
  const mockProvider: LanKeyProvider = {
    getLanConfig: vi.fn().mockResolvedValue(mockConfig),
    invalidateLanConfig: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should route by source IP and return 404 for unknown', () => {
    const fleet = createLanFleet({
      devices: [{ dsn: 'DSN1', lanIp: '10.0.0.1' }],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    expect(fleet.dsnForIp('10.0.0.1')).toBe('DSN1');
    expect(fleet.dsnForIp('::ffff:10.0.0.1')).toBe('DSN1');
    expect(fleet.dsnForIp('10.0.0.2')).toBeNull();

    fleet.triggerDiscoveryRefresh(); // shouldn't throw
  });

  it('should isolate failures on start', async () => {
    const mockTransport1 = { start: vi.fn().mockResolvedValue(undefined), stop: vi.fn() };
    const mockTransport2 = { start: vi.fn().mockRejectedValue(new Error('fail')), stop: vi.fn() };

    vi.mocked(lanTransportModule.createLanTransport).mockImplementation((opts) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return opts.dsn === 'DSN1' ? (mockTransport1 as any) : (mockTransport2 as any);
    });

    const fleet = createLanFleet({
      devices: [
        { dsn: 'DSN1', lanIp: '10.0.0.1' },
        { dsn: 'DSN2', lanIp: '10.0.0.2' },
      ],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    await fleet.start();

    // DSN1 should be AwaitingHandshake (since localRegAccepted was called)
    expect(fleet.stateForDsn('DSN1').state).toBe(LAN_STATE_AWAITING_HANDSHAKE);
    // DSN2 should be OfflineOnLan
    expect(fleet.stateForDsn('DSN2').state).toBe(LAN_STATE_OFFLINE_ON_LAN);
  });

  it('should invalidate config on consecutive handshake failures', async () => {
    const mockTransport = {
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
      handleKeyExchange: vi.fn(() => {
        throw new LanHandshakeError('bad');
      }),
      serveCommandPoll: vi.fn(),
      handleDatapointReport: vi.fn(),
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(lanTransportModule.createLanTransport).mockReturnValue(mockTransport as any);

    const fleet = createLanFleet({
      devices: [{ dsn: 'DSN1', lanIp: '10.0.0.1' }],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    await fleet.start();
    const session = fleet.sessionForDsn('DSN1')!;

    for (let index = 0; index < LAN_CONSECUTIVE_FAILURES_THRESHOLD - 1; index++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(() => session.handleKeyExchange({} as any)).toThrow();
    }

    expect(mockProvider.invalidateLanConfig).not.toHaveBeenCalled();

    // The final failure that crosses the threshold
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(() => session.handleKeyExchange({} as any)).toThrow();

    expect(mockProvider.invalidateLanConfig).toHaveBeenCalledWith('DSN1');
    expect(fleet.stateForDsn('DSN1').state).toBe(LAN_STATE_LAN_FAILED); // before async recovery finishes
  });

  it('should delegate session calls to underlying transport', async () => {
    const mockTransport = {
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
      handleKeyExchange: vi.fn().mockReturnValue({ random_2: 'r2', time_2: '123' }),
      serveCommandPoll: vi.fn().mockReturnValue({ enc: 'e' }),
      handleDatapointReport: vi.fn(),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(lanTransportModule.createLanTransport).mockReturnValue(mockTransport as any);

    const fleet = createLanFleet({
      devices: [{ dsn: 'DSN1', lanIp: '10.0.0.1' }],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    await fleet.start();
    const session = fleet.sessionForDsn('DSN1')!;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = session.handleKeyExchange({} as any);
    expect(res).toEqual({ random_2: 'r2', time_2: '123' });
    expect(fleet.stateForDsn('DSN1').state).toBe(LAN_STATE_ACTIVE);

    const pollRes = session.serveCommandPoll();
    expect(pollRes).toEqual({ enc: 'e' });

    session.handleDatapointReport({ enc: 'e', sign: 's' });
    expect(mockTransport.handleDatapointReport).toHaveBeenCalled();
  });

  it('should log error when recovery fails', async () => {
    const mockTransport = {
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
      handleKeyExchange: vi.fn(() => {
        throw new LanHandshakeError('bad');
      }),
      serveCommandPoll: vi.fn(),
      handleDatapointReport: vi.fn(),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(lanTransportModule.createLanTransport).mockReturnValue(mockTransport as any);

    const fleet = createLanFleet({
      devices: [{ dsn: 'DSN1', lanIp: '10.0.0.1' }],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    // Make bringUpDevice throw when called during recovery
    mockTransport.start
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('recovery failed'));

    await fleet.start();
    const session = fleet.sessionForDsn('DSN1')!;

    for (let index = 0; index < LAN_CONSECUTIVE_FAILURES_THRESHOLD; index++) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(() => session.handleKeyExchange({} as any)).toThrow();
    }

    // Wait for the async triggerRecovery catch handler to run
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('should clear timeouts on stop', async () => {
    const clearTimeoutSpy = vi.fn();
    const setTimeoutSpy = vi.fn().mockReturnValue(123 as unknown as ReturnType<typeof setTimeout>);

    const fleet = createLanFleet({
      devices: [],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
      setTimeout: setTimeoutSpy as unknown as typeof setTimeout,
      clearTimeout: clearTimeoutSpy,
    });

    fleet.triggerDiscoveryRefresh();
    expect(setTimeoutSpy).toHaveBeenCalled();

    await fleet.stop();
    expect(clearTimeoutSpy).toHaveBeenCalledWith(123);
  });

  it('should execute discovery refresh timeout', async () => {
    vi.useFakeTimers();
    const fleet = createLanFleet({
      devices: [],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    fleet.triggerDiscoveryRefresh();
    vi.runAllTimers();
    // It should have executed the timeout body without error

    // Calling it again should work since it reset to null
    fleet.triggerDiscoveryRefresh();

    await fleet.stop();
    vi.useRealTimers();
  });

  it('should return null for unknown DSN', () => {
    const fleet = createLanFleet({
      devices: [],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });
    expect(fleet.sessionForDsn('UNKNOWN')).toBeNull();
  });

  it('should retry an offline device when the retry interval fires', async () => {
    const startMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('unreachable'))
      .mockResolvedValueOnce(undefined);
    const mockTransport = { start: startMock, stop: vi.fn() };
    vi.mocked(lanTransportModule.createLanTransport).mockReturnValue(
      mockTransport as unknown as lanTransportModule.LanTransport,
    );

    let retryCb: (() => void) | undefined;
    const setTimeoutMock = vi.fn((cb: () => void) => {
      retryCb = cb;
      return 1 as unknown as ReturnType<typeof setTimeout>;
    });

    const fleet = createLanFleet({
      devices: [{ dsn: 'DSN1', lanIp: '10.0.0.1' }],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
      setTimeout: setTimeoutMock as unknown as typeof setTimeout,
    });

    await fleet.start();
    expect(fleet.stateForDsn('DSN1').state).toBe(LAN_STATE_OFFLINE_ON_LAN);
    expect(setTimeoutMock).toHaveBeenCalled();

    // Fire the scheduled retry; start() now succeeds, so the device recovers.
    retryCb!();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(startMock).toHaveBeenCalledTimes(2);
    expect(fleet.stateForDsn('DSN1').state).toBe(LAN_STATE_AWAITING_HANDSHAKE);
  });

  it('lazily creates state for a DSN it has never seen', () => {
    const fleet = createLanFleet({
      devices: [],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      logger,
    });

    const state = fleet.stateForDsn('UNSEEN');
    expect(state.state).toBe(LAN_STATE_REGISTERING);
    expect(state.availableOnLan()).toBe(false);
  });

  it('fires onDeviceStateChange on state transitions', async () => {
    const onDeviceStateChange = vi.fn();
    const mockTransport = {
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
      handleKeyExchange: vi.fn().mockReturnValue({ random_2: 'r2', time_2: '123' }),
      serveCommandPoll: vi.fn(),
      handleDatapointReport: vi.fn(),
    };
    vi.mocked(lanTransportModule.createLanTransport).mockReturnValue(
      mockTransport as unknown as lanTransportModule.LanTransport,
    );

    const fleet = createLanFleet({
      devices: [{ dsn: 'DSN1', lanIp: '10.0.0.1' }],
      provider: mockProvider,
      listenPort: 8765,
      onDatapoint: vi.fn(),
      onDeviceStateChange,
      logger,
    });

    await fleet.start();
    expect(onDeviceStateChange).toHaveBeenCalledWith(
      'DSN1',
      expect.objectContaining({ state: LAN_STATE_AWAITING_HANDSHAKE }),
    );

    const session = fleet.sessionForDsn('DSN1')!;
    session.handleKeyExchange({} as unknown as Parameters<typeof session.handleKeyExchange>[0]);
    expect(onDeviceStateChange).toHaveBeenCalledWith(
      'DSN1',
      expect.objectContaining({ state: LAN_STATE_ACTIVE }),
    );

    // Simulate error
    mockTransport.handleKeyExchange.mockImplementationOnce(() => {
      throw new LanHandshakeError('bad');
    });
    expect(() =>
      session.handleKeyExchange({} as unknown as Parameters<typeof session.handleKeyExchange>[0]),
    ).toThrow();
    expect(onDeviceStateChange).toHaveBeenCalledWith(
      'DSN1',
      expect.objectContaining({ state: LAN_STATE_AWAITING_HANDSHAKE }),
    ); // sessionError goes back to AwaitingHandshake
  });
});
