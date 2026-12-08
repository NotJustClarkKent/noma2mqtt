import { z } from 'zod';
import {
  CLOUD_USER_HOST,
  CLOUD_PATH_SIGN_IN,
  CLOUD_PATH_REFRESH,
  CLOUD_PATH_SIGN_OUT,
} from '@/lib/constants';
import { CloudAuthError } from './errors';

import type { CloudCredentials, CloudTokens } from './types';

export interface SignInOptions {
  credentials: CloudCredentials;
  fetch?: typeof fetch;
  userHost?: string;
}

export interface RefreshTokenOptions {
  refreshToken: string;
  fetch?: typeof fetch;
  userHost?: string;
}

export interface SignOutOptions {
  accessToken: string;
  fetch?: typeof fetch;
  userHost?: string;
}

const signInDataSchema = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});

/** Signs in to Ayla using OEM and user credentials to get an access token. */
export async function signIn(options: SignInOptions): Promise<CloudTokens> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const host = options.userHost ?? CLOUD_USER_HOST;

  const url = `${host}${CLOUD_PATH_SIGN_IN}`;
  const body = {
    user: {
      email: options.credentials.email,
      password: options.credentials.password,
      application: {
        app_id: options.credentials.appId,
        app_secret: options.credentials.appSecret,
      },
    },
  };

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new CloudAuthError('Sign-in failed: Bad app credentials (appId/appSecret).');
    }
    if (response.status === 401 || response.status === 422) {
      throw new CloudAuthError('Sign-in failed: Bad user credentials (email/password).');
    }
    throw new CloudAuthError(`Sign-in failed: Unexpected status ${response.status}`);
  }

  const json = await response.json();
  const parsed = signInDataSchema.parse(json);

  return {
    accessToken: parsed.access_token,
    refreshToken: parsed.refresh_token,
    expiresIn: parsed.expires_in,
  };
}

/** Refreshes an expired access token using the refresh token. */
export async function refreshToken(options: RefreshTokenOptions): Promise<CloudTokens> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const host = options.userHost ?? CLOUD_USER_HOST;

  const url = `${host}${CLOUD_PATH_REFRESH}`;
  const body = {
    user: {
      refresh_token: options.refreshToken,
    },
  };

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new CloudAuthError(`Token refresh failed: Status ${response.status}`);
  }

  const json = await response.json();
  const parsed = signInDataSchema.parse(json);

  return {
    accessToken: parsed.access_token,
    refreshToken: parsed.refresh_token,
    expiresIn: parsed.expires_in,
  };
}

/** Best-effort sign out to invalidate the current token on the server. */
export async function signOut(options: SignOutOptions): Promise<void> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const host = options.userHost ?? CLOUD_USER_HOST;

  const url = `${host}${CLOUD_PATH_SIGN_OUT}`;

  try {
    await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `auth_token ${options.accessToken}` },
    });
  } catch {
    // Best-effort, ignore errors
  }
}
