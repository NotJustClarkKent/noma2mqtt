import { randomUUID } from 'node:crypto';

import type { MiddlewareHandler } from 'hono';
import type { Logger } from 'pino';

/** Hono middleware logging method, path, status, and duration per request, tagged with a request id. */
export function requestLogger(logger: Logger): MiddlewareHandler {
  return async (context, next) => {
    const startedAt = performance.now();
    const requestId = randomUUID();

    try {
      await next();
    } finally {
      const durationMs = Math.round(performance.now() - startedAt);
      // Guard against next() throwing before a response is set.
      const status = context.res?.status ?? 500;
      const fields = {
        method: context.req.method,
        path: context.req.path,
        status,
        durationMs,
        requestId,
      };

      // Escalate the log level by status so operators can filter errors without losing context.
      let loggerLevel: 'info' | 'warn' | 'error' | 'debug';
      if (status >= 500) {
        loggerLevel = 'error';
      } else if (status >= 400) {
        loggerLevel = 'warn';
      } else if (context.req.path.endsWith('/commands.json')) {
        loggerLevel = 'debug';
      } else {
        loggerLevel = 'info';
      }

      logger[loggerLevel](fields, 'http request');
    }
  };
}
