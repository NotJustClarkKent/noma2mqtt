import { describe, it, expect } from 'vitest';
import { parseDatapointReport } from '@/coordinator/datapoint-report';

describe('parseDatapointReport', () => {
  it('should parse the properties[] shape', () => {
    const data = {
      properties: [
        { property: { name: 'power_prop', value: 1, base_type: 'integer' } },
        { property: { name: 'mode_prop', value: 'auto' } },
      ],
    };
    expect(parseDatapointReport(data)).toEqual([
      { name: 'power_prop', value: 1 },
      { name: 'mode_prop', value: 'auto' },
    ]);
  });

  it('should parse the bare property shape', () => {
    const data = {
      property: { name: 'power_prop', value: 1 },
    };
    expect(parseDatapointReport(data)).toEqual([{ name: 'power_prop', value: 1 }]);
  });

  it('should parse the flat { name, value } shape the device pushes over LAN', () => {
    expect(parseDatapointReport({ name: 'power_prop', value: 0 })).toEqual([
      { name: 'power_prop', value: 0 },
    ]);
    expect(parseDatapointReport({ name: 'motorSpeed_prop', value: 1600 })).toEqual([
      { name: 'motorSpeed_prop', value: 1600 },
    ]);
  });

  it('should return empty array for junk', () => {
    expect(parseDatapointReport(null)).toEqual([]);
    expect(parseDatapointReport('string')).toEqual([]);
    expect(parseDatapointReport({})).toEqual([]);
    expect(parseDatapointReport({ properties: [{ property: { name: 'only' } }] })).toEqual([]);
    expect(parseDatapointReport({ property: { value: 1 } })).toEqual([]);
  });
});
