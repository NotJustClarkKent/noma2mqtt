import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCapture } from './run-capture';

import type { CaptureDependencies } from './capture-types';

/** Distinct values planted in every sensitive field so a leak can be found by searching for them. */
export const MARKERS = {
  dsn: 'AC000MARKERDSN01',
  lanIp: '192.0.2.201',
  mac: 'AA:BB:CC:DD:EE:01',
  macBare: 'aabbccddee01',
  deviceName: 'Superman Marker Lantern',
  stringValue: 'StringMarkerValue',
  accessToken: 'AccessTokenMarker',
  refreshToken: 'RefreshTokenMarker',
  email: 'superman.marker@example.com',
  password: 'PasswordMarker99',
  appId: 'AppIdMarker12345',
  appSecret: 'secret-marker-for-tests',
  responseBody: 'ResponseBodyMarker',
} as const;

export interface FakeProperty {
  name: string;
  value: unknown;
  base_type?: string;
  direction?: string;
  read_only?: boolean;
  display_name?: string;
}

export interface FakeDevice {
  dsn: string;
  model: string;
  oem_model: string;
  lan_ip: string | null;
  mac?: string;
  product_name?: string;
  connection_status: string;
}

export interface FakeAccount {
  devices: FakeDevice[];
  propertiesByDsn: Record<string, FakeProperty[]>;
  signInStatus: number;
  devicesStatus: number;
  propertiesStatus: number;
  requests: Array<{ method: string; path: string }>;
}

/** A device with every sensitive field set to a marker. */
export function createMarkerDevice(overrides: Partial<FakeDevice> = {}): FakeDevice {
  return {
    dsn: MARKERS.dsn,
    model: 'AY000TEST1',
    oem_model: 'marker-lantern',
    lan_ip: MARKERS.lanIp,
    mac: MARKERS.mac,
    product_name: MARKERS.deviceName,
    connection_status: 'Online',
    ...overrides,
  };
}

/** An account with one marker device whose properties cover every value class. */
export function createFakeAccount(overrides: Partial<FakeAccount> = {}): FakeAccount {
  return {
    devices: [createMarkerDevice()],
    propertiesByDsn: {
      [MARKERS.dsn]: [
        {
          name: 'speed',
          value: 2,
          base_type: 'integer',
          direction: 'input',
          read_only: false,
          display_name: 'Speed',
        },
        { name: 'power', value: true, base_type: 'boolean', direction: 'input', read_only: false },
        { name: 'label', value: MARKERS.stringValue, base_type: 'string' },
        { name: 'bare', value: null },
      ],
    },
    signInStatus: 200,
    devicesStatus: 200,
    propertiesStatus: 200,
    requests: [],
    ...overrides,
  };
}

/** Builds a fetch that serves the account and records every request it receives. */
function createFakeFetch(account: FakeAccount): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    account.requests.push({ method, path: url.pathname });

    const failure = (status: number) =>
      new Response(JSON.stringify({ error: MARKERS.responseBody }), { status });

    if (url.pathname === '/users/sign_in.json') {
      if (account.signInStatus !== 200) {
        return failure(account.signInStatus);
      }
      return Response.json({
        access_token: MARKERS.accessToken,
        refresh_token: MARKERS.refreshToken,
        expires_in: 86400,
      });
    }
    if (url.pathname === '/users/sign_out.json') {
      return new Response(null, { status: 200 });
    }
    if (url.pathname === '/apiv1/devices.json') {
      return account.devicesStatus === 200
        ? Response.json(account.devices.map((device) => ({ device })))
        : failure(account.devicesStatus);
    }

    const propertiesMatch = /^\/apiv1\/dsns\/([^/]+)\/properties\.json$/.exec(url.pathname);
    if (propertiesMatch) {
      if (account.propertiesStatus !== 200) {
        return failure(account.propertiesStatus);
      }
      const properties = account.propertiesByDsn[propertiesMatch[1]!] ?? [];
      return Response.json(properties.map((property) => ({ property })));
    }
    return failure(404);
  };
}

export const FAKE_ENV = {
  AYLA_APP_ID: MARKERS.appId,
  AYLA_APP_SECRET: MARKERS.appSecret,
  AYLA_EMAIL: MARKERS.email,
  AYLA_PASSWORD: MARKERS.password,
} satisfies NodeJS.ProcessEnv;

const directoriesToRemove: string[] = [];

/** Registers a directory for cleanup by `removeHarnessDirectories`. */
export function trackDirectoryForRemoval(directory: string): void {
  directoriesToRemove.push(directory);
}

/** Removes every temporary directory the harnesses created; call from `afterEach`. */
export async function removeHarnessDirectories(): Promise<void> {
  await Promise.all(
    directoriesToRemove
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
}

export interface HarnessOptions {
  account?: FakeAccount;
  env?: NodeJS.ProcessEnv;
  repositoryRoot?: string;
  /** Called after each fake sleep with the 1-based sleep count, before the next poll. */
  onSleep?: (sleepCount: number) => void;
}

/** Wires a fake account, fake clock and a temp capture directory to `runCapture`. */
export async function createHarness(options: HarnessOptions = {}) {
  const account = options.account ?? createFakeAccount();
  const root = await mkdtemp(join(tmpdir(), 'noma-capture-'));
  directoriesToRemove.push(root);

  let currentTimeMs = 0;
  let sleepCount = 0;
  const stdout: string[] = [];
  const stderr: string[] = [];

  const dependencies: CaptureDependencies = {
    fetch: createFakeFetch(account),
    env: options.env ?? FAKE_ENV,
    now: () => currentTimeMs,
    sleep: async (milliseconds) => {
      currentTimeMs += milliseconds;
      sleepCount += 1;
      options.onSleep?.(sleepCount);
    },
    captureDirectory: join(root, '.captures'),
    repositoryRoot: options.repositoryRoot ?? root,
    nodeVersion: 'v26.0.0',
  };

  /** Runs a command and returns its exit code. */
  async function run(...argv: string[]): Promise<number> {
    return runCapture(argv, dependencies, {
      stdout: (text) => stdout.push(text),
      stderr: (text) => stderr.push(text),
    });
  }

  return {
    account,
    dependencies,
    root,
    run,
    stdout: () => stdout.join(''),
    stderr: () => stderr.join(''),
    elapsedMs: () => currentTimeMs,
  };
}
