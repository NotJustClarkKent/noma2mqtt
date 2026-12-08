import {
  TRANSPORT_SOURCE_LAN,
  TRANSPORT_SOURCE_CLOUD,
  CLOUD_PATH_DATAPOINT,
} from '@/lib/constants';

import type { LanFleet } from './lan/lan-fleet';
import type { DatapointWrite } from './lan/types';
import type { CloudClient } from '@/cloud/cloud-client';
import type { Logger } from 'pino';

export interface DatapointTransport {
  type: typeof TRANSPORT_SOURCE_LAN | typeof TRANSPORT_SOURCE_CLOUD;
  writeDatapoint(write: DatapointWrite, id?: string): Promise<void>;
}

export interface TransportSelectorOptions {
  fleet: LanFleet;
  cloudClient?: CloudClient;
  logger?: Logger;
}

/** Chooses the LAN or cloud transport for a device based on its live LAN availability. */
export class TransportSelector {
  private fleet: LanFleet;
  private cloudClient?: CloudClient;
  private logger?: Logger;

  constructor(options: TransportSelectorOptions) {
    this.fleet = options.fleet;
    this.cloudClient = options.cloudClient;
    this.logger = options.logger;
  }

  /** Returns the LAN transport when the device has an active LAN session, else the cloud fallback. */
  public selectTransport(dsn: string): DatapointTransport {
    const state = this.fleet.stateForDsn(dsn);
    if (state.availableOnLan()) {
      return this.getLanTransport(dsn);
    }
    return this.getCloudTransport(dsn);
  }

  /** Builds the LAN datapoint transport; writes land with the HA command path. */
  private getLanTransport(dsn: string): DatapointTransport {
    const fleet = this.fleet;
    return {
      type: TRANSPORT_SOURCE_LAN,
      async writeDatapoint(write, id): Promise<void> {
        const session = fleet.sessionForDsn(dsn);
        if (!session) {
          throw new Error(`LAN session not available for DSN ${dsn}`);
        }
        session.enqueueCommand(write, id);
      },
    };
  }

  /** Builds the cloud fallback datapoint transport; writes land with the HA command path. */
  private getCloudTransport(dsn: string): DatapointTransport {
    const cloudClient = this.cloudClient;
    const logger = this.logger;
    return {
      type: TRANSPORT_SOURCE_CLOUD,
      async writeDatapoint(write): Promise<void> {
        if (!cloudClient) {
          logger?.warn({ dsn, name: write.name }, 'Cloud fallback unavailable for write');
          return;
        }
        const path = CLOUD_PATH_DATAPOINT(dsn, write.name);
        await cloudClient.request(path, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            datapoint: {
              value: write.value,
            },
          }),
        });
      },
    };
  }
}
