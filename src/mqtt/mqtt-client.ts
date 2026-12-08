import * as mqtt from 'mqtt';
import { MQTT_PAYLOAD_ONLINE } from '@/lib/constants';

import type { Logger } from 'pino';

export interface MqttClientOptions {
  brokerUrl: string;
  clientId: string;
  logger: Logger;
  username?: string;
  password?: string;
  will?: {
    topic: string;
    payload: string;
    qos?: 0 | 1 | 2;
    retain?: boolean;
  };
  connect?: typeof mqtt.connect;
}

export interface MqttClient {
  publish(topic: string, payload: string, opts?: { retain?: boolean; qos?: 0 | 1 | 2 }): void;
  subscribe(filter: string): void;
  onMessage(handler: (topic: string, payload: string) => void): void;
  onConnect(handler: () => void): void;
  end(): Promise<void>;
}

/** Creates an injectable MQTT client wrapper. */
export function createMqttClient(options: MqttClientOptions): MqttClient {
  const { brokerUrl, clientId, logger, username, password, will, connect = mqtt.connect } = options;

  const clientOpts: mqtt.IClientOptions = {
    clientId,
    username,
    password,
    will: will
      ? {
          topic: will.topic,
          payload: Buffer.from(will.payload),
          qos: will.qos ?? 1,
          retain: will.retain ?? true,
        }
      : undefined,
  };

  const client = connect(brokerUrl, clientOpts);

  client.on('connect', () => {
    logger.info({ brokerUrl }, 'MQTT connected');
    if (will) {
      client.publish(will.topic, MQTT_PAYLOAD_ONLINE, {
        retain: will.retain ?? true,
        qos: will.qos ?? 1,
      });
    }
  });

  client.on('reconnect', () => {
    logger.info('MQTT reconnecting');
  });

  client.on('close', () => {
    logger.info('MQTT connection closed');
  });

  client.on('error', (err) => {
    logger.error({ err }, 'MQTT connection error');
  });

  return {
    publish(topic, payload, opts) {
      client.publish(topic, payload, opts);
    },
    subscribe(filter) {
      client.subscribe(filter);
    },
    onMessage(handler) {
      client.on('message', (topic, payload) => {
        handler(topic, payload.toString());
      });
    },
    onConnect(handler) {
      client.on('connect', handler);
    },
    end() {
      return new Promise((resolve) => {
        client.end(false, {}, () => {
          resolve();
        });
      });
    },
  };
}
