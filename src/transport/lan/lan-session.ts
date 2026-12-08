import { randomBytes } from 'node:crypto';
import { LAN_PROTO, LAN_RANDOM_ALPHABET, LAN_RANDOM_LENGTH, LAN_VER } from '@/lib/constants';
import {
  createSessionCipher,
  deriveSessionKeys,
  LanCryptoError,
  type Envelope,
  type SessionCipher,
} from '@/protocol/crypto';

import type { DatapointListener, LanConfig, DatapointWrite } from './types';
import type { Logger } from 'pino';

/** Error thrown when a key_exchange request is invalid. */
export class LanHandshakeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LanHandshakeError';
  }
}

/** The body of an inbound key_exchange request. time1 must be an exact decimal string. */
export interface KeyExchangeRequest {
  key_id: number;
  random_1: string;
  time_1: string;
  proto: number;
  ver: number;
}

/** The body of the key_exchange response. time_2 must be serialized as a bare integer literal. */
export interface KeyExchangeResponse {
  random_2: string;
  time_2: string;
}

export interface LanSessionOptions {
  lanConfig: LanConfig;
  dsn: string;
  onDatapoint: DatapointListener;
  logger: Logger;
  /** Generates time_2 — injected for determinism in tests; default is the real generator. */
  generateTime2?: () => string;
  /** Generates random_2 — injected for tests; default uses crypto random over the alphabet. */
  generateRandom2?: () => string;
}

export interface LanSession {
  readonly active: boolean;
  /** Handles an inbound key_exchange: validates, derives keys, (re)starts the streams. */
  handleKeyExchange(request: KeyExchangeRequest): KeyExchangeResponse;
  /** Produces the envelope to serve on a commands.json poll, with a flag indicating if more remain. */
  serveCommandPoll(): { envelope: Envelope; hasMore: boolean } | null;
  /** Enqueues an outbound property write command to be polled by the device. */
  enqueueCommand(write: DatapointWrite, id?: string): void;
  /** Returns true if there are commands waiting to be polled by the device. */
  hasPendingCommands(): boolean;
  /** Handles an inbound datapoint report: decrypt, verify, gap-check, emit. */
  handleDatapointReport(envelope: Envelope): void;
  /** Drops the session (seq gap / decrypt failure); next key_exchange re-establishes it. */
  teardown(reason: string): void;
}

/** Generates a default time_2 value using the current timestamp. */
function defaultGenerateTime2(): string {
  // time_2 is an arbitrary 64-bit int we generate. Within JS safe range is fine.
  return Date.now().toString(10);
}

/** Generates a default random_2 cryptographically secure random string. */
function defaultGenerateRandom2(): string {
  const bytes = randomBytes(LAN_RANDOM_LENGTH);
  let result = '';
  for (let idx = 0; idx < bytes.length; idx++) {
    result += LAN_RANDOM_ALPHABET[bytes[idx]! % LAN_RANDOM_ALPHABET.length];
  }
  return result;
}

/** Creates a pure LanSession with no IO, timers, or sockets. */
export function createLanSession(options: LanSessionOptions): LanSession {
  const {
    lanConfig,
    dsn,
    onDatapoint,
    logger,
    generateTime2 = defaultGenerateTime2,
    generateRandom2 = defaultGenerateRandom2,
  } = options;

  let cipher: SessionCipher | null = null;
  let active = false;
  // inbound seq_no starts undefined until we observe the first valid message.
  let expectedInboundSeq: number | undefined;
  const pendingCommands: Array<{
    properties: Array<{
      property: {
        name: string;
        value: unknown;
        base_type: string;
        dsn: string;
      };
    }>;
    id?: string;
  }> = [];

  return {
    get active() {
      return active;
    },

    enqueueCommand(write: DatapointWrite, id?: string): void {
      const property = {
        name: write.name,
        value: write.value,
        base_type: write.baseType,
        dsn,
      };
      const command: {
        properties: Array<{
          property: {
            name: string;
            value: unknown;
            base_type: string;
            dsn: string;
          };
        }>;
        id?: string;
      } = {
        properties: [{ property }],
      };
      if (id !== undefined) {
        command.id = id;
      }
      pendingCommands.push(command);
      logger.debug({ dsn, name: write.name, id }, 'Enqueued LAN command');
    },

    hasPendingCommands(): boolean {
      return pendingCommands.length > 0;
    },

    handleKeyExchange(request: KeyExchangeRequest): KeyExchangeResponse {
      if (request.key_id !== lanConfig.lanipKeyId) {
        throw new LanHandshakeError(
          `Mismatched key_id: expected ${lanConfig.lanipKeyId}, got ${request.key_id}`,
        );
      }
      if (request.proto !== LAN_PROTO) {
        throw new LanHandshakeError(
          `Mismatched proto: expected ${LAN_PROTO}, got ${request.proto}`,
        );
      }
      if (request.ver !== LAN_VER) {
        throw new LanHandshakeError(`Mismatched ver: expected ${LAN_VER}, got ${request.ver}`);
      }

      const random2 = generateRandom2();
      const time2 = generateTime2();

      const keys = deriveSessionKeys({
        lanipKey: lanConfig.lanipKey,
        random1: request.random_1,
        random2,
        time1: request.time_1,
        time2,
      });

      // Re-handshake is normal flow. Build a fresh cipher, replacing the old one.
      cipher = createSessionCipher(keys);
      active = true;
      expectedInboundSeq = undefined;

      logger.info({ dsn }, 'LAN session active (keys derived)');

      return {
        random_2: random2,
        time_2: time2,
      };
    },

    serveCommandPoll(): { envelope: Envelope; hasMore: boolean } | null {
      if (!active || !cipher) {
        return null;
      }
      const command = pendingCommands.shift();
      const hasMore = pendingCommands.length > 0;
      const envelope = cipher.encrypt(command ?? {});
      return { envelope, hasMore };
    },

    handleDatapointReport(envelope: Envelope): void {
      if (!active || !cipher) {
        logger.debug({ dsn }, 'Ignored inbound datapoint report: session inactive');
        return; // Wait for the next key_exchange.
      }

      let decrypted;
      try {
        decrypted = cipher.decrypt(envelope);
      } catch (error) {
        if (error instanceof LanCryptoError) {
          this.teardown(error.reason);
          return;
        }
        throw error;
      }

      if (expectedInboundSeq !== undefined) {
        if (decrypted.seqNo !== expectedInboundSeq) {
          this.teardown(`inbound seq gap: expected ${expectedInboundSeq}, got ${decrypted.seqNo}`);
          return;
        }
      }

      expectedInboundSeq = decrypted.seqNo + 1;
      onDatapoint(dsn, decrypted.data);
    },

    teardown(reason: string): void {
      if (active) {
        logger.warn({ dsn, reason }, 'Tearing down LAN session');
        active = false;
        cipher = null;
        expectedInboundSeq = undefined;
      }
    },
  };
}
