import { serve } from '@hono/node-server';
import { buildApp } from '@/http/server';
import { createLogger } from '@/lib/logger';

import type { ServerType } from '@hono/node-server';

describe('http server (e2e)', () => {
  let server: ServerType;
  let baseUrl: string;

  beforeAll(() => {
    const app = buildApp(createLogger({ logLevel: 'silent' }));
    server = serve({ fetch: app.fetch, port: 0 });
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('expected a TCP address from the server');
    }
    baseUrl = `http://localhost:${address.port}`;
  });

  afterAll(() => {
    server.close();
  });

  it('should return 200 and ok status from the health endpoint', async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});
