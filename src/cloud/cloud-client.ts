import { CLOUD_ADS_HOST, CLOUD_AUTH_SCHEME } from '@/lib/constants';
import { signIn, refreshToken, signOut } from './auth-client';
import { CloudAuthError, CloudRequestError } from './errors';

import type { CloudCredentials, CloudTokens } from './types';
import type { Logger } from 'pino';

export interface CloudClientOptions {
  credentials: CloudCredentials;
  logger: Logger;
  fetch?: typeof fetch;
  userHost?: string;
  adsHost?: string;
}

export interface CloudClient {
  /** Authenticated ads request; on 401 refreshes once (single-flight) and retries. */
  request<T>(path: string, init?: RequestInit, parse?: (json: unknown) => T): Promise<T>;
  stop(): Promise<void>;
}

/**
 * Creates an authenticated cloud client that manages token state and a failure-driven
 * 401 refresh policy. Refresh is single-flighted.
 */
export function createCloudClient(options: CloudClientOptions): CloudClient {
  const logger = options.logger.child({ module: 'CloudClient' });
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const adsHost = options.adsHost ?? CLOUD_ADS_HOST;

  let tokens: CloudTokens | null = null;
  let refreshPromise: Promise<CloudTokens> | null = null;

  async function getTokens(): Promise<CloudTokens> {
    if (tokens) {
      return tokens;
    }
    if (refreshPromise) {
      return refreshPromise;
    }

    refreshPromise = (async () => {
      try {
        logger.debug('No tokens available, signing in.');
        tokens = await signIn({
          credentials: options.credentials,
          fetch: fetchImpl,
          userHost: options.userHost,
        });
        return tokens;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  async function forceRefresh(): Promise<CloudTokens> {
    if (refreshPromise) {
      return refreshPromise;
    }

    refreshPromise = (async () => {
      try {
        if (!tokens) {
          logger.debug('No tokens to refresh, signing in.');
          tokens = await signIn({
            credentials: options.credentials,
            fetch: fetchImpl,
            userHost: options.userHost,
          });
          return tokens;
        }
        logger.debug('Attempting token refresh.');
        try {
          tokens = await refreshToken({
            refreshToken: tokens.refreshToken,
            fetch: fetchImpl,
            userHost: options.userHost,
          });
        } catch (err) {
          logger.warn({ err }, 'Token refresh failed, falling back to sign-in.');
          tokens = await signIn({
            credentials: options.credentials,
            fetch: fetchImpl,
            userHost: options.userHost,
          });
        }
        return tokens;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  async function executeRequest(
    url: string,
    init?: RequestInit,
    currentTokens?: CloudTokens,
  ): Promise<Response> {
    const headers = new Headers(init?.headers);
    if (currentTokens) {
      headers.set('Authorization', `${CLOUD_AUTH_SCHEME} ${currentTokens.accessToken}`);
    }
    return fetchImpl(url, { ...init, headers });
  }

  async function request<T>(
    path: string,
    init?: RequestInit,
    parse?: (json: unknown) => T,
  ): Promise<T> {
    const url = `${adsHost}${path}`;
    let currentTokens = await getTokens();

    let response = await executeRequest(url, init, currentTokens);

    if (response.status === 401) {
      logger.debug('Cloud 401 received, initiating refresh policy.');
      currentTokens = await forceRefresh();
      response = await executeRequest(url, init, currentTokens);

      if (response.status === 401) {
        throw new CloudAuthError('Cloud request rejected with 401 after a fresh login.');
      }
    }

    if (!response.ok) {
      throw new CloudRequestError(
        response.status,
        path,
        `Cloud request failed: ${response.status} ${response.statusText}`,
      );
    }

    const json = await response.json();
    if (parse) {
      return parse(json);
    }
    return json as T;
  }

  async function stop(): Promise<void> {
    if (tokens) {
      await signOut({
        accessToken: tokens.accessToken,
        fetch: fetchImpl,
        userHost: options.userHost,
      });
      tokens = null;
    }
  }

  return { request, stop };
}
