import type { AylaBaseType } from '@/lib/constants';

export type HaComponent =
  'sensor' | 'binary_sensor' | 'switch' | 'fan' | 'select' | 'number' | 'light';

export type HaStateValue = string | number | boolean | undefined;

export interface HaDiscoveryFields {
  device_class?: string;
  unit_of_measurement?: string;
  state_class?: string;
  icon?: string;
  entity_category?: string;
  min?: number;
  max?: number;
  step?: number;
  mode?: string;
  options?: string[];
  expire_after?: number;
}

/** One semantic HA entity backed by one or more Ayla properties. */
export interface EntityDefinition {
  /** Slug, unique within the profile, e.g. 'night_mode' */
  id: string;
  component: HaComponent;
  name: string;
  /** Ayla property name(s) this entity reads. */
  properties: string[];
  /** Field key in the per-device JSON state object; matches the discovery value_template. */
  stateKey: string;
  /** Which transport keeps this entity fresh. 'cloud' entities refresh only via the telemetry poll. */
  source?: 'lan' | 'cloud';
  /** Raw Ayla value(s) -> the value published under stateKey (undefined = no update). */
  toState(values: Record<string, unknown>): HaStateValue;
  /** Present only for writable entities; HA command payload -> Ayla datapoint write(s). */
  fromCommand?(payload: string): Array<{ name: string; value: unknown; baseType: AylaBaseType }>;
  /** Extra HA discovery fields (device_class, unit_of_measurement, options, etc.). */
  discovery?: HaDiscoveryFields;
}

/** One oem_model/model pair as reported by the Ayla cloud. */
export interface DeviceIdentity {
  oemModel: string;
  model: string;
}

/** A product's entity map, matched to devices through its identities. New product = new profile. */
export interface DeviceProfile {
  /** Matches the device folder name under `src/profile/devices/`. */
  product: string;
  manufacturer: string;
  /** Every oem_model/model pair confirmed on hardware to use this property set. */
  identities: readonly [DeviceIdentity, ...DeviceIdentity[]];
  entities: EntityDefinition[];
}
