import { randomBytes } from 'node:crypto';
import { parseDatapointReport } from '@/coordinator/datapoint-report';
import {
  MQTT_PAYLOAD_OFFLINE,
  MQTT_PAYLOAD_ONLINE,
  MQTT_COMMAND_SUFFIX,
  MQTT_QOS_DEFAULT,
  LAN_RANDOM_ALPHABET,
  LAN_COMMAND_ID_LENGTH,
  CLOUD_TELEMETRY_SYNCED_AT_PROP,
  MQTT_TELEMETRY_AVAILABILITY_SUBTOPIC,
} from '@/lib/constants';
import { mapDatapointToState, mapCommandToWrite } from '@/profile/apply';
import { buildDiscoveryConfigs } from '@/profile/discovery';

import type { MqttClient } from '@/mqtt/mqtt-client';
import type { DeviceProfile } from '@/profile/types';
import type { DatapointWrite, CommandAck } from '@/transport/lan/types';
import type { Logger } from 'pino';

export interface DeviceInfo {
  dsn: string;
  model: string;
  oemModel: string;
  name: string;
}

export interface CoordinatorOptions {
  mqttClient: MqttClient;
  devices: DeviceInfo[];
  findProfile: (oemModel: string, model: string) => DeviceProfile | undefined;
  baseTopic: string;
  discoveryPrefix: string;
  logger: Logger;
  writeDatapoint?: (dsn: string, write: DatapointWrite, id: string) => Promise<void> | void;
  telemetryEnabled: boolean;
  telemetryIntervalMs: number;
}

export interface Coordinator {
  start(): void;
  handleDatapoint(dsn: string, data: unknown): void;
  seedState(dsn: string, properties: Array<{ name: string; value: unknown }>): void;
  applyCloudTelemetry(dsn: string, snapshot: Array<{ name: string; value: unknown }>): void;
  handleStateChange(dsn: string, availableOnLan: boolean): void;
  handleCommandAck(dsn: string, ack: CommandAck): void;
  onCommand(handler: (dsn: string, entityId: string, payload: string) => void): void;
  stop(): Promise<void>;
}

/** Generates a random 8-character command ID. */
function generateCommandId(): string {
  const bytes = randomBytes(LAN_COMMAND_ID_LENGTH);
  let result = '';
  for (let idx = 0; idx < bytes.length; idx++) {
    result += LAN_RANDOM_ALPHABET[bytes[idx]! % LAN_RANDOM_ALPHABET.length];
  }
  return result;
}

/** Creates the MQTT coordinator bridging Ayla LAN reports and HA Discovery. */
export function createCoordinator(options: CoordinatorOptions): Coordinator {
  const {
    mqttClient,
    devices,
    findProfile,
    baseTopic,
    discoveryPrefix,
    logger,
    writeDatapoint,
    telemetryEnabled,
    telemetryIntervalMs,
  } = options;

  const deviceStates = new Map<string, Record<string, unknown>>();
  const availabilityStates = new Map<string, boolean>();
  let commandHandler: ((dsn: string, entityId: string, payload: string) => void) | undefined;

  const activeProfiles = new Map<string, { device: DeviceInfo; profile: DeviceProfile }>();
  const cloudPropertyAllowlists = new Map<string, Set<string>>();

  for (const device of devices) {
    const profile = findProfile(device.oemModel, device.model);
    if (!profile) {
      logger.warn(
        { dsn: device.dsn, model: device.model },
        'No profile found for device, skipping',
      );
      continue;
    }
    activeProfiles.set(device.dsn, { device, profile });
    deviceStates.set(device.dsn, {});

    // Precompute the cloud-property allow-list
    const cloudProps = new Set<string>();
    for (const entity of profile.entities) {
      if (entity.source === 'cloud') {
        for (const prop of entity.properties) {
          if (prop !== CLOUD_TELEMETRY_SYNCED_AT_PROP) {
            cloudProps.add(prop);
          }
        }
      }
    }
    cloudPropertyAllowlists.set(device.dsn, cloudProps);
  }

  const publishRetained = (topic: string, payload: string) => {
    mqttClient.publish(topic, payload, { retain: true, qos: MQTT_QOS_DEFAULT });
  };

  const applyProperties = (
    dsn: string,
    profile: DeviceProfile,
    properties: Array<{ name: string; value: unknown }>,
  ) => {
    const currentState = deviceStates.get(dsn) || {};
    let changed = false;

    for (const { name, value } of properties) {
      const mapped = mapDatapointToState(profile, name, value);
      if (mapped) {
        if (currentState[mapped.stateKey] !== mapped.value) {
          currentState[mapped.stateKey] = mapped.value;
          changed = true;
        }
      }
    }

    if (changed) {
      deviceStates.set(dsn, currentState);
      publishRetained(`${baseTopic}/${dsn}`, JSON.stringify(currentState));
    }
  };

  mqttClient.onMessage((topic, payload) => {
    if (!topic.startsWith(`${baseTopic}/`) || !topic.endsWith(MQTT_COMMAND_SUFFIX)) {
      return;
    }

    const topicParts = topic.slice(baseTopic.length + 1, -MQTT_COMMAND_SUFFIX.length).split('/');
    if (topicParts.length !== 2) {
      return;
    }
    const dsn = topicParts[0] as string;
    const entityId = topicParts[1] as string;

    const activeProfile = activeProfiles.get(dsn);
    if (activeProfile) {
      try {
        const writes = mapCommandToWrite(activeProfile.profile, entityId, payload, logger);

        // The device applies commanded writes but never echoes them via a datapoint push,
        // so reflect the commanded state immediately rather than waiting for a report.
        applyProperties(dsn, activeProfile.profile, writes);

        for (const write of writes) {
          const id = generateCommandId();

          if (writeDatapoint) {
            Promise.resolve(writeDatapoint(dsn, write, id)).catch((err) => {
              logger.error(
                { dsn, write, err: err instanceof Error ? err.message : String(err) },
                'Failed to write datapoint',
              );
            });
          }
        }
      } catch (err: unknown) {
        logger.warn(
          { dsn, entityId, payload, err: err instanceof Error ? err.message : String(err) },
          'Dropped command write: mapping failed or entity read-only',
        );
      }
    }

    if (commandHandler) {
      commandHandler(dsn, entityId, payload);
    }
  });

  return {
    start() {
      for (const { device, profile } of activeProfiles.values()) {
        const configs = buildDiscoveryConfigs({
          device,
          profile,
          baseTopic,
          discoveryPrefix,
          telemetryEnabled,
          telemetryIntervalMs,
        });

        for (const config of configs) {
          publishRetained(config.topic, JSON.stringify(config.payload));
        }

        const availabilityTopic = `${baseTopic}/${device.dsn}/availability`;
        publishRetained(availabilityTopic, MQTT_PAYLOAD_OFFLINE);
        availabilityStates.set(device.dsn, false);

        // Publish telemetry availability: offline when disabled, online when enabled.
        const telemetryAvailabilityTopic = `${baseTopic}/${device.dsn}/${MQTT_TELEMETRY_AVAILABILITY_SUBTOPIC}`;
        const telemetryAvailability = telemetryEnabled ? MQTT_PAYLOAD_ONLINE : MQTT_PAYLOAD_OFFLINE;
        publishRetained(telemetryAvailabilityTopic, telemetryAvailability);
      }

      mqttClient.subscribe(`${baseTopic}/+/+${MQTT_COMMAND_SUFFIX}`);
    },

    handleDatapoint(dsn: string, data: unknown) {
      const entry = activeProfiles.get(dsn);
      if (!entry) {
        return;
      }

      const properties = parseDatapointReport(data);
      if (properties.length === 0) {
        return;
      }

      applyProperties(dsn, entry.profile, properties);
    },

    seedState(dsn: string, properties: Array<{ name: string; value: unknown }>) {
      const entry = activeProfiles.get(dsn);
      if (!entry) {
        return;
      }
      if (properties.length === 0) {
        return;
      }

      const propertiesWithTimestamp = [
        ...properties,
        { name: CLOUD_TELEMETRY_SYNCED_AT_PROP, value: new Date().toISOString() },
      ];

      applyProperties(dsn, entry.profile, propertiesWithTimestamp);
      logger.debug({ dsn, count: properties.length }, 'Seeded device state from cloud snapshot');
    },

    applyCloudTelemetry(dsn: string, snapshot: Array<{ name: string; value: unknown }>) {
      const entry = activeProfiles.get(dsn);
      const allowlist = cloudPropertyAllowlists.get(dsn);
      if (!entry || !allowlist) {
        return;
      }

      const filtered = snapshot.filter((prop) => allowlist.has(prop.name));
      const filteredWithTimestamp = [
        ...filtered,
        { name: CLOUD_TELEMETRY_SYNCED_AT_PROP, value: new Date().toISOString() },
      ];

      applyProperties(dsn, entry.profile, filteredWithTimestamp);
    },

    handleStateChange(dsn: string, availableOnLan: boolean) {
      if (!activeProfiles.has(dsn)) {
        return;
      }

      const current = availabilityStates.get(dsn);
      if (current === availableOnLan) {
        return;
      }

      availabilityStates.set(dsn, availableOnLan);
      const payload = availableOnLan ? MQTT_PAYLOAD_ONLINE : MQTT_PAYLOAD_OFFLINE;
      publishRetained(`${baseTopic}/${dsn}/availability`, payload);
    },

    handleCommandAck(dsn: string, ack: CommandAck): void {
      /**
       * The device confirms commands via the normal datapoint push.
       * The ACK is logged here as a best-effort trace only.
       */
      logger.info({ dsn, ack }, 'Received command ACK');
    },

    onCommand(handler) {
      commandHandler = handler;
    },

    async stop() {
      for (const dsn of activeProfiles.keys()) {
        publishRetained(`${baseTopic}/${dsn}/availability`, MQTT_PAYLOAD_OFFLINE);
      }
      await mqttClient.end();
    },
  };
}
