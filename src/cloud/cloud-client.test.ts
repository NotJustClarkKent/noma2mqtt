import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createCloudClient } from './cloud-client';
import { CloudAuthError, CloudRequestError } from './errors';

describe('cloud-client', () => {
  const mockCreds = {
    appId: 'test-app',
    appSecret: 'test-secret',
    email: 'test@example.com',
    password: 'test-password',
  };
  const mockLogger = pino({ level: 'silent' });

  it('should authenticate on first request and attach auth_token header', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      return { json: async () => ({ data: 'success' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });
    const result = await client.request(
      '/test',
      undefined,
      (jsonParsed: unknown) => (jsonParsed as { data: string }).data,
    );

    expect(result).toBe('success');
    expect(fetchImpl).toHaveBeenCalledTimes(2); // sign_in, then /test

    const requestCall = fetchImpl.mock.calls[1];
    expect(requestCall![0]).toContain('/test');
    expect(requestCall![1].headers.get('Authorization')).toBe('auth_token acc-1');
  });

  it('should refresh token on 401 and retry', async () => {
    let requests = 0;
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      if (url.includes('refresh_token.json')) {
        return {
          json: async () => ({ access_token: 'acc-2', expires_in: 1, refresh_token: 'ref-2' }),
          ok: true,
        };
      }
      requests++;
      if (requests === 1) {
        return { ok: false, status: 401 }; // trigger refresh
      }
      return { json: async () => ({ data: 'success2' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });
    const result = await client.request(
      '/test',
      undefined,
      (jsonParsed: unknown) => (jsonParsed as { data: string }).data,
    );

    expect(result).toBe('success2');
    expect(fetchImpl).toHaveBeenCalledTimes(4); // sign_in, request(401), refresh, request(ok)
    const lastCall = fetchImpl.mock.calls[3];
    expect(lastCall![1].headers.get('Authorization')).toBe('auth_token acc-2');
  });

  it('should share one refresh for concurrent 401s (single-flight)', async () => {
    let requests = 0;
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      if (url.includes('refresh_token.json')) {
        // Delay to ensure overlapping calls hit the flighted promise
        await new Promise((resolve) => setTimeout(resolve, 10));
        return {
          json: async () => ({ access_token: 'acc-2', expires_in: 1, refresh_token: 'ref-2' }),
          ok: true,
        };
      }
      if (url.includes('/warmup')) {
        return { json: async () => ({ data: 'success' }), ok: true };
      }
      requests++;
      if (requests <= 2) {
        return { ok: false, status: 401 }; // trigger refresh for first two
      }
      return { json: async () => ({ data: 'success' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });

    // warm up tokens
    await client.request('/warmup', undefined, () => null);

    // reset
    requests = 0;

    // Concurrent 401s
    const [res1, res2] = await Promise.all([
      client.request(
        '/test1',
        undefined,
        (jsonParsed: unknown) => (jsonParsed as { data: string }).data,
      ),
      client.request(
        '/test2',
        undefined,
        (jsonParsed: unknown) => (jsonParsed as { data: string }).data,
      ),
    ]);

    expect(res1).toBe('success');
    expect(res2).toBe('success');

    const refreshCalls = fetchImpl.mock.calls.filter((callArgs) =>
      callArgs[0].includes('refresh_token.json'),
    );
    // 1 concurrent refresh flight
    expect(refreshCalls.length).toBe(1);
  });

  it('should fallback to sign_in if refresh fails', async () => {
    let requests = 0;
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      if (url.includes('refresh_token.json')) {
        return { ok: false, status: 401 }; // refresh fails
      }
      requests++;
      if (requests === 1) {
        return { ok: false, status: 401 }; // trigger refresh
      }
      return { json: async () => ({ data: 'success' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });
    await client.request(
      '/test',
      undefined,
      (jsonParsed: unknown) => (jsonParsed as { data: string }).data,
    );

    // sign_in, request(401), refresh(fail), sign_in(fallback), request(ok)
    const signinCalls = fetchImpl.mock.calls.filter((callArgs) =>
      callArgs[0].includes('sign_in.json'),
    );
    expect(signinCalls.length).toBe(2);
  });

  it('should throw CloudAuthError on persistent 401', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json') || url.includes('refresh_token.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      return { ok: false, status: 401 };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });
    await expect(client.request('/test')).rejects.toThrow(CloudAuthError);
  });

  it('should throw CloudRequestError on non-401 error', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      return { ok: false, status: 500, statusText: 'Internal Server Error' };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });
    await expect(client.request('/test')).rejects.toThrow(CloudRequestError);
  });

  it('should return raw JSON when parse callback is omitted', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      return { json: async () => ({ some_raw: 'data' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });

    const result = await client.request('/test');
    expect(result).toEqual({ some_raw: 'data' });
  });

  it('should sign out and clear tokens on stop()', async () => {
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      if (url.includes('sign_out.json')) {
        return { ok: true };
      }
      return { json: async () => ({ data: 'success' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });

    // Authenticate first
    await client.request('/test', undefined, () => null);

    // Now stop
    await client.stop();

    const signOutCalls = fetchImpl.mock.calls.filter((callArgs) =>
      callArgs[0].includes('sign_out.json'),
    );
    expect(signOutCalls.length).toBe(1);
    expect((signOutCalls[0]![1].headers as Record<string, string>)['Authorization']).toBe(
      'auth_token acc-1',
    );
  });

  it('should share single-flight sign-in for concurrent first-requests', async () => {
    let signIns = 0;
    const fetchImpl = vi.fn().mockImplementation(async (url) => {
      if (url.includes('sign_in.json')) {
        signIns++;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return {
          json: async () => ({ access_token: 'acc-1', expires_in: 1, refresh_token: 'ref-1' }),
          ok: true,
        };
      }
      return { json: async () => ({ data: 'success' }), ok: true };
    });

    const client = createCloudClient({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
      logger: mockLogger,
    });

    const [res1, res2] = await Promise.all([client.request('/test1'), client.request('/test2')]);

    expect(res1).toEqual({ data: 'success' });
    expect(res2).toEqual({ data: 'success' });
    expect(signIns).toBe(1); // Only signed in once
  });
});
