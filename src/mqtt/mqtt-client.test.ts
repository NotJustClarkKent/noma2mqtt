import pino from 'pino';
import { describe, it, expect, vi } from 'vitest';
import { createMqttClient } from '@/mqtt/mqtt-client';

import type { connect as mqttConnect } from 'mqtt';

describe('createMqttClient', () => {
  const logger = pino({ level: 'silent' });

  it('should connect and publish online if will is provided', () => {
    const fakeClient = {
      on: vi.fn(),
      publish: vi.fn(),
      subscribe: vi.fn(),
      end: vi.fn(),
    };
    const connect = vi.fn().mockReturnValue(fakeClient);

    createMqttClient({
      brokerUrl: 'mqtt://localhost',
      clientId: 'test-client',
      logger,
      connect: connect as unknown as typeof mqttConnect,
      will: {
        topic: 'base/bridge/availability',
        payload: 'offline',
      },
    });

    expect(connect).toHaveBeenCalledWith(
      'mqtt://localhost',
      expect.objectContaining({
        clientId: 'test-client',
        will: expect.objectContaining({
          topic: 'base/bridge/availability',
          payload: expect.any(Buffer),
          qos: 1,
          retain: true,
        }),
      }),
    );

    const connectHandler = fakeClient.on.mock.calls.find((call) => call[0] === 'connect')![1];
    connectHandler();

    expect(fakeClient.publish).toHaveBeenCalledWith(
      'base/bridge/availability',
      'online',
      expect.objectContaining({ retain: true }),
    );
  });

  it('should delegate publish and subscribe', () => {
    const fakeClient = {
      on: vi.fn(),
      publish: vi.fn(),
      subscribe: vi.fn(),
      end: vi.fn(),
    };
    const connect = vi.fn().mockReturnValue(fakeClient);

    const client = createMqttClient({
      brokerUrl: 'mqtt://localhost',
      clientId: 'test-client',
      logger,
      connect: connect as unknown as typeof mqttConnect,
    });

    client.publish('test/topic', 'payload', { retain: true, qos: 1 });
    expect(fakeClient.publish).toHaveBeenCalledWith('test/topic', 'payload', {
      retain: true,
      qos: 1,
    });

    client.subscribe('test/+/set');
    expect(fakeClient.subscribe).toHaveBeenCalledWith('test/+/set');
  });

  it('should delegate onMessage and end', async () => {
    const fakeClient = {
      on: vi.fn(),
      end: vi.fn().mockImplementation((force, opts, cb) => cb()),
    };
    const connect = vi.fn().mockReturnValue(fakeClient);

    const client = createMqttClient({
      brokerUrl: 'mqtt://localhost',
      clientId: 'test-client',
      logger,
      connect: connect as unknown as typeof mqttConnect,
    });

    const handler = vi.fn();
    client.onMessage(handler);

    const messageHandler = fakeClient.on.mock.calls.find((call) => call[0] === 'message')![1];
    messageHandler('test/topic', Buffer.from('payload'));

    expect(handler).toHaveBeenCalledWith('test/topic', 'payload');

    await client.end();
    expect(fakeClient.end).toHaveBeenCalled();
  });

  it('should delegate onConnect', () => {
    const fakeClient = {
      on: vi.fn(),
      end: vi.fn(),
    };
    const connect = vi.fn().mockReturnValue(fakeClient);

    const client = createMqttClient({
      brokerUrl: 'mqtt://localhost',
      clientId: 'test-client',
      logger,
      connect: connect as unknown as typeof mqttConnect,
    });

    const handler = vi.fn();
    client.onConnect(handler);

    expect(fakeClient.on).toHaveBeenCalledWith('connect', handler);
  });

  it('should log reconnect, close, and error events', () => {
    const fakeClient = {
      on: vi.fn(),
      end: vi.fn(),
    };
    const connect = vi.fn().mockReturnValue(fakeClient);

    const infoSpy = vi.spyOn(logger, 'info');
    const errorSpy = vi.spyOn(logger, 'error');

    createMqttClient({
      brokerUrl: 'mqtt://localhost',
      clientId: 'test-client',
      logger,
      connect: connect as unknown as typeof mqttConnect,
    });

    const reconnectHandler = fakeClient.on.mock.calls.find((call) => call[0] === 'reconnect')![1];
    reconnectHandler();
    expect(infoSpy).toHaveBeenCalledWith('MQTT reconnecting');

    const closeHandler = fakeClient.on.mock.calls.find((call) => call[0] === 'close')![1];
    closeHandler();
    expect(infoSpy).toHaveBeenCalledWith('MQTT connection closed');

    const errorHandler = fakeClient.on.mock.calls.find((call) => call[0] === 'error')![1];
    const dummyErr = new Error('test error');
    errorHandler(dummyErr);
    expect(errorSpy).toHaveBeenCalledWith({ err: dummyErr }, 'MQTT connection error');
  });
});
