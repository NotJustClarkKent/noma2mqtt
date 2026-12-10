import { describe, it, expect } from 'vitest';
import { ceilingFanProfile } from '@/profile/devices/ceiling-fan/ceiling-fan';

describe('Profile ceiling-fan', () => {
  it('should have unique entity IDs and stateKeys', () => {
    const ids = new Set<string>();
    const stateKeys = new Set<string>();

    for (const entity of ceilingFanProfile.entities) {
      expect(ids.has(entity.id)).toBe(false);
      ids.add(entity.id);

      expect(stateKeys.has(entity.stateKey)).toBe(false);
      stateKeys.add(entity.stateKey);
    }
  });

  it('should only define fromCommand for writable entities', () => {
    const writableIds = [
      'fan_power',
      'fan_speed',
      'fan_direction',
      'light_power',
      'light_brightness',
      'light_color',
    ];

    for (const entity of ceilingFanProfile.entities) {
      if (writableIds.includes(entity.id)) {
        expect(entity.fromCommand).toBeDefined();
      } else {
        expect(entity.fromCommand).toBeUndefined();
      }
    }
  });

  it('should correctly map states and commands for writable entities', () => {
    const fanPower = ceilingFanProfile.entities.find((entity) => entity.id === 'fan_power')!;
    expect(fanPower.toState({ fan_control: 1 })).toBe('ON');
    expect(fanPower.toState({ fan_control: 0 })).toBe('OFF');
    expect(fanPower.fromCommand!('ON')).toEqual([
      { name: 'fan_control', value: 1, baseType: 'boolean' },
    ]);
    expect(fanPower.fromCommand!('OFF')).toEqual([
      { name: 'fan_control', value: 0, baseType: 'boolean' },
    ]);

    const fanSpeed = ceilingFanProfile.entities.find((entity) => entity.id === 'fan_speed')!;
    expect(fanSpeed.toState({ fan_speed: 3 })).toBe(3);
    expect(fanSpeed.fromCommand!('3')).toEqual([
      { name: 'fan_speed', value: 3, baseType: 'integer' },
    ]);

    const fanDirection = ceilingFanProfile.entities.find(
      (entity) => entity.id === 'fan_direction',
    )!;
    expect(fanDirection.toState({ fan_direction: 1 })).toBe('ON');
    expect(fanDirection.toState({ fan_direction: 0 })).toBe('OFF');
    expect(fanDirection.fromCommand!('OFF')).toEqual([
      { name: 'fan_direction', value: 0, baseType: 'boolean' },
    ]);
    expect(fanDirection.fromCommand!('ON')).toEqual([
      { name: 'fan_direction', value: 1, baseType: 'boolean' },
    ]);

    const lightPower = ceilingFanProfile.entities.find((entity) => entity.id === 'light_power')!;
    expect(lightPower.toState({ light_control: 1 })).toBe('ON');
    expect(lightPower.toState({ light_control: 0 })).toBe('OFF');
    expect(lightPower.fromCommand!('ON')).toEqual([
      { name: 'light_control', value: 1, baseType: 'boolean' },
    ]);
    expect(lightPower.fromCommand!('OFF')).toEqual([
      { name: 'light_control', value: 0, baseType: 'boolean' },
    ]);

    const lightBrightness = ceilingFanProfile.entities.find(
      (entity) => entity.id === 'light_brightness',
    )!;
    expect(lightBrightness.toState({ light_rating: 100 })).toBe(100);
    expect(lightBrightness.fromCommand!('100')).toEqual([
      { name: 'light_rating', value: 100, baseType: 'integer' },
    ]);

    const lightColor = ceilingFanProfile.entities.find((entity) => entity.id === 'light_color')!;
    expect(lightColor.toState({ light_color_index: 5 })).toBe(5);
    expect(lightColor.fromCommand!('5')).toEqual([
      { name: 'light_color_index', value: 5, baseType: 'integer' },
    ]);
  });

  it('should map raw values for read-only diagnostic entities', () => {
    const version = ceilingFanProfile.entities.find((entity) => entity.id === 'version')!;
    expect(version.toState({ fw_version: '1.0.5' })).toBe('1.0.5');

    const mcuVersion = ceilingFanProfile.entities.find((entity) => entity.id === 'mcu_fw_version')!;
    expect(mcuVersion.toState({ mcu_fw_version: '2.3.1' })).toBe('2.3.1');

    const rssi = ceilingFanProfile.entities.find((entity) => entity.id === 'rssi')!;
    expect(rssi.toState({ rssi: -58 })).toBe(-58);
  });
});
