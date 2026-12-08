import pino from 'pino';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { LAN_KEEP_ALIVE_DIVISOR } from '@/lib/constants';
import { registerController, sendKeepAlive } from './lan-registration';
import { createLanTransport } from './lan-transport';

import type { KeyExchangeRequest } from './lan-session';
import type { LanKeyProvider, LanConfig } from './types';
import type { Logger } from 'pino';

vi.mock('./lan-registration', () => ({
  registerController: vi.fn().mockResolvedValue(undefined),
  sendKeepAlive: vi.fn().mockResolvedValue(undefined),
}));

const noopLogger = pino({ level: 'silent' });

describe('LanTransport', () => {
  const mockConfig: LanConfig = {
    lanipKey: 'test',
    lanipKeyId: 1,
    keepAlive: 30,
    autoSync: 1,
  };

  const mockProvider: LanKeyProvider = {
    getLanConfig: vi.fn().mockResolvedValue(mockConfig),
  };

  const defaultOptions = {
    dsn: 'test-dsn',
    deviceIp: '10.0.0.1',
    listenPort: 8080,
    provider: mockProvider,
    onDatapoint: vi.fn(),
    logger: noopLogger,
    detectLanIp: vi.fn().mockResolvedValue('10.0.0.2'),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should start, register, and set interval', async () => {
    const mockSetInterval = vi.fn().mockReturnValue(123);
    const transport = createLanTransport({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    await transport.start();

    expect(defaultOptions.detectLanIp).toHaveBeenCalledWith('10.0.0.1');
    expect(registerController).toHaveBeenCalledTimes(1);
    expect(mockSetInterval).toHaveBeenCalledTimes(1);
    expect(mockSetInterval.mock.calls[0]![1]).toBe((30 * 1000) / LAN_KEEP_ALIVE_DIVISOR);
  });

  it('should send keep-alive with notify: 0 when idle on interval', async () => {
    let intervalCb!: () => void;
    const mockSetInterval = vi.fn().mockImplementation((cb) => {
      intervalCb = cb;
      return 123;
    });

    const transport = createLanTransport({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    await transport.start();
    expect(registerController).toHaveBeenCalledTimes(1);

    // Trigger interval
    await intervalCb();
    expect(sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(sendKeepAlive).toHaveBeenCalledWith({
      deviceIp: '10.0.0.1',
      advertiseIp: '10.0.0.2',
      listenPort: 8080,
      notify: 0,
    });
  });

  it('should nudge with notify: 1 immediately when command is enqueued', async () => {
    const transport = createLanTransport(defaultOptions);

    await transport.start();
    vi.clearAllMocks();

    transport.enqueueCommand({ name: 'power', value: 1, baseType: 'integer' }, 'cmd123');

    expect(sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(sendKeepAlive).toHaveBeenCalledWith({
      deviceIp: '10.0.0.1',
      advertiseIp: '10.0.0.2',
      listenPort: 8080,
      notify: 1,
    });
  });

  it('should send keep-alive with notify: 1 on interval when command is pending', async () => {
    let intervalCb!: () => void;
    const mockSetInterval = vi.fn().mockImplementation((cb) => {
      intervalCb = cb;
      return 123;
    });

    const transport = createLanTransport({
      ...defaultOptions,
      setInterval: mockSetInterval as unknown as typeof setInterval,
    });

    await transport.start();
    vi.clearAllMocks();

    transport.enqueueCommand({ name: 'power', value: 1, baseType: 'integer' }, 'cmd123');
    expect(sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(sendKeepAlive).toHaveBeenCalledWith(expect.objectContaining({ notify: 1 }));
    vi.clearAllMocks();

    // Trigger interval
    await intervalCb();
    expect(sendKeepAlive).toHaveBeenCalledTimes(1);
    expect(sendKeepAlive).toHaveBeenCalledWith({
      deviceIp: '10.0.0.1',
      advertiseIp: '10.0.0.2',
      listenPort: 8080,
      notify: 1,
    });
  });

  it('should clear interval and teardown session on stop', async () => {
    const mockClearInterval = vi.fn();
    const transport = createLanTransport({
      ...defaultOptions,
      setInterval: vi.fn().mockReturnValue(123) as unknown as typeof setInterval,
      clearInterval: mockClearInterval as unknown as typeof clearInterval,
    });

    await transport.start();
    transport.stop();

    expect(mockClearInterval).toHaveBeenCalledWith(123);
    // serveCommandPoll should return null now
    expect(transport.serveCommandPoll()).toBeNull();
  });

  it('should throw if handling before start', () => {
    const transport = createLanTransport(defaultOptions);
    expect(() => transport.handleKeyExchange({} as unknown as KeyExchangeRequest)).toThrow(
      'Transport not started',
    );
    expect(transport.serveCommandPoll()).toBeNull();
    // Should not throw, just return
    transport.handleDatapointReport({ enc: 'enc', sign: 'sign' });
  });

  it('should delegate to session when started', async () => {
    const transport = createLanTransport({ ...defaultOptions });
    await transport.start();

    expect(() =>
      transport.handleKeyExchange({ key_id: 2 } as unknown as KeyExchangeRequest),
    ).toThrow('Mismatched key_id');
  });

  it('should cover remaining branches', async () => {
    const transport = createLanTransport({
      ...defaultOptions,
      detectLanIp: undefined,
    });

    transport.stop(); // cover unstarted stop()
    await transport.start();

    transport.serveCommandPoll(); // cover session exists branch
    transport.handleDatapointReport({ enc: 'enc', sign: 'sign' });
  });

  it('should handle keep-alive failure', async () => {
    const mockLogger = {
      info: vi.fn(),
      debug: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as unknown as Logger;
    let intervalCb: (() => void | Promise<void>) | undefined;

    vi.mocked(sendKeepAlive).mockRejectedValueOnce(new Error('keepalive fail'));

    const transport = createLanTransport({
      ...defaultOptions,
      logger: mockLogger,
      setInterval: ((cb: (...args: unknown[]) => void) => {
        intervalCb = cb;
        return 123 as unknown as ReturnType<typeof setInterval>;
      }) as unknown as typeof setInterval,
      clearInterval: vi.fn(),
    });

    try {
      await transport.start();

      if (intervalCb) {
        await intervalCb();
      }
      await vi.waitFor(() => expect(mockLogger.warn).toHaveBeenCalled());

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ dsn: 'test-dsn', err: 'keepalive fail' }),
        'Failed to send keep-alive',
      );
    } finally {
      transport.stop();
    }
  });

  it('should throw if enqueuing commands before start', () => {
    const transport = createLanTransport(defaultOptions);
    expect(() =>
      transport.enqueueCommand({ name: 'power', value: 1, baseType: 'integer' }),
    ).toThrow('Transport not started');
  });

  it('should delegate enqueued commands and handle ACKs when started', async () => {
    const onCommandAck = vi.fn();
    const transport = createLanTransport({
      ...defaultOptions,
      onCommandAck,
    });

    await transport.start();

    // enqueueCommand
    transport.enqueueCommand({ name: 'power', value: 1, baseType: 'integer' }, 'cmd123');

    // handleCommandAck
    transport.handleCommandAck({ id: 'cmd123', ackStatus: 0, ackMessage: 0 });
    expect(onCommandAck).toHaveBeenCalledWith('test-dsn', {
      id: 'cmd123',
      ackStatus: 0,
      ackMessage: 0,
    });

    // handleCommandAck with no callback (should not throw)
    const transportNoAck = createLanTransport(defaultOptions);
    await transportNoAck.start();
    transportNoAck.handleCommandAck({ id: 'cmd123', ackStatus: 0, ackMessage: 0 });
  });
});
