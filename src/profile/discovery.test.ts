import { describe, expect, it } from 'vitest';
import { purifierProdProfile } from '@/profile/devices/purifier-prod/purifier-prod';
import { buildDiscoveryConfigs } from '@/profile/discovery';
import packageJson from '../../package.json' with { type: 'json' };

describe('Profile Discovery', () => {
  const telemetryOptions = {
    telemetryEnabled: true,
    telemetryIntervalMs: 60000,
  };

  it('should generate discovery configs with correct topic and payload structure', () => {
    const device = {
      dsn: 'AC000W000000000',
      model: 'AY008ESP1',
      name: 'Test Purifier',
    };

    const configs = buildDiscoveryConfigs({
      device,
      profile: purifierProdProfile,
      ...telemetryOptions,
    });

    expect(configs.length).toBeGreaterThan(0);

    const pm25 = configs.find((cfg) => cfg.topic.includes('/pm2_5/config'));
    expect(pm25).toBeDefined();

    // Check topic
    expect(pm25?.topic).toBe('homeassistant/sensor/noma2mqtt_AC000W000000000/pm2_5/config');

    // Check payload shape for a cloud entity
    expect(pm25?.payload).toMatchObject({
      unique_id: 'AC000W000000000_pm2_5',
      name: 'PM2.5',
      state_topic: 'noma2mqtt/AC000W000000000',
      value_template:
        '{% set value = value_json.pm2_5 %}{{ value if value is defined else this.state }}',
      availability: [
        { topic: 'noma2mqtt/AC000W000000000/availability' },
        { topic: 'noma2mqtt/AC000W000000000/telemetry_availability' },
      ],
      availability_mode: 'all',
      expire_after: 120,
      device: {
        identifiers: ['AC000W000000000'],
        name: 'Test Purifier',
        model: 'AY008ESP1',
        manufacturer: 'NOMA',
      },
      origin: {
        name: 'noma2mqtt',
        sw_version: packageJson.version,
      },
      device_class: 'pm25',
      unit_of_measurement: 'µg/m³',
    });
    // Cloud entities should not have the old availability_topic fields
    expect(pm25?.payload.availability_topic).toBeUndefined();
    expect(pm25?.payload.payload_available).toBeUndefined();
    expect(pm25?.payload.payload_not_available).toBeUndefined();
    // It should not have a command topic
    expect(pm25?.payload.command_topic).toBeUndefined();

    // Check payload shape for a writable entity
    const nightMode = configs.find((cfg) => cfg.topic.includes('/night_mode/config'));
    expect(nightMode).toBeDefined();
    expect(nightMode?.payload.command_topic).toBe('noma2mqtt/AC000W000000000/night_mode/set');
  });

  it('should use state_value_template for the fan component and value_template otherwise', () => {
    const device = { dsn: 'AC000W000000000', model: 'AY008ESP1', name: 'Test Purifier' };
    const configs = buildDiscoveryConfigs({
      device,
      profile: purifierProdProfile,
      ...telemetryOptions,
    });

    // power is a `fan` — HA reads its state from state_value_template, not value_template.
    const power = configs.find(
      (cfg) => cfg.topic.includes('/fan/') && cfg.topic.includes('/power/'),
    );
    expect(power).toBeDefined();
    expect(power?.payload.state_value_template).toContain('value_json.power');
    expect(power?.payload.value_template).toBeUndefined();

    // a switch keeps value_template.
    const nightMode = configs.find((cfg) => cfg.topic.includes('/night_mode/config'));
    expect(nightMode?.payload.value_template).toContain('value_json.night_mode');
    expect(nightMode?.payload.state_value_template).toBeUndefined();

    // new numbers keep value_template and have command_topics.
    const timerCfg = configs.find((cfg) => cfg.topic.includes('/timer/config'));
    expect(timerCfg?.payload.value_template).toContain('value_json.timer');
    expect(timerCfg?.payload.state_value_template).toBeUndefined();
    expect(timerCfg?.payload.command_topic).toBe('noma2mqtt/AC000W000000000/timer/set');

    const motorSpeedCfg = configs.find((cfg) => cfg.topic.includes('/motor_speed/config'));
    expect(motorSpeedCfg?.payload.command_topic).toBe('noma2mqtt/AC000W000000000/motor_speed/set');
  });

  it('should not emit deferred/unconfirmed entities as writable', () => {
    const device = {
      dsn: 'AC123',
      model: 'AY008ESP1',
      name: 'P',
    };
    const configs = buildDiscoveryConfigs({
      device,
      profile: purifierProdProfile,
      ...telemetryOptions,
    });

    const deferredEntities = ['auto_sensitivity', 'led_ring'];
    for (const id of deferredEntities) {
      const config = configs.find((cfg) => cfg.topic.includes(`/${id}/config`));
      expect(config).toBeDefined();
      expect(config?.payload.command_topic).toBeUndefined();
    }
  });

  it('should emit cloud entities with availability array and expire_after when telemetry is enabled', () => {
    const device = { dsn: 'AC000W000000000', model: 'AY008ESP1', name: 'Test Purifier' };
    const configs = buildDiscoveryConfigs({
      device,
      profile: purifierProdProfile,
      telemetryEnabled: true,
      telemetryIntervalMs: 120000,
    });

    const pm25 = configs.find((cfg) => cfg.topic.includes('/pm2_5/config'));
    expect(pm25?.payload.availability).toEqual([
      { topic: 'noma2mqtt/AC000W000000000/availability' },
      { topic: 'noma2mqtt/AC000W000000000/telemetry_availability' },
    ]);
    expect(pm25?.payload.availability_mode).toBe('all');
    expect(pm25?.payload.expire_after).toBe(240);
  });

  it('should emit cloud entities with availability array but no expire_after when telemetry is disabled', () => {
    const device = { dsn: 'AC000W000000000', model: 'AY008ESP1', name: 'Test Purifier' };
    const configs = buildDiscoveryConfigs({
      device,
      profile: purifierProdProfile,
      telemetryEnabled: false,
      telemetryIntervalMs: 120000,
    });

    const pm25 = configs.find((cfg) => cfg.topic.includes('/pm2_5/config'));
    expect(pm25?.payload.availability).toEqual([
      { topic: 'noma2mqtt/AC000W000000000/availability' },
      { topic: 'noma2mqtt/AC000W000000000/telemetry_availability' },
    ]);
    expect(pm25?.payload.availability_mode).toBe('all');
    expect(pm25?.payload.expire_after).toBeUndefined();
  });

  it('should emit LAN entities with single availability_topic unchanged', () => {
    const device = { dsn: 'AC000W000000000', model: 'AY008ESP1', name: 'Test Purifier' };
    const configs = buildDiscoveryConfigs({
      device,
      profile: purifierProdProfile,
      telemetryEnabled: true,
      telemetryIntervalMs: 120000,
    });

    // power is a LAN-sourced fan entity
    const power = configs.find(
      (cfg) => cfg.topic.includes('/fan/') && cfg.topic.includes('/power/'),
    );
    expect(power?.payload.availability_topic).toBe('noma2mqtt/AC000W000000000/availability');
    expect(power?.payload.payload_available).toBe('online');
    expect(power?.payload.payload_not_available).toBe('offline');
    expect(power?.payload.availability).toBeUndefined();
    expect(power?.payload.availability_mode).toBeUndefined();
    expect(power?.payload.expire_after).toBeUndefined();
  });
});
