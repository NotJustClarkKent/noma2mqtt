import { loadConfig } from '@/config/config';

describe('loadConfig', () => {
  it('should apply defaults when env vars are absent', () => {
    expect(loadConfig({})).toEqual({
      port: 8765,
      bindAddress: '0.0.0.0',
      logLevel: 'info',
      telemetry: { enabled: false, intervalMs: 3600000 },
    });
  });

  it('should parse and coerce provided values', () => {
    expect(loadConfig({ PORT: '3000', LOG_LEVEL: 'debug' })).toEqual({
      port: 3000,
      bindAddress: '0.0.0.0',
      logLevel: 'debug',
      telemetry: { enabled: false, intervalMs: 3600000 },
    });
  });

  it('should throw on a non-numeric port', () => {
    expect(() => loadConfig({ PORT: 'not-a-number' })).toThrow(/PORT/);
  });

  it('should throw on an out-of-range port', () => {
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/);
  });

  it('should throw on an unknown log level', () => {
    expect(() => loadConfig({ LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/);
  });

  it('should parse LAN config if all required fields are present', () => {
    const env = {
      DSN: 'AC123',
      DEVICE_IP: '10.0.0.5',
      LAN_KEY: 'secret',
      LAN_KEY_ID: '1',
      LAN_KEEP_ALIVE: '25',
    };
    const config = loadConfig(env);
    expect(config.lan).toEqual({
      dsn: 'AC123',
      deviceIp: '10.0.0.5',
      lanKey: 'secret',
      lanKeyId: 1,
      keepAlive: 25,
      autoSync: 1,
    });
  });

  it('should throw on invalid device IP', () => {
    const env = {
      DSN: 'AC123',
      DEVICE_IP: 'not-an-ip',
      LAN_KEY: 'secret',
      LAN_KEY_ID: '1',
    };
    expect(() => loadConfig(env)).toThrow(/Invalid DEVICE_IP/);
  });

  it('should throw on invalid LAN_KEY_ID', () => {
    const env = {
      DSN: 'AC123',
      DEVICE_IP: '10.0.0.5',
      LAN_KEY: 'secret',
      LAN_KEY_ID: 'NaN',
    };
    expect(() => loadConfig(env)).toThrow(/LAN_KEY_ID/);
  });

  it('should reject a LAN config missing the later fields rather than silently disabling it', () => {
    expect(() => loadConfig({ DSN: 'AC123' })).toThrow(/partially configured: missing DEVICE_IP/);
  });

  it('should reject a LAN config missing the earlier fields', () => {
    expect(() => loadConfig({ LAN_KEY_ID: '1' })).toThrow(/partially configured: missing DSN/);
  });

  it('should parse cloud config if all required fields are present', () => {
    const env = {
      AYLA_APP_ID: 'app-id',
      AYLA_APP_SECRET: 'secret',
      AYLA_EMAIL: 'user@example.com',
      AYLA_PASSWORD: 'password',
      AYLA_USER_HOST: 'user.host',
      AYLA_TARGET_DSN: 'DSN1',
    };
    const config = loadConfig(env);
    expect(config.cloud).toEqual({
      appId: 'app-id',
      appSecret: 'secret',
      email: 'user@example.com',
      password: 'password',
      userHost: 'user.host',
      adsHost: undefined,
      targetDsn: 'DSN1',
    });
  });

  it('should reject a cloud config missing some fields', () => {
    expect(() => loadConfig({ AYLA_APP_ID: 'app-id', AYLA_EMAIL: 'user' })).toThrow(
      /missing AYLA_APP_SECRET/,
    );
    expect(() => loadConfig({ AYLA_APP_SECRET: 'secret' })).toThrow(/missing AYLA_APP_ID/);
    expect(() =>
      loadConfig({ AYLA_APP_ID: 'app', AYLA_APP_SECRET: 'sec', AYLA_EMAIL: 'e' }),
    ).toThrow(/missing AYLA_PASSWORD/);
    expect(() =>
      loadConfig({ AYLA_APP_ID: 'app', AYLA_APP_SECRET: 'sec', AYLA_PASSWORD: 'p' }),
    ).toThrow(/missing AYLA_EMAIL/);
  });

  describe('telemetry config parsing', () => {
    it('should fallback to disabled default and 60 minutes interval', () => {
      const config = loadConfig({});
      expect(config.telemetry).toEqual({
        enabled: false,
        intervalMs: 60 * 60_000,
      });
    });

    it('should clamp interval to 5 minutes minimum', () => {
      const config = loadConfig({
        CLOUD_TELEMETRY_POLL_INTERVAL_MINUTES: '2',
      });
      expect(config.telemetry).toEqual({
        enabled: false,
        intervalMs: 5 * 60_000,
      });
    });

    it('should parse enabled flag true/false values correctly without coercion failure', () => {
      const configTrue = loadConfig({
        CLOUD_TELEMETRY_POLL_ENABLED: 'true',
      });
      expect(configTrue.telemetry.enabled).toBe(true);

      const configFalse = loadConfig({
        CLOUD_TELEMETRY_POLL_ENABLED: 'false',
      });
      expect(configFalse.telemetry.enabled).toBe(false);
    });

    it('should throw on invalid CLOUD_TELEMETRY_POLL_ENABLED value', () => {
      expect(() =>
        loadConfig({
          CLOUD_TELEMETRY_POLL_ENABLED: 'invalid',
        }),
      ).toThrow(/CLOUD_TELEMETRY_POLL_ENABLED/);
    });
  });
});
