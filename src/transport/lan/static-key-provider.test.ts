import { describe, expect, it } from 'vitest';
import { StaticLanKeyProvider } from './static-key-provider';

describe('StaticLanKeyProvider', () => {
  const mockConfig = {
    dsn: 'AC123',
    deviceIp: '10.0.0.1',
    lanKey: 'secret_key',
    lanKeyId: 1,
    keepAlive: 30,
    autoSync: 1,
    notify: 1,
  };

  it('should return LAN config when DSN matches', async () => {
    const provider = new StaticLanKeyProvider(mockConfig);
    const result = await provider.getLanConfig('AC123');
    expect(result).toEqual({
      lanipKey: 'secret_key',
      lanipKeyId: 1,
      keepAlive: 30,
      autoSync: 1,
    });
  });

  it('should throw an error when DSN does not match', async () => {
    const provider = new StaticLanKeyProvider(mockConfig);
    await expect(provider.getLanConfig('WRONG_DSN')).rejects.toThrow(
      'StaticLanKeyProvider: requested DSN WRONG_DSN does not match configured DSN AC123',
    );
  });
});
