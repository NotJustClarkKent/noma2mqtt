import {
  PROFILE_MOTOR_SPEED_MIN,
  PROFILE_MOTOR_SPEED_MAX,
  PROFILE_MOTOR_SPEED_STEP,
  PROFILE_TIMER_MIN,
  PROFILE_TIMER_MAX,
  PROFILE_TIMER_STEP,
  PROFILE_PURIFIER_MODE_MIN,
  PROFILE_PURIFIER_MODE_MAX,
  PROFILE_PURIFIER_MODE_STEP,
  CLOUD_TELEMETRY_SYNCED_AT_PROP,
} from '@/lib/constants';

import type { DeviceProfile } from '@/profile/types';

const FILTER_MAX_LIFE = 2160;

/**
 * Profile for the NOMA iQ Air Purifier (AY008ESP1).
 * Writable entities are strictly limited to those with hardware-verified safe ranges.
 */
export const purifierProdProfile: DeviceProfile = {
  oemModel: 'purifier-prod',
  model: 'AY008ESP1',
  manufacturer: 'NOMA',
  entities: [
    // --- Writable Controls ---
    {
      id: 'power',
      component: 'fan',
      name: 'Purifier',
      properties: ['power_prop'],
      stateKey: 'power',
      toState: (values) => (values.power_prop === 1 ? 'ON' : 'OFF'),
      fromCommand: (payload) => [
        { name: 'power_prop', value: payload === 'ON' ? 1 : 0, baseType: 'boolean' },
      ],
    },
    {
      id: 'night_mode',
      component: 'switch',
      name: 'Night Mode',
      properties: ['nightMode_prop'],
      stateKey: 'night_mode',
      toState: (values) => (values.nightMode_prop === 1 ? 'ON' : 'OFF'),
      fromCommand: (payload) => [
        { name: 'nightMode_prop', value: payload === 'ON' ? 1 : 0, baseType: 'boolean' },
      ],
    },
    {
      id: 'motor_speed',
      component: 'number',
      name: 'Motor Speed',
      properties: ['motorSpeed_prop'],
      stateKey: 'motor_speed',
      toState: (values) => values.motorSpeed_prop as number | undefined,
      fromCommand: (payload) => [
        { name: 'motorSpeed_prop', value: parseInt(payload, 10), baseType: 'integer' },
      ],
      discovery: {
        unit_of_measurement: 'RPM',
        icon: 'mdi:fan',
        min: PROFILE_MOTOR_SPEED_MIN,
        max: PROFILE_MOTOR_SPEED_MAX,
        step: PROFILE_MOTOR_SPEED_STEP,
        mode: 'box',
      },
    },
    {
      id: 'timer',
      component: 'number',
      name: 'Timer (Raw)',
      properties: ['timer_prop'],
      stateKey: 'timer',
      toState: (values) => values.timer_prop as number | undefined,
      fromCommand: (payload) => [
        { name: 'timer_prop', value: parseInt(payload, 10), baseType: 'integer' },
      ],
      discovery: {
        unit_of_measurement: 'min',
        icon: 'mdi:timer',
        min: PROFILE_TIMER_MIN,
        max: PROFILE_TIMER_MAX,
        step: PROFILE_TIMER_STEP,
        mode: 'box',
      },
    },
    {
      id: 'purifier_mode',
      component: 'number',
      name: 'Purifier Mode (Raw)',
      properties: ['purifierMode_prop'],
      stateKey: 'purifier_mode',
      toState: (values) => values.purifierMode_prop as number | undefined,
      fromCommand: (payload) => [
        { name: 'purifierMode_prop', value: parseInt(payload, 10), baseType: 'integer' },
      ],
      discovery: {
        min: PROFILE_PURIFIER_MODE_MIN,
        max: PROFILE_PURIFIER_MODE_MAX,
        step: PROFILE_PURIFIER_MODE_STEP,
        mode: 'box',
      },
    },

    // --- Read-only Sensors / Telemetry ---
    {
      id: 'pm2_5',
      component: 'sensor',
      name: 'PM2.5',
      properties: ['iaq_PMtwo_prop'],
      stateKey: 'pm2_5',
      source: 'cloud',
      toState: (values) => values.iaq_PMtwo_prop as number | undefined,
      discovery: {
        device_class: 'pm25',
        unit_of_measurement: 'µg/m³',
        state_class: 'measurement',
      },
    },
    {
      id: 'filter_life',
      component: 'sensor',
      name: 'Filter Life',
      properties: ['filterUsed_prop'],
      stateKey: 'filter_life',
      source: 'cloud',
      toState: (values) => {
        const used = values.filterUsed_prop as number;
        if (typeof used !== 'number') {
          return undefined;
        }
        const pct = Math.round((1 - used / FILTER_MAX_LIFE) * 100);
        return Math.max(0, Math.min(100, pct));
      },
      discovery: {
        unit_of_measurement: '%',
        icon: 'mdi:air-filter',
      },
    },

    // --- Binary Sensors ---
    {
      id: 'replace_filter',
      component: 'binary_sensor',
      name: 'Replace Filter',
      properties: ['change_filter'],
      stateKey: 'replace_filter',
      source: 'cloud',
      toState: (values) => (values.change_filter === 1 ? 'ON' : 'OFF'),
      discovery: {
        device_class: 'problem',
      },
    },
    {
      id: 'filter_soon',
      component: 'binary_sensor',
      name: 'Filter Soon',
      properties: ['almost_time_to_chg_filt'],
      stateKey: 'filter_soon',
      source: 'cloud',
      toState: (values) => (values.almost_time_to_chg_filt === 1 ? 'ON' : 'OFF'),
    },
    {
      id: 'ionizer',
      component: 'binary_sensor',
      name: 'Ionizer',
      properties: ['ionizerStatus_prop'],
      stateKey: 'ionizer',
      source: 'cloud',
      toState: (values) => (values.ionizerStatus_prop === 1 ? 'ON' : 'OFF'),
    },

    // --- Freshness Timestamp ---
    {
      id: 'telemetry_last_synced',
      component: 'sensor',
      name: 'Telemetry Last Synced',
      properties: [CLOUD_TELEMETRY_SYNCED_AT_PROP],
      stateKey: 'telemetry_last_synced',
      source: 'cloud',
      toState: (values) => values[CLOUD_TELEMETRY_SYNCED_AT_PROP] as string | undefined,
      discovery: {
        device_class: 'timestamp',
        entity_category: 'diagnostic',
      },
    },

    // --- Deferred & Unconfirmed ---
    // TODO: Determine range/enum meanings and promote to controls if safe

    {
      id: 'auto_sensitivity',
      component: 'sensor',
      name: 'Auto Sensitivity (Raw)',
      properties: ['autoSensitivity_prop'],
      stateKey: 'auto_sensitivity',
      toState: (values) => values.autoSensitivity_prop as number | undefined,
    },

    {
      id: 'led_ring',
      component: 'sensor',
      name: 'LED Ring (Raw)',
      properties: ['ledRing_prop'],
      stateKey: 'led_ring',
      toState: (values) => values.ledRing_prop as number | undefined,
    },

    // --- Diagnostics ---
    {
      id: 'version',
      component: 'sensor',
      name: 'Firmware Version',
      properties: ['version'],
      stateKey: 'version',
      toState: (values) => values.version as string | undefined,
      discovery: { entity_category: 'diagnostic' },
    },
    {
      id: 'host_mcu_version',
      component: 'sensor',
      name: 'Host MCU Version',
      properties: ['Host_mcu_version'],
      stateKey: 'host_mcu_version',
      toState: (values) => values.Host_mcu_version as string | undefined,
      discovery: { entity_category: 'diagnostic' },
    },
    {
      id: 'module_status',
      component: 'sensor',
      name: 'Module Status',
      properties: ['moduleStatus'],
      stateKey: 'module_status',
      toState: (values) => values.moduleStatus as string | undefined,
      discovery: { entity_category: 'diagnostic' },
    },
    {
      id: 'purifier_size',
      component: 'sensor',
      name: 'Purifier Size',
      properties: ['purifier_size'],
      stateKey: 'purifier_size',
      toState: (values) => values.purifier_size as string | undefined,
      discovery: { entity_category: 'diagnostic' },
    },
  ],
};
