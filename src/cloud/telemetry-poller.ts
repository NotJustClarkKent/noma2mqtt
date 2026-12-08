import { fetchDeviceProperties } from '@/cloud/property-snapshot';

import type { CloudClient } from './cloud-client';
import type { Coordinator } from '@/coordinator/coordinator';
import type { Logger } from 'pino';

export interface TelemetryPollerOptions {
  cloudClient: CloudClient;
  coordinator: Pick<Coordinator, 'applyCloudTelemetry'>;
  dsns: string[];
  intervalMs: number;
  logger: Logger;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
}

export interface TelemetryPoller {
  start(): void;
  stop(): void;
}

/** Creates a periodic cloud telemetry poller for tracking LAN-excluded sensors. */
export function createTelemetryPoller(options: TelemetryPollerOptions): TelemetryPoller {
  const {
    cloudClient,
    coordinator,
    dsns,
    intervalMs,
    logger,
    setInterval = globalThis.setInterval,
    clearInterval = globalThis.clearInterval,
  } = options;

  let intervalId: ReturnType<typeof setInterval> | null = null;

  async function pollOnce(): Promise<void> {
    logger.debug({ count: dsns.length }, 'Starting telemetry poll cycle');
    for (const dsn of dsns) {
      try {
        const snapshot = await fetchDeviceProperties(cloudClient, dsn);
        coordinator.applyCloudTelemetry(dsn, snapshot);
        logger.debug({ dsn }, 'Successfully polled cloud telemetry');
      } catch (err) {
        logger.warn(
          { dsn, err: err instanceof Error ? err.message : String(err) },
          'Failed to poll telemetry for device',
        );
      }
    }
  }

  return {
    start(): void {
      if (intervalId !== null) {
        return;
      }
      logger.info({ intervalMs }, 'Starting cloud telemetry poller');
      intervalId = setInterval(pollOnce, intervalMs);
    },

    stop(): void {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
        logger.info('Stopped cloud telemetry poller');
      }
    },
  };
}
