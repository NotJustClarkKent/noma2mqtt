import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { LAN_PROTO, LAN_VER } from '@/lib/constants';
import { createSessionCipher, deriveSessionKeys } from '@/protocol/crypto';
import { createLanSession, LanHandshakeError } from './lan-session';

import type { LanConfig } from './types';

const noopLogger = pino({ level: 'silent' });
const dsn = 'AC000W000000000';

const testConfig: LanConfig = {
  lanipKey: 'test-lanip-key',
  lanipKeyId: 1234,
  keepAlive: 30,
  autoSync: 1,
};

const fixedRandom2 = 'random2random2r2';
const fixedTime2 = '222222222';

const validRequest = {
  key_id: 1234,
  random_1: 'random1random1r1',
  time_1: '111111111',
  proto: LAN_PROTO,
  ver: LAN_VER,
};

describe('LanSession', () => {
  it('should initialize inactive', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
    });
    expect(session.active).toBe(false);
    expect(session.serveCommandPoll()).toBeNull();
  });

  it('should reject handshake with mismatched key_id', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
    });
    expect(() => session.handleKeyExchange({ ...validRequest, key_id: 9999 })).toThrow(
      LanHandshakeError,
    );
    expect(() => session.handleKeyExchange({ ...validRequest, key_id: 9999 })).toThrow(
      'Mismatched key_id: expected 1234, got 9999',
    );
    expect(session.active).toBe(false);
  });

  it('should reject handshake with wrong proto or ver', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
    });
    expect(() => session.handleKeyExchange({ ...validRequest, proto: 2 })).toThrow(
      LanHandshakeError,
    );
    expect(() => session.handleKeyExchange({ ...validRequest, ver: 2 })).toThrow(LanHandshakeError);
  });

  it('should accept valid handshake and derive keys', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    const response = session.handleKeyExchange(validRequest);
    expect(response).toEqual({ random_2: fixedRandom2, time_2: fixedTime2 });
    expect(session.active).toBe(true);
  });

  it('should serve command poll and advance sequence number', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    session.handleKeyExchange(validRequest);

    // Build the mirrored peer cipher to decrypt the poll envelope
    // Peer keys swap the role of app and dev (which reverses random1/2, time1/2 concatenation)
    const peerKeys = deriveSessionKeys({
      lanipKey: testConfig.lanipKey,
      random1: fixedRandom2,
      random2: validRequest.random_1,
      time1: fixedTime2,
      time2: validRequest.time_1,
    });
    const peerCipher = createSessionCipher(peerKeys);

    // First poll
    const poll1 = session.serveCommandPoll();
    expect(poll1).not.toBeNull();
    expect(poll1!.hasMore).toBe(false);
    const dec1 = peerCipher.decrypt(poll1!.envelope);
    expect(dec1.seqNo).toBe(0);
    expect(dec1.data).toEqual({});

    // Second poll
    const poll2 = session.serveCommandPoll();
    expect(poll2).not.toBeNull();
    expect(poll2!.hasMore).toBe(false);
    const dec2 = peerCipher.decrypt(poll2!.envelope);
    expect(dec2.seqNo).toBe(1);
    expect(dec2.data).toEqual({});
  });

  it('should decrypt valid inbound datapoint report and gap-check seq_no', () => {
    const onDatapoint = vi.fn();
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint,
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    session.handleKeyExchange(validRequest);

    const peerKeys = deriveSessionKeys({
      lanipKey: testConfig.lanipKey,
      random1: fixedRandom2,
      random2: validRequest.random_1,
      time1: fixedTime2,
      time2: validRequest.time_1,
    });
    const peerCipher = createSessionCipher(peerKeys);

    // Report 1
    const rep1 = peerCipher.encrypt({ foo: 'bar' });
    session.handleDatapointReport(rep1);
    expect(onDatapoint).toHaveBeenCalledTimes(1);
    expect(onDatapoint).toHaveBeenCalledWith(dsn, { foo: 'bar' });
    expect(session.active).toBe(true);

    // Report 2
    const rep2 = peerCipher.encrypt({ baz: 123 });
    session.handleDatapointReport(rep2);
    expect(onDatapoint).toHaveBeenCalledTimes(2);
    expect(onDatapoint).toHaveBeenCalledWith(dsn, { baz: 123 });
    expect(session.active).toBe(true);
  });

  it('should teardown on inbound decrypt/sign failure', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    session.handleKeyExchange(validRequest);
    expect(session.active).toBe(true);

    session.handleDatapointReport({ enc: 'bad', sign: 'bad' });
    expect(session.active).toBe(false);
  });

  it('should teardown on inbound seq gap', async () => {
    // We must mock the cipher to simulate a seq gap, because in a real CBC stream,
    // skipping a message would cause a decrypt failure (CBC desync) before the seq check.
    const cryptoModule = await import('../../protocol/crypto');
    const mockCipher = {
      encrypt: vi.fn(),
      decrypt: vi
        .fn()
        .mockReturnValueOnce({ seqNo: 5, data: {} })
        .mockReturnValueOnce({ seqNo: 7, data: {} }), // Gap: expected 6, got 7
    };
    const spy = vi.spyOn(cryptoModule, 'createSessionCipher').mockReturnValue(mockCipher);

    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    session.handleKeyExchange(validRequest);

    // First report sets expected seq to 6
    session.handleDatapointReport({ enc: 'enc1', sign: 'sign1' });
    expect(session.active).toBe(true);

    // Second report returns seq 7 (gap) -> teardown
    session.handleDatapointReport({ enc: 'enc2', sign: 'sign2' });
    expect(session.active).toBe(false);

    spy.mockRestore();
  });

  it('should re-handshake and replace streams', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    session.handleKeyExchange(validRequest);

    const peerKeys1 = deriveSessionKeys({
      lanipKey: testConfig.lanipKey,
      random1: fixedRandom2,
      random2: validRequest.random_1,
      time1: fixedTime2,
      time2: validRequest.time_1,
    });
    const peerCipher1 = createSessionCipher(peerKeys1);

    const poll1 = session.serveCommandPoll();
    expect(peerCipher1.decrypt(poll1!.envelope).seqNo).toBe(0);

    const req3 = { ...validRequest, random_1: 'new-random-11111', time_1: '999999999' };
    session.handleKeyExchange(req3);

    const peerKeys3 = deriveSessionKeys({
      lanipKey: testConfig.lanipKey,
      random1: fixedRandom2,
      random2: req3.random_1,
      time1: fixedTime2,
      time2: req3.time_1,
    });
    const peerCipher3 = createSessionCipher(peerKeys3);

    // Sequence should be reset
    const poll2 = session.serveCommandPoll();
    expect(peerCipher3.decrypt(poll2!.envelope).seqNo).toBe(0);

    // Old cipher should fail
    expect(() => peerCipher1.decrypt(poll2!.envelope)).toThrow();
  });

  it('should use default generators if none provided', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
    });
    const res = session.handleKeyExchange(validRequest);
    expect(res.random_2).toHaveLength(16);
    expect(res.time_2.length).toBeGreaterThan(0);
    expect(session.active).toBe(true);
  });

  it('should rethrow non-LanCryptoError in handleDatapointReport', async () => {
    const cryptoModule = await import('../../protocol/crypto');
    const mockCipher = {
      encrypt: vi.fn(),
      decrypt: vi.fn().mockImplementation(() => {
        throw new Error('Some unexpected generic error');
      }),
    };
    const spy = vi.spyOn(cryptoModule, 'createSessionCipher').mockReturnValue(mockCipher);

    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
    });
    session.handleKeyExchange(validRequest);

    expect(() => session.handleDatapointReport({ enc: 'enc', sign: 'sign' })).toThrow(
      'Some unexpected generic error',
    );

    spy.mockRestore();
  });

  it('should handle teardown when already inactive gracefully', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
    });
    // Active is already false.
    session.teardown('just testing');
    expect(session.active).toBe(false);
  });

  it('should queue outbound commands and serve them with backpressure and survive teardown', () => {
    const session = createLanSession({
      lanConfig: testConfig,
      dsn,
      onDatapoint: vi.fn(),
      logger: noopLogger,
      generateRandom2: () => fixedRandom2,
      generateTime2: () => fixedTime2,
    });

    session.enqueueCommand({ name: 'power_prop', value: 1, baseType: 'integer' }, 'cmd12345');
    session.enqueueCommand({ name: 'night_mode', value: 0, baseType: 'integer' }, 'cmd67890');

    session.handleKeyExchange(validRequest);

    const peerKeys = deriveSessionKeys({
      lanipKey: testConfig.lanipKey,
      random1: fixedRandom2,
      random2: validRequest.random_1,
      time1: fixedTime2,
      time2: validRequest.time_1,
    });
    const peerCipher = createSessionCipher(peerKeys);

    // First command poll
    const poll1 = session.serveCommandPoll();
    expect(poll1).not.toBeNull();
    expect(poll1!.hasMore).toBe(true);
    const dec1 = peerCipher.decrypt(poll1!.envelope);
    expect(dec1.data).toEqual({
      properties: [{ property: { name: 'power_prop', value: 1, base_type: 'integer', dsn } }],
      id: 'cmd12345',
    });

    // Teardown the session mid-flight
    session.teardown('mock disconnect');
    expect(session.active).toBe(false);

    // Re-activate session with handshake
    session.handleKeyExchange(validRequest);
    const peerCipher2 = createSessionCipher(peerKeys); // Re-derived identical keys for test simplicity

    // Second command poll
    const poll2 = session.serveCommandPoll();
    expect(poll2).not.toBeNull();
    expect(poll2!.hasMore).toBe(false);
    const dec2 = peerCipher2.decrypt(poll2!.envelope);
    expect(dec2.data).toEqual({
      properties: [{ property: { name: 'night_mode', value: 0, base_type: 'integer', dsn } }],
      id: 'cmd67890',
    });

    // Third poll (empty queue)
    const poll3 = session.serveCommandPoll();
    expect(poll3).not.toBeNull();
    expect(poll3!.hasMore).toBe(false);
    const dec3 = peerCipher2.decrypt(poll3!.envelope);
    expect(dec3.data).toEqual({});
  });
});
