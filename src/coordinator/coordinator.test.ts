import pino from 'pino';
import { createCoordinator } from '@/coordinator/coordinator';
import { MQTT_PAYLOAD_OFFLINE, MQTT_PAYLOAD_ONLINE } from '@/lib/constants';

import type { MqttClient } from '@/mqtt/mqtt-client';
import type { DeviceProfile } from '@/profile/types';

describe('Coordinator', () => {
  const logger = pino({ level: 'silent' });
  const baseTopic = 'noma2mqtt';
  const discoveryPrefix = 'homeassistant';
  const telemetryEnabled = true;
  const telemetryIntervalMs = 60000;

  let mockMqttClient: {
    publish: ReturnType<typeof vi.fn>;
    subscribe: ReturnType<typeof vi.fn>;
    onMessage: ReturnType<typeof vi.fn>;
    onConnect: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockMqttClient = {
      publish: vi.fn(),
      subscribe: vi.fn(),
      onMessage: vi.fn(),
      onConnect: vi.fn(),
      end: vi.fn().mockResolvedValue(undefined),
    };
  });

  const dummyProfile: DeviceProfile = {
    product: 'dummy-product',
    identities: [{ oemModel: 'oem', model: 'model' }],
    manufacturer: 'NOMA',
    entities: [
      {
        id: 'power',
        component: 'switch',
        name: 'Power',
        properties: ['power_prop'],
        stateKey: 'power',
        toState: (values) => (values.power_prop === 1 ? 'ON' : 'OFF'),
        fromCommand: (payload) => [
          { name: 'power_prop', value: payload === 'ON' ? 1 : 0, baseType: 'integer' },
        ],
      },
      {
        id: 'pm2_5',
        component: 'sensor',
        name: 'PM2.5',
        properties: ['pm2_5_prop'],
        stateKey: 'pm2_5',
        source: 'cloud',
        toState: (values) => values.pm2_5_prop as number | undefined,
      },
      {
        id: 'mock_no_state',
        component: 'switch',
        name: 'Mock No State',
        properties: ['mock_prop'],
        stateKey: 'mock',
        toState: () => undefined,
        fromCommand: () => [{ name: 'mock_prop', value: 1, baseType: 'integer' }],
      },
      {
        id: 'mock_number',
        component: 'number',
        name: 'Mock Number',
        properties: ['mock_number_prop'],
        stateKey: 'mock_number',
        toState: (values) => values.mock_number_prop as number | undefined,
        fromCommand: (payload) => [
          { name: 'mock_number_prop', value: parseInt(payload, 10), baseType: 'integer' },
        ],
        discovery: {
          min: 10,
          max: 200,
        },
      },
      {
        id: 'telemetry_last_synced',
        component: 'sensor',
        name: 'Telemetry Last Synced',
        properties: ['__telemetry_synced_at'],
        stateKey: 'telemetry_last_synced',
        source: 'cloud',
        toState: (values) => values.__telemetry_synced_at as string | undefined,
      },
    ],
  };

  const devices = [
    { dsn: 'dsn1', model: 'model', oemModel: 'oem', name: 'Device 1' },
    { dsn: 'dsn2', model: 'nomodel', oemModel: 'nooem', name: 'Device 2' },
  ];

  const findProfile = (oemModel: string, model: string) => {
    if (oemModel === 'oem' && model === 'model') {
      return dummyProfile;
    }
    return undefined;
  };

  it('should publish discovery and subscribe on start, skipping unknown profiles', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.start();

    // Discovery configs
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      expect.stringContaining('config'),
      expect.any(String),
      expect.objectContaining({ retain: true }),
    );

    // Availability initial offline
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1/availability`,
      MQTT_PAYLOAD_OFFLINE,
      expect.objectContaining({ retain: true }),
    );

    // Telemetry availability published when enabled
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1/telemetry_availability`,
      MQTT_PAYLOAD_ONLINE,
      expect.objectContaining({ retain: true }),
    );

    // Subscribe commands
    expect(mockMqttClient.subscribe).toHaveBeenCalledWith(`${baseTopic}/+/+/set`);
  });

  it('should publish telemetry availability as offline when telemetry is disabled', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled: false,
      telemetryIntervalMs,
    });

    coordinator.start();

    // Telemetry availability should be published as offline when disabled
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1/telemetry_availability`,
      MQTT_PAYLOAD_OFFLINE,
      expect.objectContaining({ retain: true }),
    );
  });

  it('should handle datapoints and merge retained state', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.handleDatapoint('dsn1', { property: { name: 'power_prop', value: 1 } });

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      JSON.stringify({ power: 'ON' }),
      expect.objectContaining({ retain: true }),
    );

    mockMqttClient.publish.mockClear();

    // second property (unknown, skipped)
    coordinator.handleDatapoint('dsn1', { property: { name: 'unknown', value: 1 } });
    expect(mockMqttClient.publish).not.toHaveBeenCalled();

    // device with no profile
    coordinator.handleDatapoint('dsn2', { property: { name: 'power_prop', value: 1 } });
    expect(mockMqttClient.publish).not.toHaveBeenCalled();
  });

  it('should publish a complete state doc from a seed snapshot, skipping unknown props, but including telemetry_last_synced', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.seedState('dsn1', [
      { name: 'power_prop', value: 1 },
      { name: 'pm2_5_prop', value: 42 },
      { name: 'not_a_prop', value: 7 },
    ]);

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      expect.stringMatching(
        /"power":"ON","pm2_5":42,"telemetry_last_synced":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z"/,
      ),
      expect.objectContaining({ retain: true }),
    );
  });

  it('should merge later datapoints on top of a seed without clobbering seeded keys', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.seedState('dsn1', [
      { name: 'power_prop', value: 0 },
      { name: 'pm2_5_prop', value: 10 },
    ]);
    mockMqttClient.publish.mockClear();

    coordinator.handleDatapoint('dsn1', { property: { name: 'power_prop', value: 1 } });

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      expect.stringMatching(
        /"power":"ON","pm2_5":10,"telemetry_last_synced":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z"/,
      ),
      expect.objectContaining({ retain: true }),
    );
  });

  it('should ignore a seed for an unknown device or an empty snapshot', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.seedState('dsn2', [{ name: 'power_prop', value: 1 }]);
    coordinator.seedState('dsn1', []);
    expect(mockMqttClient.publish).not.toHaveBeenCalled();
  });

  describe('applyCloudTelemetry', () => {
    it('should only apply source: cloud properties and telemetry_last_synced, and never control properties', () => {
      const coordinator = createCoordinator({
        mqttClient: mockMqttClient as unknown as MqttClient,
        devices,
        findProfile,
        baseTopic,
        discoveryPrefix,
        logger,
        telemetryEnabled,
        telemetryIntervalMs,
      });

      // Seed power state as ON, pm2_5 as 10
      coordinator.seedState('dsn1', [
        { name: 'power_prop', value: 1 },
        { name: 'pm2_5_prop', value: 10 },
      ]);
      mockMqttClient.publish.mockClear();

      // Inbound cloud telemetry contains a stale/lending power_prop=0 and pm2_5_prop=15
      coordinator.applyCloudTelemetry('dsn1', [
        { name: 'power_prop', value: 0 },
        { name: 'pm2_5_prop', value: 15 },
      ]);

      // Only pm2_5 and telemetry_last_synced should have changed/published.
      // power must remain 'ON' (clobber guard).
      expect(mockMqttClient.publish).toHaveBeenCalledWith(
        `${baseTopic}/dsn1`,
        expect.stringMatching(
          /"power":"ON","pm2_5":15,"telemetry_last_synced":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z"/,
        ),
        expect.objectContaining({ retain: true }),
      );
    });

    it('should publish telemetry_last_synced as a valid ISO string', () => {
      const coordinator = createCoordinator({
        mqttClient: mockMqttClient as unknown as MqttClient,
        devices,
        findProfile,
        baseTopic,
        discoveryPrefix,
        logger,
        telemetryEnabled,
        telemetryIntervalMs,
      });

      coordinator.applyCloudTelemetry('dsn1', [{ name: 'pm2_5_prop', value: 20 }]);

      expect(mockMqttClient.publish).toHaveBeenCalledWith(
        `${baseTopic}/dsn1`,
        expect.stringMatching(
          /"pm2_5":20,"telemetry_last_synced":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z"/,
        ),
        expect.objectContaining({ retain: true }),
      );
    });

    it('should not republish if telemetry and timestamp remain identical', () => {
      const coordinator = createCoordinator({
        mqttClient: mockMqttClient as unknown as MqttClient,
        devices,
        findProfile,
        baseTopic,
        discoveryPrefix,
        logger,
        telemetryEnabled,
        telemetryIntervalMs,
      });

      // Freeze system time to ensure ISO string doesn't advance
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-07-06T00:00:00.000Z'));

      coordinator.applyCloudTelemetry('dsn1', [{ name: 'pm2_5_prop', value: 20 }]);
      expect(mockMqttClient.publish).toHaveBeenCalledTimes(1);
      mockMqttClient.publish.mockClear();

      coordinator.applyCloudTelemetry('dsn1', [{ name: 'pm2_5_prop', value: 20 }]);
      expect(mockMqttClient.publish).not.toHaveBeenCalled();

      vi.useRealTimers();
    });

    it('should do nothing for an unmanaged DSN', () => {
      const coordinator = createCoordinator({
        mqttClient: mockMqttClient as unknown as MqttClient,
        devices,
        findProfile,
        baseTopic,
        discoveryPrefix,
        logger,
        telemetryEnabled,
        telemetryIntervalMs,
      });

      coordinator.applyCloudTelemetry('unknown_dsn', [{ name: 'pm2_5_prop', value: 20 }]);
      expect(mockMqttClient.publish).not.toHaveBeenCalled();
    });
  });

  it('should publish availability only on change', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.start(); // initial is offline
    mockMqttClient.publish.mockClear();

    coordinator.handleStateChange('dsn1', true);
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1/availability`,
      MQTT_PAYLOAD_ONLINE,
      expect.objectContaining({ retain: true }),
    );
    mockMqttClient.publish.mockClear();

    coordinator.handleStateChange('dsn1', true);
    expect(mockMqttClient.publish).not.toHaveBeenCalled();

    coordinator.handleStateChange('dsn1', false);
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1/availability`,
      MQTT_PAYLOAD_OFFLINE,
      expect.objectContaining({ retain: true }),
    );
  });

  it('should dispatch commands from onMessage', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation(
      (handler: (topic: string, payload: string) => void) => {
        messageHandler = handler;
      },
    );

    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    const handler = vi.fn();
    coordinator.onCommand(handler);

    messageHandler(`${baseTopic}/dsn1/power/set`, 'ON');
    expect(handler).toHaveBeenCalledWith('dsn1', 'power', 'ON');

    messageHandler(`wrong/dsn1/power/set`, 'ON');
    expect(handler).toHaveBeenCalledTimes(1);

    messageHandler(`${baseTopic}/dsn1/power/wrong`, 'ON');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('should optimistically publish the commanded state and still write the datapoint', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation((handler) => {
      messageHandler = handler;
    });
    const writeDatapoint = vi.fn();

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    messageHandler(`${baseTopic}/dsn1/power/set`, 'ON');

    // The device does not echo commanded writes, so state must be published immediately.
    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      JSON.stringify({ power: 'ON' }),
      expect.objectContaining({ retain: true }),
    );
    expect(writeDatapoint).toHaveBeenCalledWith(
      'dsn1',
      { name: 'power_prop', value: 1, baseType: 'integer' },
      expect.any(String),
    );

    mockMqttClient.publish.mockClear();
    writeDatapoint.mockClear();

    messageHandler(`${baseTopic}/dsn1/mock_number/set`, '120');

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      JSON.stringify({ power: 'ON', mock_number: 120 }),
      expect.objectContaining({ retain: true }),
    );
    expect(writeDatapoint).toHaveBeenCalledWith(
      'dsn1',
      { name: 'mock_number_prop', value: 120, baseType: 'integer' },
      expect.any(String),
    );
  });

  it('should not publish or write for a read-only entity command', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation((handler) => {
      messageHandler = handler;
    });
    const writeDatapoint = vi.fn();

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    messageHandler(`${baseTopic}/dsn1/pm2_5/set`, '5');

    expect(writeDatapoint).not.toHaveBeenCalled();
    expect(mockMqttClient.publish).not.toHaveBeenCalled();
  });

  it('should drop non-numeric payload and not publish or write', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation((handler) => {
      messageHandler = handler;
    });
    const writeDatapoint = vi.fn();

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    messageHandler(`${baseTopic}/dsn1/mock_number/set`, 'garbage');

    expect(writeDatapoint).not.toHaveBeenCalled();
    expect(mockMqttClient.publish).not.toHaveBeenCalled();
  });

  it('should clamp out-of-range numeric payloads, publish the clamped value and write it', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation((handler) => {
      messageHandler = handler;
    });
    const writeDatapoint = vi.fn();

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    // test max clamp (limit is 200, input 250)
    messageHandler(`${baseTopic}/dsn1/mock_number/set`, '250');

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      JSON.stringify({ mock_number: 200 }),
      expect.objectContaining({ retain: true }),
    );
    expect(writeDatapoint).toHaveBeenCalledWith(
      'dsn1',
      { name: 'mock_number_prop', value: 200, baseType: 'integer' },
      expect.any(String),
    );

    mockMqttClient.publish.mockClear();
    writeDatapoint.mockClear();

    // test min clamp (limit is 10, input 5)
    messageHandler(`${baseTopic}/dsn1/mock_number/set`, '5');

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      JSON.stringify({ mock_number: 10 }),
      expect.objectContaining({ retain: true }),
    );
    expect(writeDatapoint).toHaveBeenCalledWith(
      'dsn1',
      { name: 'mock_number_prop', value: 10, baseType: 'integer' },
      expect.any(String),
    );
  });

  it('should publish offline for all and end on stop', async () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    await coordinator.stop();

    expect(mockMqttClient.publish).toHaveBeenCalledWith(
      `${baseTopic}/dsn1/availability`,
      MQTT_PAYLOAD_OFFLINE,
      expect.objectContaining({ retain: true }),
    );
    expect(mockMqttClient.end).toHaveBeenCalled();
  });

  it('should call writeDatapoint on command', async () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation(
      (handler: (topic: string, payload: string) => void) => {
        messageHandler = handler;
      },
    );

    const mockWriteDatapoint = vi.fn();

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint: mockWriteDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    messageHandler(`${baseTopic}/dsn1/power/set`, 'ON');

    await Promise.resolve();
    await Promise.resolve();

    expect(mockWriteDatapoint).toHaveBeenCalledWith(
      'dsn1',
      { name: 'power_prop', value: 1, baseType: 'integer' },
      expect.any(String),
    );
  });

  it('should drop command and log warning for read-only or unknown entities', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation(
      (handler: (topic: string, payload: string) => void) => {
        messageHandler = handler;
      },
    );

    const mockWriteDatapoint = vi.fn();
    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint: mockWriteDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    // PM2.5 is read-only (no fromCommand)
    messageHandler(`${baseTopic}/dsn1/pm2_5/set`, '15');
    expect(mockWriteDatapoint).not.toHaveBeenCalled();

    // Unknown entity
    messageHandler(`${baseTopic}/dsn1/unknown_entity/set`, '15');
    expect(mockWriteDatapoint).not.toHaveBeenCalled();
  });

  it('should log ACK and NOT publish state', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint: vi.fn(),
      telemetryEnabled,
      telemetryIntervalMs,
    });

    const infoSpy = vi.spyOn(logger, 'info');

    coordinator.handleCommandAck('dsn1', { id: 'some_id', ackStatus: 0, ackMessage: 0 });

    expect(infoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ dsn: 'dsn1' }),
      'Received command ACK',
    );
    expect(mockMqttClient.publish).not.toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      expect.any(String),
      expect.any(Object),
    );

    infoSpy.mockRestore();
  });

  it('should log an error when writeDatapoint rejects', async () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation(
      (handler: (topic: string, payload: string) => void) => {
        messageHandler = handler;
      },
    );

    const errorSpy = vi.spyOn(logger, 'error');
    const mockWriteDatapoint = vi.fn().mockRejectedValue(new Error('Write failed'));

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint: mockWriteDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    messageHandler(`${baseTopic}/dsn1/power/set`, 'ON');

    await Promise.resolve();
    await Promise.resolve();

    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({ err: 'Write failed' }),
      'Failed to write datapoint',
    );
    errorSpy.mockRestore();
  });

  it('should ignore command topics that do not split into exactly 2 parts after base topic', () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation(
      (handler: (topic: string, payload: string) => void) => {
        messageHandler = handler;
      },
    );

    const mockWriteDatapoint = vi.fn();
    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      writeDatapoint: mockWriteDatapoint,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    // Too many parts
    messageHandler(`${baseTopic}/dsn1/power/extra/set`, 'ON');
    expect(mockWriteDatapoint).not.toHaveBeenCalled();

    // Too few parts
    messageHandler(`${baseTopic}/dsn1/set`, 'ON');
    expect(mockWriteDatapoint).not.toHaveBeenCalled();
  });

  it('should ignore datapoint reports with no properties parsed', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.handleDatapoint('dsn1', {}); // Empty report
    expect(mockMqttClient.publish).not.toHaveBeenCalledWith(
      `${baseTopic}/dsn1`,
      expect.any(String),
      expect.any(Object),
    );
  });

  it('should ignore state changes for DSNs not managed by the coordinator', () => {
    const coordinator = createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    coordinator.handleStateChange('unknown_dsn', true);
    expect(mockMqttClient.publish).not.toHaveBeenCalledWith(
      expect.stringContaining('availability'),
      expect.any(String),
      expect.any(Object),
    );
  });

  it('should handle non-Error exceptions in mapCommandToWrite', async () => {
    let messageHandler: (topic: string, payload: string) => void = () => {};
    mockMqttClient.onMessage.mockImplementation(
      (handler: (topic: string, payload: string) => void) => {
        messageHandler = handler;
      },
    );

    const warnSpy = vi.spyOn(logger, 'warn');

    // Make findProfile return a mock profile that throws a string on fromCommand
    const throwingProfile: DeviceProfile = {
      product: 'throwing-product',
      identities: [{ oemModel: 'oem', model: 'model' }],
      manufacturer: 'NOMA',
      entities: [
        {
          id: 'throw_test',
          component: 'switch',
          name: 'Throw Test',
          properties: ['throw_prop'],
          stateKey: 'throw_test',
          toState: () => 'ON',
          fromCommand: () => {
            throw 'string-error';
          },
        },
      ],
    };

    const findProfileThrows = (oemModel: string, model: string) => {
      if (oemModel === 'oem' && model === 'model') return throwingProfile;
      return undefined;
    };

    createCoordinator({
      mqttClient: mockMqttClient as unknown as MqttClient,
      devices,
      findProfile: findProfileThrows,
      baseTopic,
      discoveryPrefix,
      logger,
      telemetryEnabled,
      telemetryIntervalMs,
    });

    messageHandler(`${baseTopic}/dsn1/throw_test/set`, 'ON');

    await Promise.resolve();
    await Promise.resolve();

    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ err: 'string-error' }),
      'Dropped command write: mapping failed or entity read-only',
    );

    warnSpy.mockRestore();
  });
});
