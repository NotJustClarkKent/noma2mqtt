import pino from 'pino';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fetchDeviceProperties } from '@/cloud/property-snapshot';
import { createTelemetryPoller } from './telemetry-poller';

import type { CloudClient } from './cloud-client';
import type { Coordinator } from '@/coordinator/coordinator';

vi.mock('@/cloud/property-snapshot', () => ({
  fetchDeviceProperties: vi.fn(),
}));

const noopLogger = pino({ level: 'silent' });

describe('TelemetryPoller', () => {
  const mockCloudClient = {} as unknown as CloudClient;
  const mockCoordinator = {
    applyCloudTelemetry: vi.fn(),
  } as unknown as Pick<Coordinator, 'applyCloudTelemetry'>;

  const defaultOptions = {
    cloudClient: mockCloudClient,
    coordinator: mockCoordinator,
    dsns: ['dsn-1', 'dsn-2'],
    intervalMs: 60000,
    logger: noopLogger,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should not poll synchronously on start', () => {
    const mockSetInterval = vi
      .fn()
      .mockReturnValue(123 as unknown as ReturnType<typeof setInterval>);
    const poller = createTelemetryPoller({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    poller.start();

    expect(mockSetInterval).toHaveBeenCalledTimes(1);
    expect(fetchDeviceProperties).not.toHaveBeenCalled();
  });

  it('should fetch once per DSN and forward to applyCloudTelemetry on tick', async () => {
    let intervalCb!: () => Promise<void>;
    const mockSetInterval = vi.fn().mockImplementation((cb) => {
      intervalCb = cb;
      return 123 as unknown as ReturnType<typeof setInterval>;
    });

    const poller = createTelemetryPoller({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    vi.mocked(fetchDeviceProperties).mockResolvedValue([{ name: 'pm2_5', value: 12 }]);

    poller.start();

    // Trigger tick
    await intervalCb();

    expect(fetchDeviceProperties).toHaveBeenCalledTimes(2);
    expect(fetchDeviceProperties).toHaveBeenNthCalledWith(1, mockCloudClient, 'dsn-1');
    expect(fetchDeviceProperties).toHaveBeenNthCalledWith(2, mockCloudClient, 'dsn-2');

    expect(mockCoordinator.applyCloudTelemetry).toHaveBeenCalledTimes(2);
    expect(mockCoordinator.applyCloudTelemetry).toHaveBeenNthCalledWith(1, 'dsn-1', [
      { name: 'pm2_5', value: 12 },
    ]);
    expect(mockCoordinator.applyCloudTelemetry).toHaveBeenNthCalledWith(2, 'dsn-2', [
      { name: 'pm2_5', value: 12 },
    ]);
  });

  it('should isolate failures per DSN and continue polling others', async () => {
    let intervalCb!: () => Promise<void>;
    const mockSetInterval = vi.fn().mockImplementation((cb) => {
      intervalCb = cb;
      return 123 as unknown as ReturnType<typeof setInterval>;
    });

    const poller = createTelemetryPoller({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    // Mock first DSN to fail, second to succeed
    vi.mocked(fetchDeviceProperties)
      .mockRejectedValueOnce(new Error('Fetch failure'))
      .mockResolvedValueOnce([{ name: 'pm2_5', value: 15 }]);

    poller.start();

    // Trigger tick
    await intervalCb();

    expect(fetchDeviceProperties).toHaveBeenCalledTimes(2);
    expect(mockCoordinator.applyCloudTelemetry).toHaveBeenCalledTimes(1);
    expect(mockCoordinator.applyCloudTelemetry).toHaveBeenCalledWith('dsn-2', [
      { name: 'pm2_5', value: 15 },
    ]);
  });

  it('should be idempotent on start()', () => {
    const mockSetInterval = vi
      .fn()
      .mockReturnValue(123 as unknown as ReturnType<typeof setInterval>);
    const poller = createTelemetryPoller({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    poller.start();
    poller.start();

    expect(mockSetInterval).toHaveBeenCalledTimes(1);
  });

  it('should clear interval and be idempotent on stop', () => {
    const mockClearInterval = vi.fn();
    const mockSetInterval = vi
      .fn()
      .mockReturnValue(123 as unknown as ReturnType<typeof setInterval>);

    const poller = createTelemetryPoller({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
      clearInterval: mockClearInterval as unknown as typeof clearInterval,
    });

    poller.start();
    poller.stop();

    expect(mockClearInterval).toHaveBeenCalledWith(123);

    // Second stop should be a no-op
    poller.stop();
    expect(mockClearInterval).toHaveBeenCalledTimes(1);
  });
});
