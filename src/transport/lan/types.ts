import type { AylaBaseType } from '@/lib/constants';

/** Per-device LAN credentials — from the cloud `lan.json` in production, env in alpha. */
export interface LanConfig {
  /** HMAC key as raw UTF-8 bytes of the string — never base64-decoded */
  lanipKey: string;
  /** device echoes this as key_id at handshake; must match */
  lanipKeyId: number;
  /** seconds; the device's session timeout (refresh at a third of it) */
  keepAlive: number;
  /** 1 = device pushes datapoint changes unprompted */
  autoSync: number;
}

/** Supplies LAN credentials for a DSN. Env-backed now; cloud-backed eventually. */
export interface LanKeyProvider {
  getLanConfig(dsn: string): Promise<LanConfig>;
  invalidateLanConfig?(dsn: string): void;
}

/** Called with each decrypted inbound datapoint report; `data` is the raw Ayla payload. */
export type DatapointListener = (dsn: string, data: unknown) => void;

/** Shape of a semantic property/datapoint write action. */
export interface DatapointWrite {
  name: string;
  value: unknown;
  baseType: AylaBaseType;
}

/** Inbound plaintext command ACK format from the device. */
export interface CommandAck {
  id: string;
  ackStatus: number;
  ackMessage: number;
}
