import pino from 'pino';
import { z } from 'zod';
import { createCloudClient } from '@/cloud/cloud-client';
import { CLOUD_PATH_DEVICES, CLOUD_PATH_PROPERTIES } from '@/lib/constants';
import { OPTIONAL_AYLA_VARIABLES, REQUIRED_AYLA_VARIABLES } from './capture-constants';
import { CaptureUsageError } from './capture-errors';

import type { AccountDevice, CaptureDependencies, LiveProperty } from './capture-types';
import type { CloudClient } from '@/cloud/cloud-client';

const optionalString = z.string().nullish().catch(undefined);

const deviceListSchema = z.array(
  z.object({
    device: z.object({
      dsn: z.string(),
      model: z.string(),
      oem_model: z.string(),
      lan_ip: z.string().nullable().catch(null),
      mac: optionalString,
      product_name: optionalString,
      connection_status: z.string(),
    }),
  }),
);

const propertyListSchema = z.array(
  z.object({
    property: z.object({
      name: z.string(),
      value: z.unknown(),
      base_type: optionalString,
      direction: optionalString,
      display_name: optionalString,
      read_only: z.boolean().nullish().catch(undefined),
    }),
  }),
);

/** Reads the Ayla settings from the environment, naming (never echoing) any that are missing. */
function readCredentials(env: NodeJS.ProcessEnv) {
  const missing = REQUIRED_AYLA_VARIABLES.filter((variable) => !env[variable]);
  if (missing.length > 0) {
    throw new CaptureUsageError(
      `Missing Ayla settings: ${missing.join(', ')}. Run "npm run capture -- doctor" for details.`,
    );
  }

  return {
    credentials: {
      appId: env.AYLA_APP_ID!,
      appSecret: env.AYLA_APP_SECRET!,
      email: env.AYLA_EMAIL!,
      password: env.AYLA_PASSWORD!,
    },
    userHost: env[OPTIONAL_AYLA_VARIABLES.userHost] || undefined,
    adsHost: env[OPTIONAL_AYLA_VARIABLES.adsHost] || undefined,
  };
}

/**
 * Runs a callback with a signed-in cloud client and always signs out afterwards.
 * The client's own logging is silenced because its records can carry request details.
 *
 * @example
 * ```ts
 * const devices = await withCloudClient(dependencies, (client) => fetchAccountDevices(client));
 * ```
 */
export async function withCloudClient<Result>(
  dependencies: CaptureDependencies,
  callback: (client: CloudClient) => Promise<Result>,
): Promise<Result> {
  const { credentials, userHost, adsHost } = readCredentials(dependencies.env);
  const client = createCloudClient({
    credentials,
    userHost,
    adsHost,
    fetch: dependencies.fetch,
    logger: pino({ level: 'silent' }),
  });

  try {
    return await callback(client);
  } finally {
    await client.stop();
  }
}

/** Fetches the account's devices ordered by DSN, so list numbers stay stable if the API order changes. */
export async function fetchAccountDevices(client: CloudClient): Promise<AccountDevice[]> {
  return client.request(CLOUD_PATH_DEVICES, { method: 'GET' }, (json) =>
    deviceListSchema
      .parse(json)
      .map(({ device }) => ({
        dsn: device.dsn,
        model: device.model,
        oemModel: device.oem_model,
        lanIp: device.lan_ip,
        mac: device.mac || null,
        name: device.product_name || null,
        connectionStatus: device.connection_status,
      }))
      .sort((left, right) => (left.dsn < right.dsn ? -1 : left.dsn > right.dsn ? 1 : 0)),
  );
}

/** Fetches a device's properties with the metadata the profile needs, unredacted and in memory only. */
export async function fetchLiveProperties(
  client: CloudClient,
  dsn: string,
): Promise<LiveProperty[]> {
  return client.request(CLOUD_PATH_PROPERTIES(dsn), { method: 'GET' }, (json) =>
    propertyListSchema.parse(json).map(({ property }) => ({
      name: property.name,
      value: property.value,
      metadata: {
        baseType: property.base_type ?? undefined,
        direction: property.direction ?? undefined,
        displayName: property.display_name ?? undefined,
        isReadOnly: property.read_only ?? undefined,
      },
    })),
  );
}

/** Wraps fetch so no cloud call can hang the script. */
export function withRequestTimeout(fetchImpl: typeof fetch, timeoutMs: number): typeof fetch {
  return (input, init) =>
    fetchImpl(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) });
}
