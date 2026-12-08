/**
 * Per-DSN LAN state machine.
 */
import {
  LAN_STATE_ACTIVE,
  LAN_STATE_AWAITING_HANDSHAKE,
  LAN_STATE_LAN_FAILED,
  LAN_STATE_OFFLINE_ON_LAN,
  LAN_STATE_REGISTERING,
} from '@/lib/constants';

export type LanState =
  | typeof LAN_STATE_REGISTERING
  | typeof LAN_STATE_AWAITING_HANDSHAKE
  | typeof LAN_STATE_ACTIVE
  | typeof LAN_STATE_LAN_FAILED
  | typeof LAN_STATE_OFFLINE_ON_LAN;

export class DeviceLanState {
  #state: LanState = LAN_STATE_REGISTERING;
  #consecutiveFailures = 0;
  public lastActiveTime = 0;

  get state(): LanState {
    return this.#state;
  }

  get consecutiveFailures(): number {
    return this.#consecutiveFailures;
  }

  /** Transitions to AwaitingHandshake after successful local registration. */
  public localRegAccepted(): void {
    if (this.#state === LAN_STATE_REGISTERING || this.#state === LAN_STATE_OFFLINE_ON_LAN) {
      this.#state = LAN_STATE_AWAITING_HANDSHAKE;
    }
  }

  /** Transitions to Active after a successful session handshake. */
  public handshakeSuccess(): void {
    if (this.#state === LAN_STATE_AWAITING_HANDSHAKE || this.#state === LAN_STATE_ACTIVE) {
      this.#state = LAN_STATE_ACTIVE;
      this.#consecutiveFailures = 0;
      this.lastActiveTime = Date.now();
    }
  }

  /** Records a session-level error. */
  public sessionError(): void {
    if (this.#state === LAN_STATE_ACTIVE) {
      this.#state = LAN_STATE_AWAITING_HANDSHAKE;
    }
  }

  /** Marks the device as persistently failing on LAN. */
  public persistentFailure(): void {
    this.#state = LAN_STATE_LAN_FAILED;
  }

  /** Marks the device as offline on LAN. */
  public offline(): void {
    this.#state = LAN_STATE_OFFLINE_ON_LAN;
  }

  /** Returns true if the device is currently accessible over LAN. */
  public availableOnLan(): boolean {
    return this.#state === LAN_STATE_ACTIVE;
  }

  /** Resets state to Registering for a retry attempt. */
  public retryRegistration(): void {
    if (this.#state === LAN_STATE_OFFLINE_ON_LAN || this.#state === LAN_STATE_LAN_FAILED) {
      this.#state = LAN_STATE_REGISTERING;
      this.#consecutiveFailures = 0;
    }
  }

  /** Increments the failure counter and returns the new count. */
  public recordFailure(): number {
    this.#consecutiveFailures += 1;
    return this.#consecutiveFailures;
  }
}
