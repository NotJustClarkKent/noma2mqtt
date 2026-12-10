import { profile } from '@/profile/devices/iq-air-purifier/profile';

describe('iq-air-purifier profile', () => {
  it('should not define fromCommand for unconfirmed entities', () => {
    // power, night_mode, motor_speed, timer, purifier_mode are confirmed writable
    const writableIds = ['power', 'night_mode', 'motor_speed', 'timer', 'purifier_mode'];

    for (const entity of profile.entities) {
      if (writableIds.includes(entity.id)) {
        expect(entity.fromCommand).toBeDefined();
      } else {
        expect(entity.fromCommand).toBeUndefined();
      }
    }
  });

  it('should correctly map states and commands for writable entities', () => {
    const powerEntity = profile.entities.find((entity) => entity.id === 'power')!;
    expect(powerEntity.toState({ power_prop: 1 })).toBe('ON');
    expect(powerEntity.toState({ power_prop: 0 })).toBe('OFF');
    expect(powerEntity.fromCommand!('ON')).toEqual([
      { name: 'power_prop', value: 1, baseType: 'boolean' },
    ]);
    expect(powerEntity.fromCommand!('OFF')).toEqual([
      { name: 'power_prop', value: 0, baseType: 'boolean' },
    ]);

    const nightModeEntity = profile.entities.find((entity) => entity.id === 'night_mode')!;
    expect(nightModeEntity.toState({ nightMode_prop: 1 })).toBe('ON');
    expect(nightModeEntity.toState({ nightMode_prop: 0 })).toBe('OFF');
    expect(nightModeEntity.fromCommand!('ON')).toEqual([
      { name: 'nightMode_prop', value: 1, baseType: 'boolean' },
    ]);
    expect(nightModeEntity.fromCommand!('OFF')).toEqual([
      { name: 'nightMode_prop', value: 0, baseType: 'boolean' },
    ]);

    const motorSpeedEntity = profile.entities.find((entity) => entity.id === 'motor_speed')!;
    expect(motorSpeedEntity.toState({ motorSpeed_prop: 1000 })).toBe(1000);
    expect(motorSpeedEntity.fromCommand!('1000')).toEqual([
      { name: 'motorSpeed_prop', value: 1000, baseType: 'integer' },
    ]);

    const timerEntity = profile.entities.find((entity) => entity.id === 'timer')!;
    expect(timerEntity.toState({ timer_prop: 120 })).toBe(120);
    expect(timerEntity.fromCommand!('120')).toEqual([
      { name: 'timer_prop', value: 120, baseType: 'integer' },
    ]);

    const purifierModeEntity = profile.entities.find((entity) => entity.id === 'purifier_mode')!;
    expect(purifierModeEntity.toState({ purifierMode_prop: 1 })).toBe(1);
    expect(purifierModeEntity.fromCommand!('1')).toEqual([
      { name: 'purifierMode_prop', value: 1, baseType: 'integer' },
    ]);
  });

  it('should correctly map binary sensors', () => {
    const replaceFilter = profile.entities.find((entity) => entity.id === 'replace_filter')!;
    expect(replaceFilter.toState({ change_filter: 1 })).toBe('ON');
    expect(replaceFilter.toState({ change_filter: 0 })).toBe('OFF');

    const filterSoon = profile.entities.find((entity) => entity.id === 'filter_soon')!;
    expect(filterSoon.toState({ almost_time_to_chg_filt: 1 })).toBe('ON');
    expect(filterSoon.toState({ almost_time_to_chg_filt: 0 })).toBe('OFF');
  });

  it('should flag pm2_5, filter_life, replace_filter, filter_soon, ionizer, and telemetry_last_synced with source: cloud', () => {
    const cloudEntities = [
      'pm2_5',
      'filter_life',
      'replace_filter',
      'filter_soon',
      'ionizer',
      'telemetry_last_synced',
    ];
    for (const entity of profile.entities) {
      if (cloudEntities.includes(entity.id)) {
        expect(entity.source).toBe('cloud');
        // Cloud entities must NOT carry expire_after in the profile; it's injected by the discovery builder
        expect(entity.discovery?.expire_after).toBeUndefined();
      } else {
        expect(entity.source).toBeUndefined(); // defaults to lan when undefined
        // LAN entities must NOT carry expire_after
        expect(entity.discovery?.expire_after).toBeUndefined();
      }
    }
  });

  it('should correctly map state for telemetry_last_synced', () => {
    const lastSynced = profile.entities.find((entity) => entity.id === 'telemetry_last_synced')!;
    const isoString = '2026-07-06T00:00:00.000Z';
    expect(lastSynced.toState({ __telemetry_synced_at: isoString })).toBe(isoString);
  });

  it('should correctly map state for read-only ionizer binary sensor', () => {
    const ionizer = profile.entities.find((entity) => entity.id === 'ionizer')!;
    expect(ionizer.fromCommand).toBeUndefined();
    expect(ionizer.toState({ ionizerStatus_prop: 1 })).toBe('ON');
    expect(ionizer.toState({ ionizerStatus_prop: 0 })).toBe('OFF');
  });
});
