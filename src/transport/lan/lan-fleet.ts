import {
  LAN_CONSECUTIVE_FAILURES_THRESHOLD,
  LAN_STATE_OFFLINE_ON_LAN,
  LAN_OFFLINE_RETRY_INTERVAL,
  LAN_DISCOVERY_REFRESH_DEBOUNCE,
} from '@/lib/constants';
import { DeviceLanState } from './device-lan-state';
import { createLanTransport } from './lan-transport';

import type { LanFleetApi, LanTransportApi } from './lan-routes';
import type { LanTransport, LanTransportOptions } from './lan-transport';
import type { DatapointListener, LanKeyProvider, CommandAck } from './types';
import type { Logger } from 'pino';

export interface LanFleetOptions {
  devices: Array<{ dsn: string; lanIp: string }>;
  provider: LanKeyProvider;
  listenPort: number;
  onDatapoint: DatapointListener;
  onDeviceStateChange?: (dsn: string, state: DeviceLanState) => void;
  onCommandAck?: (dsn: string, ack: CommandAck) => void;
  logger: Logger;
  detectLanIp?: (deviceIp: string) => Promise<string>;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
  setTimeout?: typeof setTimeout;
  clearTimeout?: typeof clearTimeout;
}

export interface LanFleet extends LanFleetApi {
  start(): Promise<void>;
  stop(): Promise<void>;
  stateForDsn(dsn: string): DeviceLanState;
}

export function createLanFleet(options: LanFleetOptions): LanFleet {
  const {
    devices,
    provider,
    listenPort,
    onDatapoint,
    onDeviceStateChange,
    onCommandAck,
    logger,
    detectLanIp,
  } = options;
  const setInt = options.setInterval || globalThis.setInterval;
  const clrInt = options.clearInterval || globalThis.clearInterval;
  const setT = options.setTimeout || globalThis.setTimeout;

  const transports = new Map<string, LanTransport>();
  const states = new Map<string, DeviceLanState>();
  const dsnToIp = new Map<string, string>();
  const ipToDsn = new Map<string, string>();

  for (const { dsn, lanIp } of devices) {
    dsnToIp.set(dsn, lanIp);
    ipToDsn.set(lanIp, dsn);
    states.set(dsn, new DeviceLanState());
  }

  let discoveryRefreshTimeout: ReturnType<typeof setT> | null = null;

  async function bringUpDevice(dsn: string): Promise<void> {
    const deviceIp = dsnToIp.get(dsn);
    if (!deviceIp) return;

    const state = states.get(dsn)!;
    const transportOptions: LanTransportOptions = {
      dsn,
      deviceIp,
      listenPort,
      provider,
      onDatapoint,
      onCommandAck,
      logger: logger.child({ dsn }),
      detectLanIp,
      setInterval: setInt,
      clearInterval: clrInt,
    };

    const transport = createLanTransport(transportOptions);
    transports.set(dsn, transport);

    try {
      await transport.start();
      state.localRegAccepted();
      onDeviceStateChange?.(dsn, state);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn({ dsn, err: message }, 'Failed to bring up LAN transport (Offline on LAN)');
      state.offline();
      onDeviceStateChange?.(dsn, state);
      setT(() => {
        if (transports.get(dsn) === transport && state.state === LAN_STATE_OFFLINE_ON_LAN) {
          state.retryRegistration();
          onDeviceStateChange?.(dsn, state);
          bringUpDevice(dsn).catch(() => {});
        }
      }, LAN_OFFLINE_RETRY_INTERVAL);
    }
  }

  async function triggerRecovery(dsn: string): Promise<void> {
    logger.info({ dsn }, 'Triggering LAN key invalidate and refetch due to persistent failure');
    const transport = transports.get(dsn);
    if (transport) {
      transport.stop();
      transports.delete(dsn);
    }

    if (typeof provider.invalidateLanConfig === 'function') {
      provider.invalidateLanConfig(dsn);
    }

    await bringUpDevice(dsn);
  }

  const fleet: LanFleet = {
    async start() {
      logger.info('Starting LAN fleet');
      const promises = Array.from(dsnToIp.keys()).map((dsn) => bringUpDevice(dsn));
      await Promise.allSettled(promises);
    },

    async stop() {
      logger.info('Stopping LAN fleet');
      for (const transport of transports.values()) {
        transport.stop();
      }
      transports.clear();
      if (discoveryRefreshTimeout) {
        const clearer = options.clearTimeout || globalThis.clearTimeout;
        clearer(discoveryRefreshTimeout);
        discoveryRefreshTimeout = null;
      }
    },

    dsnForIp(sourceIp: string) {
      // Node dual-stack sockets report IPv4 peers as "::ffff:x.x.x.x"; strip the prefix.
      const normalized = sourceIp.startsWith('::ffff:') ? sourceIp.slice(7) : sourceIp;
      return ipToDsn.get(normalized) || null;
    },

    sessionForDsn(dsn: string): LanTransportApi | null {
      const transport = transports.get(dsn);
      const state = states.get(dsn);
      if (!transport || !state) return null;

      return {
        handleKeyExchange(req) {
          try {
            const res = transport.handleKeyExchange(req);
            state.handshakeSuccess();
            onDeviceStateChange?.(dsn, state);
            return res;
          } catch (err) {
            state.sessionError();
            onDeviceStateChange?.(dsn, state);
            // Note: We only record handshake failures (key_id/proto/ver mismatch).
            // Decrypt/sign failures across re-handshakes tear down the session silently,
            // which prevents a lan_key rotation with the same key_id from triggering refetch.
            // This is a known limitation of the current signal surface.
            if (state.recordFailure() >= LAN_CONSECUTIVE_FAILURES_THRESHOLD) {
              state.persistentFailure();
              onDeviceStateChange?.(dsn, state);
              triggerRecovery(dsn).catch((error) =>
                logger.error({ dsn, err: error }, 'Recovery failed'),
              );
            }
            throw err;
          }
        },
        serveCommandPoll() {
          return transport.serveCommandPoll();
        },
        handleDatapointReport(env) {
          transport.handleDatapointReport(env);
        },
        enqueueCommand(write, id) {
          transport.enqueueCommand(write, id);
        },
        handleCommandAck(ack) {
          transport.handleCommandAck(ack);
        },
      };
    },

    triggerDiscoveryRefresh() {
      if (discoveryRefreshTimeout) return;
      logger.info('Triggering debounced discovery refresh due to unknown IP');
      discoveryRefreshTimeout = setT(() => {
        discoveryRefreshTimeout = null;
        logger.debug('Discovery refresh seam triggered');
      }, LAN_DISCOVERY_REFRESH_DEBOUNCE);
    },

    stateForDsn(dsn: string) {
      let state = states.get(dsn);
      if (!state) {
        state = new DeviceLanState();
        states.set(dsn, state);
      }
      return state;
    },
  };

  return fleet;
}
