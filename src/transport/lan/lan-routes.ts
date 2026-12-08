import { Hono } from 'hono';
import {
  LAN_COMMANDS_STATUS_DONE,
  LAN_COMMANDS_STATUS_MORE,
  LAN_COMMANDS_STATUS_NOT_READY,
  LAN_ROUTE_COMMANDS,
  LAN_ROUTE_DATAPOINT,
  LAN_ROUTE_DATAPOINT_ACK,
  LAN_ROUTE_KEY_EXCHANGE,
  LAN_ROUTE_STATUS,
} from '@/lib/constants';
import { LanHandshakeError } from './lan-session';

import type { KeyExchangeRequest, KeyExchangeResponse } from './lan-session';
import type { DatapointWrite, CommandAck } from './types';
import type { Envelope } from '@/protocol/crypto';
import type { Context } from 'hono';

export interface LanTransportApi {
  handleKeyExchange(request: KeyExchangeRequest): KeyExchangeResponse;
  serveCommandPoll(): { envelope: Envelope; hasMore: boolean } | null;
  handleDatapointReport(envelope: Envelope): void;
  enqueueCommand(write: DatapointWrite, id?: string): void;
  handleCommandAck(ack: CommandAck): void;
}

export interface LanFleetApi {
  dsnForIp(sourceIp: string): string | null;
  sessionForDsn(dsn: string): LanTransportApi | null;
  triggerDiscoveryRefresh(): void;
}

export type GetRemoteIp = (context: Context) => string | undefined;

export function buildLanRoutes(fleet: LanFleetApi, getRemoteIp: GetRemoteIp): Hono {
  const app = new Hono();

  const resolveTransport = (context: Context): LanTransportApi | null => {
    const ip = getRemoteIp(context);
    if (!ip) return null;
    const dsn = fleet.dsnForIp(ip);
    if (!dsn) {
      fleet.triggerDiscoveryRefresh();
      return null;
    }
    return fleet.sessionForDsn(dsn);
  };

  app.post(LAN_ROUTE_KEY_EXCHANGE, async (context) => {
    const transport = resolveTransport(context);
    if (!transport) {
      return context.text('Not Found', 404);
    }

    // Read raw text to extract time_1 exactly as given, preventing float coercion.
    const rawText = await context.req.text();
    let time1Str: string | undefined;

    // Ayla sends `{"keyExchange":{"random_1":"...","time_1":1234567890123456789,...}}`
    // Match `"time_1":` followed by optional space and digits.
    const time1Match = rawText.match(/"time_1"\s*:\s*(\d+)/);
    if (time1Match) {
      time1Str = time1Match[1];
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return context.json({ error: 'Invalid JSON' }, 400);
    }

    const payload = parsed as Record<string, unknown>;
    const ke = (payload.keyExchange || payload.key_exchange) as Record<string, unknown>;
    if (!ke) {
      return context.json({ error: 'Missing keyExchange object' }, 400);
    }

    if (!time1Str) {
      return context.json({ error: 'Missing or invalid time_1' }, 400);
    }

    const request: KeyExchangeRequest = {
      key_id: Number(ke['key_id']),
      random_1: String(ke['random_1']),
      time_1: time1Str,
      proto: Number(ke['proto']),
      ver: Number(ke['ver']),
    };

    let response: KeyExchangeResponse;
    try {
      response = transport.handleKeyExchange(request);
    } catch (err) {
      if (err instanceof LanHandshakeError) {
        return context.json({ error: err.message }, 400);
      }
      return context.json({ error: 'Internal Server Error' }, 500);
    }

    // Build the key_exchange response manually so time_2 is a bare integer literal.
    // JSON.stringify will treat a string as a JSON string, we want it as a JSON number.
    const rawBody = `{"random_2":"${response.random_2}","time_2":${response.time_2}}`;

    return context.text(rawBody, 200, { 'Content-Type': 'application/json' });
  });

  app.get(LAN_ROUTE_COMMANDS, (context) => {
    const transport = resolveTransport(context);
    if (!transport) {
      return context.text('Not Found', 404);
    }

    const result = transport.serveCommandPoll();
    if (!result) {
      return context.json({}, LAN_COMMANDS_STATUS_NOT_READY);
    }
    const status = result.hasMore ? LAN_COMMANDS_STATUS_MORE : LAN_COMMANDS_STATUS_DONE;
    return context.json(result.envelope, status);
  });

  const handleDatapoint = async (context: Context) => {
    const transport = resolveTransport(context);
    if (!transport) {
      return context.text('Not Found', 404);
    }

    let envelope: Envelope;
    try {
      envelope = await context.req.json();
    } catch {
      return context.json({}, 200); // Invalid JSON, still return 200
    }

    if (envelope.enc && envelope.sign) {
      transport.handleDatapointReport(envelope);
    }

    return context.json({}, 200); // Hardware validated: respond with plain 200
  };

  app.post(LAN_ROUTE_DATAPOINT, handleDatapoint);
  app.post(LAN_ROUTE_STATUS, handleDatapoint);

  app.post(LAN_ROUTE_DATAPOINT_ACK, async (context) => {
    const transport = resolveTransport(context);
    if (!transport) {
      return context.text('Not Found', 404);
    }

    let ackPayload: Record<string, unknown>;
    try {
      ackPayload = await context.req.json();
    } catch {
      return context.json({}, 200);
    }

    // Plaintext ack format: {"id","ack_status","ack_message","dsn"}
    const id = ackPayload.id;
    const ackStatus = ackPayload.ack_status ?? ackPayload.ackStatus;
    const ackMessage = ackPayload.ack_message ?? ackPayload.ackMessage;

    if (id !== undefined) {
      transport.handleCommandAck({
        id: String(id),
        ackStatus: Number(ackStatus),
        ackMessage: Number(ackMessage),
      });
    }

    return context.json({}, 200);
  });

  return app;
}
