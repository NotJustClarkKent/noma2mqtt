import { z } from 'zod';
import { CLOUD_PATH_DEVICES } from '@/lib/constants';

import type { CloudClient } from './cloud-client';
import type { CloudDevice } from './types';

const deviceItemSchema = z.object({
  device: z.object({
    dsn: z.string(),
    model: z.string(),
    oem_model: z.string(),
    lan_ip: z.string().nullable().catch(null),
    connection_status: z.string(),
    product_name: z.string().optional(),
  }),
});

const devicesListSchema = z.array(deviceItemSchema);

/** Fetches and parses the account's device list from Ayla. */
export async function listDevices(client: CloudClient): Promise<CloudDevice[]> {
  return client.request(CLOUD_PATH_DEVICES, { method: 'GET' }, (json) => {
    const parsed = devicesListSchema.parse(json);
    return parsed.map((item) => ({
      dsn: item.device.dsn,
      model: item.device.model,
      oemModel: item.device.oem_model,
      lanIp: item.device.lan_ip,
      connectionStatus: item.device.connection_status,
      name: item.device.product_name || item.device.model,
    }));
  });
}

/** Filters a device list down to only those currently Online. */
export function onlineDevices(devices: CloudDevice[]): CloudDevice[] {
  return devices.filter((device) => device.connectionStatus === 'Online');
}
