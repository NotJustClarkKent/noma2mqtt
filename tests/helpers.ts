import { Writable } from 'node:stream';

import type { Logger } from 'pino';

/** A parsed pino JSON log record. */
export type LogRecord = Record<string, unknown>;

/** A single captured call to a mock logger method. */
export type CapturedCall = {
  level: 'info' | 'warn' | 'error';
  fields: Record<string, unknown>;
  msg: string;
};

/** Captures newline-delimited JSON log records written to a pino logger destination. */
export function createMockCaptureStream() {
  const records: LogRecord[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      records.push(JSON.parse(chunk.toString()) as LogRecord);
      callback();
    },
  });
  return { stream, records };
}

/** Minimal pino-shaped mock capturing the level + payload of each log call. */
export function createMockLogger() {
  const calls: CapturedCall[] = [];
  const at = (level: CapturedCall['level']) => (fields: Record<string, unknown>, msg: string) => {
    calls.push({ level, fields, msg });
  };
  const logger = { info: at('info'), warn: at('warn'), error: at('error') } as unknown as Logger;
  return { logger, calls };
}
