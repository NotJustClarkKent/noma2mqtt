import { describe, it, expect, vi } from 'vitest';
import { createCloudLanKeyProvider } from './lan-key-provider';

import type { CloudClient } from './cloud-client';

describe('lan-key-provider', () => {
  it('should get lan config and map fields correctly', async () => {
    const mockClient = {
      request: vi.fn().mockImplementation(async (path, init, parse) => {
        return parse({
          lanip: {
            lanip_key: 'test-key',
            lanip_key_id: 123,
            keep_alive: 30,
            auto_sync: 1,
            status: 'enable',
          },
        });
      }),
      stop: vi.fn(),
    } as unknown as CloudClient;

    const provider = createCloudLanKeyProvider(mockClient);
    const config = await provider.getLanConfig('DSN1');

    expect(config).toEqual({
      lanipKey: 'test-key',
      lanipKeyId: 123,
      keepAlive: 30,
      autoSync: 1,
    });
  });

  it('should throw if status is not enable', async () => {
    const mockClient = {
      request: vi.fn().mockImplementation(async (path, init, parse) => {
        return parse({
          lanip: {
            lanip_key: 'test-key',
            lanip_key_id: 123,
            keep_alive: 30,
            auto_sync: 1,
            status: 'disable',
          },
        });
      }),
      stop: vi.fn(),
    } as unknown as CloudClient;

    const provider = createCloudLanKeyProvider(mockClient);
    await expect(provider.getLanConfig('DSN1')).rejects.toThrow(/LAN mode is not enabled/);
  });

  it('should cache per DSN and clear cache on invalidate', async () => {
    let calls = 0;
    const mockClient = {
      request: vi.fn().mockImplementation(async (path, init, parse) => {
        calls++;
        return parse({
          lanip: {
            lanip_key: 'key' + calls,
            lanip_key_id: 123,
            keep_alive: 30,
            auto_sync: 1,
            status: 'enable',
          },
        });
      }),
      stop: vi.fn(),
    } as unknown as CloudClient;

    const provider = createCloudLanKeyProvider(mockClient);

    const config1 = await provider.getLanConfig('DSN1');
    const config2 = await provider.getLanConfig('DSN1');

    expect(calls).toBe(1); // Cached
    expect(config1.lanipKey).toBe('key1');
    expect(config2.lanipKey).toBe('key1');

    // Different DSN
    const config3 = await provider.getLanConfig('DSN2');
    expect(calls).toBe(2);
    expect(config3.lanipKey).toBe('key2');

    // Invalidate
    provider.invalidateLanConfig?.('DSN1');
    const config4 = await provider.getLanConfig('DSN1');
    expect(calls).toBe(3);
    expect(config4.lanipKey).toBe('key3');
  });

  it('should not clear cache on failure if cache was overwritten', async () => {
    let rejectPromise1: (err: Error) => void;
    const fetchPromise1 = new Promise((_, reject) => {
      rejectPromise1 = reject;
    });

    const fetchPromise2 = new Promise(() => {}); // never resolves

    const mockClient = {
      request: vi.fn().mockReturnValueOnce(fetchPromise1).mockReturnValueOnce(fetchPromise2),
      stop: vi.fn(),
    } as unknown as CloudClient;

    const provider = createCloudLanKeyProvider(mockClient);

    const promise1 = provider.getLanConfig('DSN1');

    provider.invalidateLanConfig?.('DSN1');
    const promise2 = provider.getLanConfig('DSN1');

    rejectPromise1!(new Error('failed'));
    await promise1.catch(() => {});

    const promise3 = provider.getLanConfig('DSN1');
    expect(promise3).toBe(promise2);
  });
});
