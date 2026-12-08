import { createCipheriv, createDecipheriv, createHmac, timingSafeEqual } from 'node:crypto';

/** Inputs to session key derivation — the random and time values exchanged during the handshake. */
export interface KeyExchangeInput {
  lanipKey: string;
  random1: string;
  random2: string;
  time1: string;
  time2: string;
}

/** The six AES/HMAC session keys: three for the outgoing (app) direction, three for the inbound (dev) one. */
export interface SessionKeys {
  appSignKey: Buffer;
  appCryptoKey: Buffer;
  appIvSeed: Buffer;
  devSignKey: Buffer;
  devCryptoKey: Buffer;
  devIvSeed: Buffer;
}

/** The on-wire `{enc,sign}` message, used in both directions. */
export interface Envelope {
  enc: string;
  sign: string;
}

/** A decrypted inbound message: the per-session counter and its JSON `data`. */
export interface DecryptedMessage {
  seqNo: number;
  data: unknown;
}

/** A stateful per-session cipher pair: one continuous CBC stream per direction. */
export interface SessionCipher {
  /** Encrypts + signs one outgoing message, advancing the outgoing stream and seq_no. */
  encrypt(data: unknown): Envelope;
  /** Decrypts + verifies one inbound message; throws LanCryptoError on mismatch/desync. */
  decrypt(envelope: Envelope): DecryptedMessage;
}

/** Why a decrypt failed — lets the session layer decide whether to re-handshake. */
export type LanCryptoFailure = 'sign-mismatch' | 'decrypt-failed';

/** Error thrown when LAN crypto operations fail (e.g. padding, MAC verification). */
export class LanCryptoError extends Error {
  constructor(public readonly reason: LanCryptoFailure) {
    super(`LAN crypto failure: ${reason}`);
    this.name = 'LanCryptoError';
  }
}

/** Computes HMAC(K, HMAC(K, M) || M) */
function deriveKey(key: Buffer, message: string): Buffer {
  const inner = createHmac('sha256', key).update(message, 'utf8').digest();
  return createHmac('sha256', key)
    .update(Buffer.concat([inner, Buffer.from(message, 'utf8')]))
    .digest();
}

/** Derives the six AES/HMAC session keys from the handshake values. */
export function deriveSessionKeys(input: KeyExchangeInput): SessionKeys {
  const key = Buffer.from(input.lanipKey, 'utf8');

  const appBase = `${input.random1}${input.random2}${input.time1}${input.time2}`;
  // The inbound (dev) keys reverse the concatenation order used for the outgoing (app) keys.
  const devBase = `${input.random2}${input.random1}${input.time2}${input.time1}`;

  const appSignKey = deriveKey(key, `${appBase}0`);
  const appCryptoKey = deriveKey(key, `${appBase}1`);
  const appIvSeed = deriveKey(key, `${appBase}2`).subarray(0, 16);

  const devSignKey = deriveKey(key, `${devBase}0`);
  const devCryptoKey = deriveKey(key, `${devBase}1`);
  const devIvSeed = deriveKey(key, `${devBase}2`).subarray(0, 16);

  return {
    appSignKey,
    appCryptoKey,
    appIvSeed,
    devSignKey,
    devCryptoKey,
    devIvSeed,
  };
}

/** Creates the stateful per-session cipher pair — one continuous CBC stream per direction. */
export function createSessionCipher(keys: SessionKeys): SessionCipher {
  // One continuous CBC stream per direction: create the cipher once and never call .final(),
  // or the IV chain (last ciphertext block carries into the next message) desyncs.
  const cipher = createCipheriv('aes-256-cbc', keys.appCryptoKey, keys.appIvSeed);
  cipher.setAutoPadding(false);

  const decipher = createDecipheriv('aes-256-cbc', keys.devCryptoKey, keys.devIvSeed);
  decipher.setAutoPadding(false);

  let seqNo = 0;

  return {
    encrypt(data: unknown): Envelope {
      const payload = { seq_no: seqNo, data };
      seqNo += 1;

      const unpadded = Buffer.from(JSON.stringify(payload), 'utf8');

      // Zero-pad to a 16-byte boundary with a guaranteed >=1 trailing zero byte (stripped on decrypt).
      const padLen = 16 - (unpadded.length % 16);
      const padded = Buffer.concat([unpadded, Buffer.alloc(padLen, 0)]);

      const enc = cipher.update(padded).toString('base64');
      // Sign over the unpadded plaintext, not the padded ciphertext input.
      const sign = createHmac('sha256', keys.appSignKey).update(unpadded).digest('base64');

      return { enc, sign };
    },

    decrypt(envelope: Envelope): DecryptedMessage {
      const padded = decipher.update(Buffer.from(envelope.enc, 'base64'));

      let end = padded.length;
      while (end > 0 && padded[end - 1] === 0) {
        end -= 1;
      }
      const unpadded = padded.subarray(0, end);

      // Verify the signature against the unpadded plaintext.
      const expectedSign = createHmac('sha256', keys.devSignKey).update(unpadded).digest();
      const actualSign = Buffer.from(envelope.sign, 'base64');

      if (expectedSign.length !== actualSign.length || !timingSafeEqual(expectedSign, actualSign)) {
        throw new LanCryptoError('sign-mismatch');
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(unpadded.toString('utf8'));
      } catch {
        throw new LanCryptoError('decrypt-failed');
      }

      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        !('seq_no' in parsed) ||
        !('data' in parsed)
      ) {
        throw new LanCryptoError('decrypt-failed');
      }

      return {
        seqNo: Number(parsed.seq_no),
        data: parsed.data,
      };
    },
  };
}
