import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono } from 'hono';
import { LAN_LOCAL_URI } from '@/lib/constants';
import { requestLogger } from '@/middleware/request-logger';
import { buildLanRoutes } from '@/transport/lan/lan-routes';

import type { LanFleetApi } from '@/transport/lan/lan-routes';
import type { Context } from 'hono';
import type { Logger } from 'pino';

export interface BuildAppOptions {
  fleet?: LanFleetApi;
  getRemoteIp?: (context: Context) => string | undefined;
}

/** Builds the Hono app with middleware and routes wired; does not start listening. */
export function buildApp(logger: Logger, options?: BuildAppOptions) {
  const app = new Hono();

  app.use('*', requestLogger(logger));

  app.get('/api/v1/health', (context) => {
    return context.json({ status: 'ok' });
  });

  if (options?.fleet) {
    app.route(
      LAN_LOCAL_URI,
      buildLanRoutes(
        options.fleet,
        options.getRemoteIp ??
          ((context) => {
            try {
              const info = getConnInfo(context);
              return info?.remote.address;
            } catch {
              return undefined;
            }
          }),
      ),
    );
  }

  return app;
}
