import { z } from 'zod';
import { CLOUD_PATH_PROPERTIES } from '@/lib/constants';

import type { CloudClient } from './cloud-client';

const propertyItemSchema = z.object({
  property: z.object({
    name: z.string(),
    value: z.unknown(),
  }),
});

const propertiesListSchema = z.array(propertyItemSchema);

export interface PropertySnapshot {
  name: string;
  value: unknown;
}

/** Fetches the full current property snapshot for a device from the cloud (bootstrap seed). */
export async function fetchDeviceProperties(
  client: CloudClient,
  dsn: string,
): Promise<PropertySnapshot[]> {
  return client.request(CLOUD_PATH_PROPERTIES(dsn), { method: 'GET' }, (json) => {
    const parsed = propertiesListSchema.parse(json);
    return parsed.map((item) => ({
      name: item.property.name,
      value: item.property.value,
    }));
  });
}
