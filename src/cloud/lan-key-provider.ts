import { z } from 'zod';
import { CLOUD_PATH_LAN } from '@/lib/constants';

import type { CloudClient } from './cloud-client';
import type { LanConfig, LanKeyProvider } from '@/transport/lan/types';

const lanConfigSchema = z.object({
  lanip: z.object({
    lanip_key: z.string(),
    lanip_key_id: z.number(),
    keep_alive: z.number(),
    auto_sync: z.number(),
    status: z.string(),
  }),
});

/**
 * Implements LanKeyProvider by fetching per-device credentials from the Ayla cloud.
 * Caches credentials per DSN; exposes invalidation for failure-driven rotation.
 */
export function createCloudLanKeyProvider(client: CloudClient): LanKeyProvider {
  const cache = new Map<string, Promise<LanConfig>>();

  async function fetchLanConfig(dsn: string): Promise<LanConfig> {
    return client.request(CLOUD_PATH_LAN(dsn), { method: 'GET' }, (json) => {
      const parsed = lanConfigSchema.parse(json);
      const data = parsed.lanip;

      if (data.status !== 'enable') {
        throw new Error(`LAN mode is not enabled for DSN ${dsn} (status: ${data.status})`);
      }

      return {
        lanipKey: data.lanip_key,
        lanipKeyId: data.lanip_key_id,
        keepAlive: data.keep_alive,
        autoSync: data.auto_sync,
      };
    });
  }

  return {
    getLanConfig(dsn: string): Promise<LanConfig> {
      let promise = cache.get(dsn);
      if (!promise) {
        promise = fetchLanConfig(dsn);
        // On failure, remove from cache so the next attempt can retry
        promise.catch(() => {
          if (cache.get(dsn) === promise) {
            cache.delete(dsn);
          }
        });
        cache.set(dsn, promise);
      }
      return promise;
    },
    invalidateLanConfig(dsn: string): void {
      cache.delete(dsn);
    },
  };
}
