import { createSocket } from 'node:dgram';
import { LAN_KEEP_ALIVE_DIVISOR } from '@/lib/constants';
import { registerController, sendKeepAlive } from './lan-registration';
import { createLanSession, type LanSession } from './lan-session';

import type { LanTransportApi } from './lan-routes';
import type { KeyExchangeRequest, KeyExchangeResponse } from './lan-session';
import type { DatapointListener, LanKeyProvider, DatapointWrite, CommandAck } from './types';
import type { Envelope } from '@/protocol/crypto';
import type { Logger } from 'pino';

export interface LanTransportOptions {
  dsn: string;
  deviceIp: string;
  listenPort: number;
  provider: LanKeyProvider;
  onDatapoint: DatapointListener;
  onCommandAck?: (dsn: string, ack: CommandAck) => void;
  logger: Logger;

  detectLanIp?: (deviceIp: string) => Promise<string>;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

export interface LanTransport extends LanTransportApi {
  start(): Promise<void>;
  stop(): void;
}

/** Default implementation for detectLanIp. Opens a UDP socket to the device IP to discover the outbound interface IP. */
async function defaultDetectLanIp(deviceIp: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const sock = createSocket('udp4');
    sock.connect(80, deviceIp, () => {
      const addr = sock.address();
      sock.close();
      if (addr.address === '0.0.0.0' || addr.address === '127.0.0.1') {
        reject(new Error(`Failed to detect valid LAN IP, got ${addr.address}`));
      } else {
        resolve(addr.address);
      }
    });
    sock.on('error', (err) => {
      sock.close();
      reject(err);
    });
  });
}

export function createLanTransport(options: LanTransportOptions): LanTransport {
  const {
    dsn,
    deviceIp,
    listenPort,
    provider,
    onDatapoint,
    onCommandAck,
    logger,
    detectLanIp = defaultDetectLanIp,
    setInterval = globalThis.setInterval,
    clearInterval = globalThis.clearInterval,
  } = options;

  let session: LanSession | null = null;
  let keepAliveIntervalId: ReturnType<typeof setInterval> | null = null;
  let advertiseIp: string | null = null;

  /**
   * Sends a PUT local_reg to the device with the given notify value.
   * Used both for periodic keep-alives and for on-demand command nudges.
   */
  function sendNotify(notify: number): Promise<void> {
    if (advertiseIp === null) {
      logger.debug({ dsn }, 'Skipping sendNotify/nudge: advertiseIp not yet resolved');
      return Promise.resolve();
    }
    return sendKeepAlive({
      deviceIp,
      advertiseIp,
      listenPort,
      notify,
    });
  }

  return {
    async start(): Promise<void> {
      logger.info({ dsn, deviceIp }, 'Starting LAN transport');
      const lanConfig = await provider.getLanConfig(dsn);

      session = createLanSession({
        lanConfig,
        dsn,
        onDatapoint,
        logger,
      });

      advertiseIp = await detectLanIp(deviceIp);
      logger.debug({ dsn, advertiseIp }, 'Detected LAN IP');

      await registerController({
        dsn,
        deviceIp,
        advertiseIp,
        listenPort,
        notify: 1,
      });

      const intervalMs = (lanConfig.keepAlive * 1000) / LAN_KEEP_ALIVE_DIVISOR;
      logger.debug({ dsn, intervalMs }, 'Starting keep-alive interval');

      keepAliveIntervalId = setInterval(() => {
        const notify = session?.hasPendingCommands() ? 1 : 0;
        sendNotify(notify).catch((err) => {
          logger.warn({ dsn, err: err.message }, 'Failed to send keep-alive');
        });
      }, intervalMs);
    },

    stop(): void {
      logger.info({ dsn }, 'Stopping LAN transport');
      if (keepAliveIntervalId !== null) {
        clearInterval(keepAliveIntervalId);
        keepAliveIntervalId = null;
      }
      if (session) {
        session.teardown('transport stop');
        session = null;
      }
    },

    handleKeyExchange(request: KeyExchangeRequest): KeyExchangeResponse {
      if (!session) {
        throw new Error('Transport not started');
      }
      return session.handleKeyExchange(request);
    },

    serveCommandPoll(): { envelope: Envelope; hasMore: boolean } | null {
      if (!session) {
        return null;
      }
      return session.serveCommandPoll();
    },

    handleDatapointReport(envelope: Envelope): void {
      if (!session) {
        return;
      }
      session.handleDatapointReport(envelope);
    },

    enqueueCommand(write: DatapointWrite, id?: string): void {
      if (!session) {
        throw new Error('Transport not started');
      }
      session.enqueueCommand(write, id);

      // Immediately nudge the device with notify=1 so it polls commands.json right away,
      // rather than waiting for the next scheduled keep-alive cycle.
      sendNotify(1).catch((err) => {
        logger.warn({ dsn, err: err.message }, 'Failed to send command nudge');
      });
    },

    handleCommandAck(ack: CommandAck): void {
      logger.debug({ dsn, ack }, 'Handling command ACK on transport');
      onCommandAck?.(dsn, ack);
    },
  };
}
