import { describe, expect, it, vi } from 'vitest';
import { refreshToken, signIn, signOut } from './auth-client';
import { CloudAuthError } from './errors';

describe('auth-client', () => {
  const mockCreds = {
    appId: 'test-app',
    appSecret: 'test-secret',
    email: 'test@example.com',
    password: 'test-password',
  };

  it('should sign in successfully and parse tokens', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      json: async () => ({
        access_token: 'access-123',
        expires_in: 86400,
        refresh_token: 'refresh-456',
        role: 'EndUser',
      }),
      ok: true,
    });

    const tokens = await signIn({
      credentials: mockCreds,
      fetch: fetchImpl as unknown as typeof fetch,
    });

    expect(tokens.accessToken).toBe('access-123');
    expect(tokens.refreshToken).toBe('refresh-456');
    expect(tokens.expiresIn).toBe(86400);

    const callArgs = fetchImpl.mock.calls[0];
    expect(callArgs![0]).toContain('/users/sign_in.json');
    expect(JSON.parse(callArgs![1].body)).toEqual({
      user: {
        application: {
          app_id: 'test-app',
          app_secret: 'test-secret',
        },
        email: 'test@example.com',
        password: 'test-password',
      },
    });
  });

  it('should throw CloudAuthError with app-cred error on 404', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    await expect(
      signIn({ credentials: mockCreds, fetch: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrow(CloudAuthError);
  });

  it('should throw CloudAuthError with user-cred error on 401', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    await expect(
      signIn({ credentials: mockCreds, fetch: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrow(CloudAuthError);
  });

  it('should throw CloudAuthError with user-cred error on 422', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 422 });
    await expect(
      signIn({ credentials: mockCreds, fetch: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrow(CloudAuthError);
  });

  it('should throw CloudAuthError on unexpected status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    await expect(
      signIn({ credentials: mockCreds, fetch: fetchImpl as unknown as typeof fetch }),
    ).rejects.toThrow(CloudAuthError);
  });

  it('should refresh token successfully and parse tokens', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      json: async () => ({
        access_token: 'new-access',
        expires_in: 3600,
        refresh_token: 'new-refresh',
      }),
      ok: true,
    });

    const tokens = await refreshToken({
      fetch: fetchImpl as unknown as typeof fetch,
      refreshToken: 'old-refresh',
    });

    expect(tokens.accessToken).toBe('new-access');
    expect(tokens.refreshToken).toBe('new-refresh');
    expect(tokens.expiresIn).toBe(3600);

    const callArgs = fetchImpl.mock.calls[0];
    expect(callArgs![0]).toContain('/users/refresh_token.json');
    expect(JSON.parse(callArgs![1].body)).toEqual({
      user: { refresh_token: 'old-refresh' },
    });
  });

  it('should throw CloudAuthError on refresh failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    await expect(
      refreshToken({ fetch: fetchImpl as unknown as typeof fetch, refreshToken: 'old-refresh' }),
    ).rejects.toThrow(CloudAuthError);
  });

  it('should sign out without throwing errors', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('Network Error'));
    await expect(
      signOut({ fetch: fetchImpl as unknown as typeof fetch, accessToken: 'token' }),
    ).resolves.toBeUndefined();
  });

  it('should use globalThis.fetch if fetch is not injected', async () => {
    const originalFetch = globalThis.fetch;
    const fetchImpl = vi.fn().mockResolvedValue({
      json: async () => ({
        access_token: 'access-123',
        expires_in: 86400,
        refresh_token: 'refresh-456',
        role: 'EndUser',
      }),
      ok: true,
    });
    globalThis.fetch = fetchImpl as unknown as typeof fetch;

    try {
      await signIn({ credentials: mockCreds });
      expect(fetchImpl).toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
