import { describe, it, expect } from 'vitest';
import { mapDatapointToState, mapCommandToWrite } from '@/profile/apply';
import { purifierProdProfile } from '@/profile/devices/purifier-prod/purifier-prod';

describe('Profile Apply', () => {
  describe('mapDatapointToState', () => {
    it('should map nightMode_prop=1 to { stateKey: "night_mode", value: "ON" }', () => {
      const result = mapDatapointToState(purifierProdProfile, 'nightMode_prop', 1);
      expect(result).toEqual({ stateKey: 'night_mode', value: 'ON' });
    });

    it('should map power_prop=0 to OFF', () => {
      const result = mapDatapointToState(purifierProdProfile, 'power_prop', 0);
      expect(result).toEqual({ stateKey: 'power', value: 'OFF' });
    });

    it('should derive the correct filter_life % from filterUsed_prop', () => {
      // Assuming MAX_LIFE is 2160. 1436 used -> (1 - 1436/2160)*100 = ~34%
      const result = mapDatapointToState(purifierProdProfile, 'filterUsed_prop', 1436);
      expect(result).toEqual({ stateKey: 'filter_life', value: 34 });

      // Out of bounds checks
      const resultZero = mapDatapointToState(purifierProdProfile, 'filterUsed_prop', 2160);
      expect(resultZero).toEqual({ stateKey: 'filter_life', value: 0 });

      const resultFull = mapDatapointToState(purifierProdProfile, 'filterUsed_prop', 0);
      expect(resultFull).toEqual({ stateKey: 'filter_life', value: 100 });
    });

    it('should return undefined if mappedValue is undefined (e.g. invalid filterUsed_prop)', () => {
      const result = mapDatapointToState(purifierProdProfile, 'filterUsed_prop', 'not-a-number');
      expect(result).toBeUndefined();
    });

    it('should correctly map all binary sensors and other sensors to state', () => {
      expect(mapDatapointToState(purifierProdProfile, 'change_filter', 1)).toEqual({
        stateKey: 'replace_filter',
        value: 'ON',
      });
      expect(mapDatapointToState(purifierProdProfile, 'change_filter', 0)).toEqual({
        stateKey: 'replace_filter',
        value: 'OFF',
      });
      expect(mapDatapointToState(purifierProdProfile, 'almost_time_to_chg_filt', 1)).toEqual({
        stateKey: 'filter_soon',
        value: 'ON',
      });
      expect(mapDatapointToState(purifierProdProfile, 'iaq_PMtwo_prop', 12)).toEqual({
        stateKey: 'pm2_5',
        value: 12,
      });
      expect(mapDatapointToState(purifierProdProfile, 'motorSpeed_prop', 1200)).toEqual({
        stateKey: 'motor_speed',
        value: 1200,
      });
      expect(mapDatapointToState(purifierProdProfile, 'purifierMode_prop', 2)).toEqual({
        stateKey: 'purifier_mode',
        value: 2,
      });
      expect(mapDatapointToState(purifierProdProfile, 'autoSensitivity_prop', 0)).toEqual({
        stateKey: 'auto_sensitivity',
        value: 0,
      });
      expect(mapDatapointToState(purifierProdProfile, 'timer_prop', 480)).toEqual({
        stateKey: 'timer',
        value: 480,
      });
      expect(mapDatapointToState(purifierProdProfile, 'ledRing_prop', 1)).toEqual({
        stateKey: 'led_ring',
        value: 1,
      });
      expect(mapDatapointToState(purifierProdProfile, 'version', '1.0')).toEqual({
        stateKey: 'version',
        value: '1.0',
      });
      expect(mapDatapointToState(purifierProdProfile, 'Host_mcu_version', 9)).toEqual({
        stateKey: 'host_mcu_version',
        value: 9,
      });
      expect(mapDatapointToState(purifierProdProfile, 'moduleStatus', 'OK')).toEqual({
        stateKey: 'module_status',
        value: 'OK',
      });
      expect(mapDatapointToState(purifierProdProfile, 'purifier_size', 1)).toEqual({
        stateKey: 'purifier_size',
        value: 1,
      });
    });

    it('should return undefined for an unmapped property', () => {
      const result = mapDatapointToState(purifierProdProfile, 'unknown_prop', 123);
      expect(result).toBeUndefined();
    });
  });

  describe('mapCommandToWrite', () => {
    it('should map mapCommandToWrite("night_mode", "ON") to the correct write payload', () => {
      const result = mapCommandToWrite(purifierProdProfile, 'night_mode', 'ON');
      expect(result).toEqual([{ name: 'nightMode_prop', value: 1, baseType: 'boolean' }]);
    });

    it('should map mapCommandToWrite("power", "OFF") to the correct write payload', () => {
      const result = mapCommandToWrite(purifierProdProfile, 'power', 'OFF');
      expect(result).toEqual([{ name: 'power_prop', value: 0, baseType: 'boolean' }]);
    });

    it('should map mapCommandToWrite("motor_speed", "1000") to the correct write payload', () => {
      const result = mapCommandToWrite(purifierProdProfile, 'motor_speed', '1000');
      expect(result).toEqual([{ name: 'motorSpeed_prop', value: 1000, baseType: 'integer' }]);
    });

    it('should map mapCommandToWrite("timer", "120") to the correct write payload', () => {
      const result = mapCommandToWrite(purifierProdProfile, 'timer', '120');
      expect(result).toEqual([{ name: 'timer_prop', value: 120, baseType: 'integer' }]);
    });

    it('should map mapCommandToWrite("purifier_mode", "1") to the correct write payload', () => {
      const result = mapCommandToWrite(purifierProdProfile, 'purifier_mode', '1');
      expect(result).toEqual([{ name: 'purifierMode_prop', value: 1, baseType: 'integer' }]);
    });

    it('should throw an error if the entity is not writable', () => {
      expect(() => {
        mapCommandToWrite(purifierProdProfile, 'pm2_5', '123');
      }).toThrow('Entity pm2_5 is read-only');
    });

    it('should throw an error if the entity is unknown', () => {
      expect(() => {
        mapCommandToWrite(purifierProdProfile, 'unknown_entity', 'ON');
      }).toThrow('Entity unknown_entity not found in profile purifier-prod');
    });

    it('should throw an error for non-numeric payload on numeric entity', () => {
      expect(() => {
        mapCommandToWrite(purifierProdProfile, 'motor_speed', 'garbage');
      }).toThrow("Invalid numeric value 'NaN' for entity motor_speed");
    });

    it('should clamp out-of-range numeric writes to min/max', () => {
      // motor_speed min=400, max=1800
      const belowMin = mapCommandToWrite(purifierProdProfile, 'motor_speed', '100');
      expect(belowMin).toEqual([{ name: 'motorSpeed_prop', value: 400, baseType: 'integer' }]);

      const aboveMax = mapCommandToWrite(purifierProdProfile, 'motor_speed', '99999');
      expect(aboveMax).toEqual([{ name: 'motorSpeed_prop', value: 1800, baseType: 'integer' }]);
    });

    it('should keep boolean mapping unchanged', () => {
      const resultOn = mapCommandToWrite(purifierProdProfile, 'power', 'ON');
      expect(resultOn).toEqual([{ name: 'power_prop', value: 1, baseType: 'boolean' }]);

      const resultOff = mapCommandToWrite(purifierProdProfile, 'power', 'OFF');
      expect(resultOff).toEqual([{ name: 'power_prop', value: 0, baseType: 'boolean' }]);
    });

    it('should pass in-range values through without modifications', () => {
      const result = mapCommandToWrite(purifierProdProfile, 'motor_speed', '1200');
      expect(result).toEqual([{ name: 'motorSpeed_prop', value: 1200, baseType: 'integer' }]);
    });
  });
});
