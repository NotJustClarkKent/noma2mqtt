import { serve } from '@hono/node-server';
import { createCloudClient } from '@/cloud/cloud-client';
import { listDevices, onlineDevices } from '@/cloud/device-discovery';
import { createCloudLanKeyProvider } from '@/cloud/lan-key-provider';
import { fetchDeviceProperties } from '@/cloud/property-snapshot';
import { createTelemetryPoller } from '@/cloud/telemetry-poller';
import { loadConfig } from '@/config/config';
import { createCoordinator, type Coordinator } from '@/coordinator/coordinator';
import { buildApp } from '@/http/server';
import { MQTT_PAYLOAD_OFFLINE, MQTT_BRIDGE_AVAILABILITY_TOPIC } from '@/lib/constants';
import { createLogger } from '@/lib/logger';
import { createMqttClient } from '@/mqtt/mqtt-client';
import { findProfile } from '@/profile/registry';
import { createLanFleet, type LanFleet } from '@/transport/lan/lan-fleet';
import { StaticLanKeyProvider } from '@/transport/lan/static-key-provider';
import { TransportSelector } from '@/transport/transport-selector';
import packageJson from '../package.json' with { type: 'json' };

import type { CloudClient } from '@/cloud/cloud-client';
import type { TelemetryPoller } from '@/cloud/telemetry-poller';
import type { Config } from '@/config/config';
import type { ServerType } from '@hono/node-server';
import type { Logger } from 'pino';

interface ShutdownOptions {
  server: ServerType;
  logger: Logger;
  fleet?: LanFleet;
  cloudClient?: CloudClient;
  coordinator?: Coordinator;
  telemetryPoller?: TelemetryPoller;
}

/** Adds SIGTERM/SIGINT handlers that close the server and flush logs before exit. */
function handleShutdown(options: ShutdownOptions): void {
  const { server, logger, fleet, cloudClient, coordinator, telemetryPoller } = options;

  const shutdown = async (signal: NodeJS.Signals) => {
    logger.info({ signal }, 'shutting down');
    if (telemetryPoller) {
      telemetryPoller.stop();
    }
    if (coordinator) {
      await coordinator.stop();
    }
    if (fleet) {
      await fleet.stop();
    }
    if (cloudClient) {
      await cloudClient.stop();
    }
    server.close(() => {
      logger.flush();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

/** Loads a local .env into process.env when present; a missing file is a no-op. */
function loadLocalEnv(): void {
  try {
    process.loadEnvFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
}

/** Boots the service: config -> logger -> app -> serve, with graceful shutdown. */
export async function main(): Promise<void> {
  loadLocalEnv();

  let config: Config;
  try {
    config = loadConfig();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }

  const logger = createLogger({
    pretty: process.env.NODE_ENV !== 'production',
    logLevel: config.logLevel,
  });

  logger.info({ version: packageJson.version }, 'starting noma2mqtt');

  let fleet: LanFleet | undefined;
  let cloudClient: CloudClient | undefined;
  let coordinator: Coordinator | undefined;

  const devicesToManage: Array<{
    dsn: string;
    model: string;
    oemModel: string;
    name: string;
    lanIp?: string;
  }> = [];

  if (config.cloud) {
    cloudClient = createCloudClient({
      credentials: {
        appId: config.cloud.appId,
        appSecret: config.cloud.appSecret,
        email: config.cloud.email,
        password: config.cloud.password,
      },
      userHost: config.cloud.userHost,
      adsHost: config.cloud.adsHost,
      logger,
    });

    try {
      const allDevices = await listDevices(cloudClient);
      const online = onlineDevices(allDevices);
      const targetDevices = config.cloud.targetDsn
        ? online.filter((device) => device.dsn === config.cloud!.targetDsn)
        : online;

      const devicesWithLan = targetDevices.filter((device) => device.lanIp);
      for (const device of devicesWithLan) {
        devicesToManage.push({
          dsn: device.dsn,
          model: device.model,
          oemModel: device.oemModel,
          name: device.name,
          lanIp: device.lanIp!,
        });
      }

      if (devicesWithLan.length === 0) {
        logger.warn('Cloud mode enabled, but no target devices with LAN IPs were found Online.');
      }
    } catch (err) {
      logger.error({ err }, 'Failed to initialize cloud discovery');
    }
  } else if (config.lan) {
    devicesToManage.push({
      dsn: config.lan.dsn,
      model: 'unknown',
      oemModel: 'unknown',
      name: 'Static LAN Device',
      lanIp: config.lan.deviceIp,
    });
  }

  let selector: TransportSelector | undefined;

  if (config.mqtt && devicesToManage.length > 0) {
    const mqttClient = createMqttClient({
      brokerUrl: config.mqtt.brokerUrl,
      username: config.mqtt.username,
      password: config.mqtt.password,
      clientId: config.mqtt.clientId,
      logger,
      will: {
        topic: `${config.mqtt.baseTopic}/${MQTT_BRIDGE_AVAILABILITY_TOPIC}`,
        payload: MQTT_PAYLOAD_OFFLINE,
        retain: true,
      },
    });

    coordinator = createCoordinator({
      mqttClient,
      devices: devicesToManage,
      findProfile,
      baseTopic: config.mqtt.baseTopic,
      discoveryPrefix: config.mqtt.discoveryPrefix,
      logger,
      writeDatapoint: (dsn, write, id) => {
        if (!selector) {
          logger.warn({ dsn }, 'Command received before transport selector is initialized');
          return;
        }
        return selector.selectTransport(dsn).writeDatapoint(write, id);
      },
      telemetryEnabled: config.telemetry.enabled,
      telemetryIntervalMs: config.telemetry.intervalMs,
    });
  }

  // Populate a complete state doc from the cloud so slow/never-changing entities are not
  // left unknown; the shared state topic renders any absent key as unknown otherwise.
  const seededDsns = new Set<string>();
  const seedDeviceState = async (dsn: string): Promise<void> => {
    if (!cloudClient || !coordinator) {
      return;
    }
    try {
      const properties = await fetchDeviceProperties(cloudClient, dsn);
      coordinator.seedState(dsn, properties);
    } catch (err) {
      logger.warn({ dsn, err }, 'Failed to seed device state from cloud snapshot');
    }
  };

  if (devicesToManage.length > 0 && devicesToManage.some((device) => device.lanIp)) {
    const provider = config.cloud
      ? createCloudLanKeyProvider(cloudClient!)
      : new StaticLanKeyProvider(config.lan!);

    fleet = createLanFleet({
      devices: devicesToManage
        .filter((device) => device.lanIp)
        .map((device) => ({ dsn: device.dsn, lanIp: device.lanIp! })),
      provider,
      listenPort: config.port,
      onDatapoint: coordinator
        ? (dsn, data) => coordinator!.handleDatapoint(dsn, data)
        : (dsn, data) => logger.info({ dsn, data }, 'Datapoint received'),
      onDeviceStateChange: coordinator
        ? (dsn, state) => {
            const available = state.availableOnLan();
            coordinator!.handleStateChange(dsn, available);
            // Seed once per device on first online; never re-seed, so a stale cloud
            // snapshot cannot later clobber fresh optimistic or pushed state.
            if (available && !seededDsns.has(dsn)) {
              seededDsns.add(dsn);
              void seedDeviceState(dsn);
            }
          }
        : undefined,
      onCommandAck: coordinator ? (dsn, ack) => coordinator!.handleCommandAck(dsn, ack) : undefined,
      logger,
    });

    selector = new TransportSelector({ fleet, cloudClient, logger });
  }

  let telemetryPoller: TelemetryPoller | undefined;
  if (config.telemetry.enabled) {
    if (!cloudClient) {
      logger.warn('CLOUD_TELEMETRY_POLL_ENABLED but no cloud configured; telemetry poll disabled');
    } else if (coordinator) {
      telemetryPoller = createTelemetryPoller({
        cloudClient,
        coordinator,
        dsns: devicesToManage.map((device) => device.dsn),
        intervalMs: config.telemetry.intervalMs,
        logger,
      });
      telemetryPoller.start();
      logger.info(
        { intervalMs: config.telemetry.intervalMs, devices: devicesToManage.length },
        'Cloud telemetry poll enabled',
      );
    }
  }

  const app = buildApp(logger, { fleet });

  const server = serve(
    { fetch: app.fetch, port: config.port, hostname: config.bindAddress },
    (info) => {
      logger.info(
        { address: config.bindAddress, port: info.port, version: packageJson.version },
        'listening',
      );
      if (coordinator) {
        coordinator.start();
      }
      if (fleet) {
        fleet.start().catch((err) => {
          logger.error({ err }, 'Failed to start LAN fleet');
        });
      }
    },
  );

  handleShutdown({ server, logger, fleet, cloudClient, coordinator, telemetryPoller });
}

if (process.env.NODE_ENV !== 'test') {
  main().catch((err) => {
    console.error('Fatal error during startup:', err);
    process.exit(1);
  });
}
