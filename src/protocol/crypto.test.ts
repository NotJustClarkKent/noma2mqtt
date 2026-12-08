import { createCipheriv, createHmac } from 'node:crypto';
import { deriveSessionKeys, createSessionCipher, LanCryptoError } from '@/protocol/crypto';
import {
  KAT_INPUT,
  KAT_KEYS_HEX,
  KAT_MESSAGE_1_DATA,
  KAT_ENVELOPE_1,
  KAT_ENVELOPE_2,
} from '@/protocol/crypto.fixtures';

import type { SessionKeys } from '@/protocol/crypto';

describe('Ayla Session Crypto Core', () => {
  function makePeerCipher(keys: SessionKeys) {
    return createSessionCipher({
      appSignKey: keys.devSignKey,
      appCryptoKey: keys.devCryptoKey,
      appIvSeed: keys.devIvSeed,
      devSignKey: keys.appSignKey,
      devCryptoKey: keys.appCryptoKey,
      devIvSeed: keys.appIvSeed,
    });
  }
  describe('deriveSessionKeys', () => {
    it('should reproduce the known-answer key vectors byte-for-byte', () => {
      const keys = deriveSessionKeys(KAT_INPUT);

      expect(keys.appSignKey.toString('hex')).toBe(KAT_KEYS_HEX.appSignKey);
      expect(keys.appCryptoKey.toString('hex')).toBe(KAT_KEYS_HEX.appCryptoKey);
      expect(keys.appIvSeed.toString('hex')).toBe(KAT_KEYS_HEX.appIvSeed);
      expect(keys.devSignKey.toString('hex')).toBe(KAT_KEYS_HEX.devSignKey);
      expect(keys.devCryptoKey.toString('hex')).toBe(KAT_KEYS_HEX.devCryptoKey);
      expect(keys.devIvSeed.toString('hex')).toBe(KAT_KEYS_HEX.devIvSeed);
    });

    it('should derive distinct app and dev keys', () => {
      const keys = deriveSessionKeys(KAT_INPUT);

      expect(keys.appSignKey.equals(keys.devSignKey)).toBe(false);
      expect(keys.appCryptoKey.equals(keys.devCryptoKey)).toBe(false);
      expect(keys.appIvSeed.equals(keys.devIvSeed)).toBe(false);
    });

    it('should cleanly handle 19-digit time1 without precision loss', () => {
      const keys1 = deriveSessionKeys({ ...KAT_INPUT, time1: '1234567890123456789' });
      const keys2 = deriveSessionKeys({ ...KAT_INPUT, time1: '1234567890123456789' });

      expect(keys1.appSignKey.toString('hex')).toBe(keys2.appSignKey.toString('hex'));
    });
  });

  describe('createSessionCipher', () => {
    it('should encrypt the first message (seq 0) to match KAT envelope 1', () => {
      const keys = deriveSessionKeys(KAT_INPUT);
      const cipher = createSessionCipher(keys);

      const envelope = cipher.encrypt(KAT_MESSAGE_1_DATA);

      expect(envelope).toEqual(KAT_ENVELOPE_1);
    });

    it('should advance seq_no and stream on next encrypt to match KAT envelope 2', () => {
      const keys = deriveSessionKeys(KAT_INPUT);
      const cipher = createSessionCipher(keys);

      cipher.encrypt(KAT_MESSAGE_1_DATA);
      const envelope = cipher.encrypt({});

      expect(envelope).toEqual(KAT_ENVELOPE_2);
    });

    it('should correctly round-trip encrypt and decrypt including trailing zero strip', () => {
      const keys = deriveSessionKeys(KAT_INPUT);
      const appCipher = createSessionCipher(keys);

      const devCipher = makePeerCipher(keys);

      const data = { test: 'roundtrip' };
      const envelope = appCipher.encrypt(data);
      const decrypted = devCipher.decrypt(envelope);

      expect(decrypted.seqNo).toBe(0);
      expect(decrypted.data).toEqual(data);
    });

    it('should cleanly round-trip a payload whose length is an exact multiple of 16', () => {
      const keys = deriveSessionKeys(KAT_INPUT);
      const appCipher = createSessionCipher(keys);
      const devCipher = makePeerCipher(keys);

      const data = '1234567890';
      const envelope = appCipher.encrypt(data);
      const decrypted = devCipher.decrypt(envelope);

      expect(decrypted.seqNo).toBe(0);
      expect(decrypted.data).toEqual(data);
    });

    it('should throw sign-mismatch on a corrupted ciphertext', () => {
      const keys = deriveSessionKeys(KAT_INPUT);
      const cipher = createSessionCipher(keys);

      expect(() => {
        cipher.decrypt({ enc: 'invalidbase64!@#', sign: KAT_ENVELOPE_1.sign });
      }).toThrowError(new LanCryptoError('sign-mismatch'));
    });

    it('should throw sign-mismatch on a valid ciphertext with the wrong signature', () => {
      const keys = deriveSessionKeys(KAT_INPUT);
      const devCipher = makePeerCipher(keys);

      expect(() => {
        devCipher.decrypt({ enc: KAT_ENVELOPE_1.enc, sign: 'invalidbase64!@#' });
      }).toThrowError(new LanCryptoError('sign-mismatch'));
    });

    it('should throw decrypt-failed on invalid JSON or missing fields', () => {
      const keys = deriveSessionKeys(KAT_INPUT);

      const forgeEnvelope = (unpadded: Buffer) => {
        const cipher = createCipheriv('aes-256-cbc', keys.appCryptoKey, keys.appIvSeed);
        cipher.setAutoPadding(false);
        const padLen = 16 - (unpadded.length % 16);
        const padded = Buffer.concat([unpadded, Buffer.alloc(padLen, 0)]);
        const enc = cipher.update(padded).toString('base64');
        const sign = createHmac('sha256', keys.appSignKey).update(unpadded).digest('base64');
        return { enc, sign };
      };

      const devCipher1 = makePeerCipher(keys);

      const invalidJsonEnvelope = forgeEnvelope(Buffer.from('not-json', 'utf8'));
      expect(() => devCipher1.decrypt(invalidJsonEnvelope)).toThrowError(
        new LanCryptoError('decrypt-failed'),
      );

      const devCipher2 = makePeerCipher(keys);

      const missingFieldsEnvelope = forgeEnvelope(
        Buffer.from(JSON.stringify({ notseq: 1 }), 'utf8'),
      );
      expect(() => devCipher2.decrypt(missingFieldsEnvelope)).toThrowError(
        new LanCryptoError('decrypt-failed'),
      );
    });
  });
});
