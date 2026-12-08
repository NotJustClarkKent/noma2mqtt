import {
  MQTT_BASE_TOPIC,
  HA_DISCOVERY_PREFIX,
  HA_STATE_VALUE_TEMPLATE_COMPONENTS,
  MQTT_PAYLOAD_ONLINE,
  MQTT_PAYLOAD_OFFLINE,
  MQTT_TELEMETRY_AVAILABILITY_SUBTOPIC,
} from '@/lib/constants';
import packageJson from '../../package.json' with { type: 'json' };

import type { DeviceProfile } from '@/profile/types';

export interface DiscoveryOptions {
  device: {
    dsn: string;
    model: string;
    name: string;
  };
  profile: DeviceProfile;
  baseTopic?: string;
  discoveryPrefix?: string;
  telemetryEnabled: boolean;
  telemetryIntervalMs: number;
}

export interface DiscoveryConfig {
  topic: string;
  payload: Record<string, unknown>;
}

/**
 * Builds HA MQTT Discovery configurations for all entities in a profile.
 * Does not perform any publishing.
 */
export function buildDiscoveryConfigs(options: DiscoveryOptions): DiscoveryConfig[] {
  const {
    device,
    profile,
    baseTopic = MQTT_BASE_TOPIC,
    discoveryPrefix = HA_DISCOVERY_PREFIX,
    telemetryEnabled,
    telemetryIntervalMs,
  } = options;
  const stateTopic = `${baseTopic}/${device.dsn}`;
  const availabilityTopic = `${stateTopic}/availability`;
  const telemetryAvailabilityTopic = `${stateTopic}/${MQTT_TELEMETRY_AVAILABILITY_SUBTOPIC}`;
  const objectId = `${baseTopic}_${device.dsn}`;

  const deviceBlock = {
    identifiers: [device.dsn],
    name: device.name,
    model: device.model,
    manufacturer: profile.manufacturer,
  };

  return profile.entities.map((entity) => {
    const configTopic = `${discoveryPrefix}/${entity.component}/${objectId}/${entity.id}/config`;

    // All entities share one state topic; a partial publish omits keys it hasn't seen.
    // Fall back to the entity's current state so a missing key never blanks it to unknown.
    const stateTemplate = `{% set value = value_json.${entity.stateKey} %}{{ value if value is defined else this.state }}`;
    // fan/light platforms read state from `state_value_template`; the rest use `value_template`.
    const templateKey = HA_STATE_VALUE_TEMPLATE_COMPONENTS.has(entity.component)
      ? 'state_value_template'
      : 'value_template';

    const payload: Record<string, unknown> = {
      unique_id: `${device.dsn}_${entity.id}`,
      name: entity.name,
      state_topic: stateTopic,
      [templateKey]: stateTemplate,
      device: deviceBlock,
      origin: {
        name: 'noma2mqtt',
        sw_version: packageJson.version,
      },
      ...entity.discovery,
    };

    // Cloud entities require availability from both device and telemetry poller.
    if (entity.source === 'cloud') {
      payload.availability = [{ topic: availabilityTopic }, { topic: telemetryAvailabilityTopic }];
      payload.availability_mode = 'all';
      // Only set expire_after if telemetry polling is enabled.
      if (telemetryEnabled) {
        payload.expire_after = Math.ceil((telemetryIntervalMs / 1000) * 2);
      }
    } else {
      // Non-cloud (LAN) entities: keep the original single availability_topic.
      payload.availability_topic = availabilityTopic;
      payload.payload_available = MQTT_PAYLOAD_ONLINE;
      payload.payload_not_available = MQTT_PAYLOAD_OFFLINE;
    }

    if (entity.fromCommand) {
      payload.command_topic = `${stateTopic}/${entity.id}/set`;
    }

    return {
      topic: configTopic,
      payload,
    };
  });
}
