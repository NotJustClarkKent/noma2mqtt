/**
 * Tests for DeviceLanState.
 */
import { describe, it, expect } from 'vitest';
import {
  LAN_STATE_REGISTERING,
  LAN_STATE_AWAITING_HANDSHAKE,
  LAN_STATE_ACTIVE,
  LAN_STATE_LAN_FAILED,
  LAN_STATE_OFFLINE_ON_LAN,
} from '../../lib/constants.js';
import { DeviceLanState } from './device-lan-state.js';

describe('DeviceLanState', () => {
  it('should initialize to Registering', () => {
    const state = new DeviceLanState();
    expect(state.state).toBe(LAN_STATE_REGISTERING);
    expect(state.availableOnLan()).toBe(false);
  });

  it('should transition Registering -> AwaitingHandshake on localRegAccepted', () => {
    const state = new DeviceLanState();
    state.localRegAccepted();
    expect(state.state).toBe(LAN_STATE_AWAITING_HANDSHAKE);
  });

  it('should transition AwaitingHandshake -> Active on handshakeSuccess', () => {
    const state = new DeviceLanState();
    state.localRegAccepted(); // -> AwaitingHandshake
    state.handshakeSuccess(); // -> Active
    expect(state.state).toBe(LAN_STATE_ACTIVE);
    expect(state.availableOnLan()).toBe(true);
    expect(state.consecutiveFailures).toBe(0);
    expect(state.lastActiveTime).toBeGreaterThan(0);
  });

  it('should stay Active on re-handshake (handshakeSuccess from Active)', () => {
    const state = new DeviceLanState();
    state.localRegAccepted();
    state.handshakeSuccess(); // -> Active
    const oldTime = Date.now() - 1000;
    state.lastActiveTime = oldTime;

    state.handshakeSuccess();
    expect(state.state).toBe(LAN_STATE_ACTIVE);
    expect(state.lastActiveTime).toBeGreaterThan(oldTime);
  });

  it('should transition Active -> AwaitingHandshake on sessionError', () => {
    const state = new DeviceLanState();
    state.localRegAccepted();
    state.handshakeSuccess(); // -> Active
    state.sessionError();
    expect(state.state).toBe(LAN_STATE_AWAITING_HANDSHAKE);
    expect(state.availableOnLan()).toBe(false);
  });

  it('should transition to LanFailed on persistentFailure', () => {
    const state = new DeviceLanState();
    state.persistentFailure();
    expect(state.state).toBe(LAN_STATE_LAN_FAILED);
  });

  it('should transition to OfflineOnLan on offline', () => {
    const state = new DeviceLanState();
    state.offline();
    expect(state.state).toBe(LAN_STATE_OFFLINE_ON_LAN);
  });

  it('should transition OfflineOnLan -> Registering on retryRegistration', () => {
    const state = new DeviceLanState();
    state.offline();
    state.retryRegistration();
    expect(state.state).toBe(LAN_STATE_REGISTERING);
  });

  it('should increment consecutive failures', () => {
    const state = new DeviceLanState();
    expect(state.recordFailure()).toBe(1);
    expect(state.consecutiveFailures).toBe(1);
    expect(state.recordFailure()).toBe(2);
  });

  it('ignores localRegAccepted when in invalid states', () => {
    const state = new DeviceLanState();
    state.localRegAccepted();
    state.handshakeSuccess(); // state is now Active
    state.localRegAccepted(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_ACTIVE);

    state.persistentFailure(); // state is now LanFailed
    state.localRegAccepted(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_LAN_FAILED);
  });

  it('ignores handshakeSuccess when in invalid states', () => {
    const state = new DeviceLanState(); // state is Registering
    state.handshakeSuccess(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_REGISTERING);

    state.offline(); // state is OfflineOnLan
    state.handshakeSuccess(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_OFFLINE_ON_LAN);
  });

  it('ignores retryRegistration when in invalid states', () => {
    const state = new DeviceLanState(); // Registering
    state.retryRegistration(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_REGISTERING);

    state.localRegAccepted(); // AwaitingHandshake
    state.retryRegistration(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_AWAITING_HANDSHAKE);

    state.handshakeSuccess(); // Active
    state.retryRegistration(); // Should be ignored
    expect(state.state).toBe(LAN_STATE_ACTIVE);
  });
});
