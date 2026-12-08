import pino from 'pino';
import { LOGGER_REDACTED_PATHS } from '@/lib/constants';

import type { DestinationStream, Logger, LoggerOptions } from 'pino';

/** Options for constructing the app logger; a minimal subset, decoupled from env Config. */
export interface CreateLoggerOptions {
  logLevel: string;
  pretty?: boolean;
}

/**
 * Creates the app's pino logger with secret redaction and dev-only pretty printing.
 * `destination` defaults to stdout (fd 1, current behaviour) — tests pass an in-memory
 * stream to assert on emitted JSON.
 */
export function createLogger(
  options: CreateLoggerOptions,
  destination: DestinationStream = pino.destination({ fd: 1 }),
): Logger {
  const loggerOptions: LoggerOptions = {
    level: options.logLevel,
    redact: {
      paths: LOGGER_REDACTED_PATHS,
      censor: '[redacted]',
    },
  };

  // pino forbids a transport and an explicit destination together; the dev-only pretty
  // transport writes via its own transport and so ignores the destination seam.
  if (options.pretty) {
    return pino({
      ...loggerOptions,
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:standard' },
      },
    });
  }

  return pino(loggerOptions, destination);
}
