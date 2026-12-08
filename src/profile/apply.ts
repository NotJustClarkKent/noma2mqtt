import type { DeviceProfile } from '@/profile/types';
import type { DatapointWrite } from '@/transport/lan/types';
import type { Logger } from 'pino';

/**
 * Maps an incoming Ayla property update to a per-device state JSON fragment.
 * Returns undefined if the property is not mapped by the profile or results in no change.
 */
export function mapDatapointToState(
  profile: DeviceProfile,
  name: string,
  value: unknown,
): { stateKey: string; value: unknown } | undefined {
  const entity = profile.entities.find((ent) => ent.properties.includes(name));
  if (!entity) {
    return undefined;
  }

  const mappedValue = entity.toState({ [name]: value });
  if (mappedValue === undefined) {
    return undefined;
  }

  return { stateKey: entity.stateKey, value: mappedValue };
}

/**
 * Maps an incoming HA command payload to an array of Ayla datapoint writes.
 * Throws an error if the entity is not found, is read-only, or fails validation.
 * Clamps out-of-range numeric writes to discovery limits.
 */
export function mapCommandToWrite(
  profile: DeviceProfile,
  entityId: string,
  payload: string,
  logger?: Logger,
): DatapointWrite[] {
  const entity = profile.entities.find((ent) => ent.id === entityId);
  if (!entity) {
    throw new Error(`Entity ${entityId} not found in profile ${profile.oemModel}`);
  }
  if (!entity.fromCommand) {
    throw new Error(`Entity ${entityId} is read-only`);
  }

  const writes = entity.fromCommand(payload);

  for (const write of writes) {
    if (write.baseType === 'integer' || write.baseType === 'decimal') {
      const numericValue = Number(write.value);
      if (
        typeof write.value !== 'number' ||
        Number.isNaN(numericValue) ||
        !Number.isFinite(numericValue)
      ) {
        throw new Error(`Invalid numeric value '${write.value}' for entity ${entityId}`);
      }

      let clampedValue = numericValue;
      if (typeof entity.discovery?.min === 'number' && clampedValue < entity.discovery.min) {
        clampedValue = entity.discovery.min;
        logger?.debug(
          { entityId, original: write.value, clamped: clampedValue },
          'Clamped out-of-range command write to min',
        );
      }
      if (typeof entity.discovery?.max === 'number' && clampedValue > entity.discovery.max) {
        clampedValue = entity.discovery.max;
        logger?.debug(
          { entityId, original: write.value, clamped: clampedValue },
          'Clamped out-of-range command write to max',
        );
      }
      write.value = clampedValue;
    }
  }

  return writes;
}
