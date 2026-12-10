import type { DeviceProfile } from '@/profile/types';

/** Verified safe ranges for device controls. */
const FAN_SPEED_MIN = 1;
const FAN_SPEED_MAX = 6;
const FAN_SPEED_STEP = 1;

const LIGHT_RATING_MIN = 0;
const LIGHT_RATING_MAX = 100;
const LIGHT_RATING_STEP = 1;

const COLOR_INDEX_MIN = 1;
/** Provisional ceiling fan color index maximum. The exact palette size is unconfirmed. */
const COLOR_INDEX_MAX = 5;
const COLOR_INDEX_STEP = 1;

/**
 * Profile for the NOMA Ceiling Fan (AY028ESP1).
 * Maps fan and light attributes to distinct raw entities (Option B).
 */
export const ceilingFanProfile: DeviceProfile = {
  oemModel: 'ceiling-fan',
  model: 'AY028ESP1',
  manufacturer: 'NOMA',
  entities: [
    {
      id: 'fan_power',
      component: 'fan',
      name: 'Fan',
      properties: ['fan_control'],
      stateKey: 'fan_power',
      toState: (values) => (values.fan_control === 1 ? 'ON' : 'OFF'),
      fromCommand: (payload) => [
        { name: 'fan_control', value: payload === 'ON' ? 1 : 0, baseType: 'boolean' },
      ],
    },
    {
      id: 'fan_speed',
      component: 'number',
      name: 'Fan Speed',
      properties: ['fan_speed'],
      stateKey: 'fan_speed',
      toState: (values) => values.fan_speed as number | undefined,
      fromCommand: (payload) => [
        { name: 'fan_speed', value: parseInt(payload, 10), baseType: 'integer' },
      ],
      discovery: {
        icon: 'mdi:fan',
        min: FAN_SPEED_MIN,
        max: FAN_SPEED_MAX,
        step: FAN_SPEED_STEP,
        mode: 'slider',
      },
    },
    {
      id: 'fan_direction',
      component: 'switch',
      name: 'Summer Mode (Downdraft)',
      properties: ['fan_direction'],
      stateKey: 'fan_direction',
      toState: (values) => (values.fan_direction === 1 ? 'ON' : 'OFF'),
      fromCommand: (payload) => [
        { name: 'fan_direction', value: payload === 'ON' ? 1 : 0, baseType: 'boolean' },
      ],
      discovery: {
        icon: 'mdi:weather-sunny',
      },
    },
    {
      id: 'light_power',
      component: 'light',
      name: 'Light',
      properties: ['light_control'],
      stateKey: 'light_power',
      toState: (values) => (values.light_control === 1 ? 'ON' : 'OFF'),
      fromCommand: (payload) => [
        { name: 'light_control', value: payload === 'ON' ? 1 : 0, baseType: 'boolean' },
      ],
    },
    {
      id: 'light_brightness',
      component: 'number',
      name: 'Light Brightness',
      properties: ['light_rating'],
      stateKey: 'light_brightness',
      toState: (values) => values.light_rating as number | undefined,
      fromCommand: (payload) => [
        { name: 'light_rating', value: parseInt(payload, 10), baseType: 'integer' },
      ],
      discovery: {
        unit_of_measurement: '%',
        icon: 'mdi:brightness-6',
        min: LIGHT_RATING_MIN,
        max: LIGHT_RATING_MAX,
        step: LIGHT_RATING_STEP,
        mode: 'slider',
      },
    },
    {
      id: 'light_color',
      component: 'number',
      name: 'Light Color Index',
      properties: ['light_color_index'],
      stateKey: 'light_color',
      toState: (values) => values.light_color_index as number | undefined,
      fromCommand: (payload) => [
        { name: 'light_color_index', value: parseInt(payload, 10), baseType: 'integer' },
      ],
      discovery: {
        icon: 'mdi:palette',
        min: COLOR_INDEX_MIN,
        max: COLOR_INDEX_MAX,
        step: COLOR_INDEX_STEP,
        mode: 'slider',
      },
    },
    // --- Diagnostics ---
    {
      id: 'version',
      component: 'sensor',
      name: 'Firmware Version',
      properties: ['fw_version'],
      stateKey: 'version',
      toState: (values) => values.fw_version as string | undefined,
      discovery: { entity_category: 'diagnostic' },
    },
    {
      id: 'mcu_fw_version',
      component: 'sensor',
      name: 'MCU Firmware Version',
      properties: ['mcu_fw_version'],
      stateKey: 'mcu_fw_version',
      toState: (values) => values.mcu_fw_version as string | undefined,
      discovery: { entity_category: 'diagnostic' },
    },
    {
      id: 'rssi',
      component: 'sensor',
      name: 'WiFi RSSI',
      properties: ['rssi'],
      stateKey: 'rssi',
      toState: (values) => values.rssi as number | undefined,
      discovery: {
        entity_category: 'diagnostic',
        device_class: 'signal_strength',
        unit_of_measurement: 'dBm',
      },
    },
  ],
};
