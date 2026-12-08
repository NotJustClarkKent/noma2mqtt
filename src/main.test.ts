import { serve } from '@hono/node-server';
import { createLogger } from '@/lib/logger';
import packageJson from '../package.json' with { type: 'json' };
import { main } from './main';

import type { ServerType } from '@hono/node-server';

vi.mock('@hono/node-server', () => {
  return {
    serve: vi.fn((opts, cb) => {
      if (cb) {
        cb({ port: 8765 });
      }
      return {
        close: vi.fn(),
        address: () => ({ port: 8765 }),
      } as unknown as ServerType;
    }),
  };
});

vi.mock('@/config/config', () => {
  return {
    loadConfig: vi.fn(() => ({
      port: 8765,
      bindAddress: '0.0.0.0',
      logLevel: 'info',
      telemetry: { enabled: false, intervalMs: 3600000 },
    })),
  };
});

vi.mock('@/lib/logger', () => {
  const mockLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
  };
  return {
    createLogger: vi.fn(() => mockLogger),
  };
});

describe('main entry point', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should log the version from package.json on startup and listening', async () => {
    const loggerMock = createLogger({ logLevel: 'info' }) as unknown as {
      info: ReturnType<typeof vi.fn>;
    };

    await main();

    expect(createLogger).toHaveBeenCalled();
    expect(loggerMock.info).toHaveBeenCalledWith(
      { version: packageJson.version },
      'starting noma2mqtt',
    );

    expect(serve).toHaveBeenCalled();
    expect(loggerMock.info).toHaveBeenCalledWith(
      { address: '0.0.0.0', port: 8765, version: packageJson.version },
      'listening',
    );
  });
});
