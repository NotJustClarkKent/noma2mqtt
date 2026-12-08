import { Hono } from 'hono';
import { requestLogger } from '@/middleware/request-logger';
import { createMockLogger } from '@test/helpers';

import type { Context } from 'hono';

describe('requestLogger', () => {
  it('should log a successful request at info with status 200', async () => {
    const { logger, calls } = createMockLogger();
    const app = new Hono();
    app.use('*', requestLogger(logger));
    app.get('/ok', (context) => context.json({ ok: true }));

    await app.request('/ok');

    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe('info');
    expect(calls[0]?.fields).toMatchObject({ method: 'GET', path: '/ok', status: 200 });
    expect(typeof calls[0]?.fields.durationMs).toBe('number');
    expect(typeof calls[0]?.fields.requestId).toBe('string');
  });

  it('should log a not-found request at warn with status 404', async () => {
    const { logger, calls } = createMockLogger();
    const app = new Hono();
    app.use('*', requestLogger(logger));

    await app.request('/missing');

    expect(calls[0]?.level).toBe('warn');
    expect(calls[0]?.fields).toMatchObject({ status: 404 });
  });

  it('should still log, at error with status 500, when the handler throws', async () => {
    const { logger, calls } = createMockLogger();
    const app = new Hono();
    app.use('*', requestLogger(logger));
    app.get('/boom', () => {
      throw new Error('handler exploded');
    });

    await app.request('/boom');

    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe('error');
    expect(calls[0]?.fields).toMatchObject({ status: 500 });
  });

  it('should fallback to status 500 if the response object is missing', async () => {
    const { logger, calls } = createMockLogger();
    const middleware = requestLogger(logger);

    const mockContext = {
      req: { method: 'GET', path: '/broken' },
    } as unknown as Context;

    await middleware(mockContext, async () => {});

    expect(calls).toHaveLength(1);
    expect(calls[0]?.level).toBe('error');
    expect(calls[0]?.fields).toMatchObject({ status: 500 });
  });
});
