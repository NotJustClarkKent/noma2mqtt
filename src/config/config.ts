import { z } from 'zod';
import {
  MQTT_BASE_TOPIC,
  CLOUD_TELEMETRY_DEFAULT_INTERVAL_MINUTES,
  CLOUD_TELEMETRY_MIN_INTERVAL_MINUTES,
} from '@/lib/constants';

// pino's level vocabulary; kept inline because only the config schema uses it.
const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;

const configSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8765),
    SERVER_BIND_ADDRESS: z.string().default('0.0.0.0'),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),

    // Cloud Auth
    AYLA_APP_ID: z.string().optional(),
    AYLA_APP_SECRET: z.string().optional(),
    AYLA_EMAIL: z.string().optional(),
    AYLA_PASSWORD: z.string().optional(),
    AYLA_USER_HOST: z.string().optional(),
    AYLA_ADS_HOST: z.string().optional(),
    AYLA_TARGET_DSN: z.string().optional(),

    // Cloud Telemetry Poll
    CLOUD_TELEMETRY_POLL_ENABLED: z.enum(['true', 'false']).default('false'),
    CLOUD_TELEMETRY_POLL_INTERVAL_MINUTES: z.coerce
      .number()
      .int()
      .default(CLOUD_TELEMETRY_DEFAULT_INTERVAL_MINUTES),

    // Legacy Static LAN Config
    DSN: z.string().optional(),
    DEVICE_IP: z
      .string()
      .regex(/^(\d{1,3}\.){3}\d{1,3}$/, 'Invalid DEVICE_IP')
      .optional(),
    LAN_KEY: z.string().optional(),
    LAN_KEY_ID: z.coerce.number().int().optional(),
    LAN_KEEP_ALIVE: z.coerce.number().int().default(30),
    LAN_AUTO_SYNC: z.coerce.number().int().default(1),

    // MQTT Optional
    MQTT_BROKER_URL: z.string().optional(),
    MQTT_USERNAME: z.string().optional(),
    MQTT_PASSWORD: z.string().optional(),
    MQTT_CLIENT_ID: z.string().default('noma2mqtt'),
    MQTT_BASE_TOPIC: z.string().default(MQTT_BASE_TOPIC),
    HA_DISCOVERY_PREFIX: z.string().default('homeassistant'),
  })
  .superRefine((val, ctx) => {
    const hasAppId = val.AYLA_APP_ID !== undefined;
    const hasAppSecret = val.AYLA_APP_SECRET !== undefined;
    const hasEmail = val.AYLA_EMAIL !== undefined;
    const hasPassword = val.AYLA_PASSWORD !== undefined;

    if (hasAppId || hasAppSecret || hasEmail || hasPassword) {
      if (!hasAppId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cloud partially configured: missing AYLA_APP_ID',
          path: ['AYLA_APP_ID'],
        });
      }
      if (!hasAppSecret) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cloud partially configured: missing AYLA_APP_SECRET',
          path: ['AYLA_APP_SECRET'],
        });
      }
      if (!hasEmail) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cloud partially configured: missing AYLA_EMAIL',
          path: ['AYLA_EMAIL'],
        });
      }
      if (!hasPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Cloud partially configured: missing AYLA_PASSWORD',
          path: ['AYLA_PASSWORD'],
        });
      }
    }

    const hasDsn = val.DSN !== undefined;
    const hasIp = val.DEVICE_IP !== undefined;
    const hasKey = val.LAN_KEY !== undefined;
    const hasKeyId = val.LAN_KEY_ID !== undefined;

    if (hasDsn || hasIp || hasKey || hasKeyId) {
      if (!hasDsn) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'LAN partially configured: missing DSN',
          path: ['DSN'],
        });
      }
      if (!hasIp) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'LAN partially configured: missing DEVICE_IP',
          path: ['DEVICE_IP'],
        });
      }
      if (!hasKey) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'LAN partially configured: missing LAN_KEY',
          path: ['LAN_KEY'],
        });
      }
      if (!hasKeyId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'LAN partially configured: missing LAN_KEY_ID',
          path: ['LAN_KEY_ID'],
        });
      }
    }
  });

/** A valid pino log level. */
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Validated, typed application configuration derived from the environment. */
export interface Config {
  port: number;
  bindAddress: string;
  logLevel: LogLevel;
  telemetry: {
    enabled: boolean;
    intervalMs: number;
  };
  cloud?: {
    appId: string;
    appSecret: string;
    email: string;
    password: string;
    userHost?: string;
    adsHost?: string;
    targetDsn?: string;
  };
  lan?: {
    dsn: string;
    deviceIp: string;
    lanKey: string;
    lanKeyId: number;
    keepAlive: number;
    autoSync: number;
  };
  mqtt?: {
    brokerUrl: string;
    username?: string;
    password?: string;
    clientId: string;
    baseTopic: string;
    discoveryPrefix: string;
  };
}

/**
 * Parses + validates environment variables into a typed Config.
 * Defaults: PORT=8765, LOG_LEVEL=info. Throws a clear error on invalid input.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const { data } = result;
  let cloud: Config['cloud'];
  let lan: Config['lan'];

  if (data.AYLA_APP_ID && data.AYLA_APP_SECRET && data.AYLA_EMAIL && data.AYLA_PASSWORD) {
    cloud = {
      appId: data.AYLA_APP_ID,
      appSecret: data.AYLA_APP_SECRET,
      email: data.AYLA_EMAIL,
      password: data.AYLA_PASSWORD,
      userHost: data.AYLA_USER_HOST,
      adsHost: data.AYLA_ADS_HOST,
      targetDsn: data.AYLA_TARGET_DSN,
    };
  }

  if (data.DSN && data.DEVICE_IP && data.LAN_KEY && data.LAN_KEY_ID !== undefined) {
    lan = {
      dsn: data.DSN,
      deviceIp: data.DEVICE_IP,
      lanKey: data.LAN_KEY,
      lanKeyId: data.LAN_KEY_ID,
      keepAlive: data.LAN_KEEP_ALIVE,
      autoSync: data.LAN_AUTO_SYNC,
    };
  }

  let mqtt: Config['mqtt'];
  if (data.MQTT_BROKER_URL) {
    mqtt = {
      brokerUrl: data.MQTT_BROKER_URL,
      username: data.MQTT_USERNAME,
      password: data.MQTT_PASSWORD,
      clientId: data.MQTT_CLIENT_ID,
      baseTopic: data.MQTT_BASE_TOPIC,
      discoveryPrefix: data.HA_DISCOVERY_PREFIX,
    };
  }

  const intervalMinutes = Math.max(
    CLOUD_TELEMETRY_MIN_INTERVAL_MINUTES,
    data.CLOUD_TELEMETRY_POLL_INTERVAL_MINUTES,
  );
  const telemetry = {
    enabled: data.CLOUD_TELEMETRY_POLL_ENABLED === 'true',
    intervalMs: intervalMinutes * 60_000,
  };

  return {
    port: data.PORT,
    bindAddress: data.SERVER_BIND_ADDRESS,
    logLevel: data.LOG_LEVEL,
    telemetry,
    cloud,
    lan,
    mqtt,
  };
}
