import { createLogger } from '@/lib/logger';
import { createMockCaptureStream } from '@test/helpers';

describe('createLogger', () => {
  it('should redact secret-bearing fields, including nested ones', () => {
    const { stream, records } = createMockCaptureStream();
    const logger = createLogger({ logLevel: 'info' }, stream);

    logger.info(
      {
        lanip_key: 'secret',
        access_token: 'secret',
        nested: { password: 'secret' },
        note: 'expect-visible',
      },
      'redaction',
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      lanip_key: '[redacted]',
      access_token: '[redacted]',
      nested: { password: '[redacted]' },
      note: 'expect-visible',
    });
  });

  it('should emit nothing at the silent level', () => {
    const { stream, records } = createMockCaptureStream();
    const logger = createLogger({ logLevel: 'silent' }, stream);

    logger.info({ anything: true }, 'should not appear');

    expect(records).toHaveLength(0);
  });

  it('should return a usable logger when pretty is true', () => {
    const logger = createLogger({ logLevel: 'silent', pretty: true });
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
  });
});

describe('createLogger level codes', () => {
  // pino serialises level as a numeric code in the JSON output: info=30, warn=40, error=50.
  // These tests guard against misconfiguration that would silently route all calls to info.
  it('should emit level 30 for info', () => {
    const { stream, records } = createMockCaptureStream();
    const logger = createLogger({ logLevel: 'info' }, stream);

    logger.info('info message');

    expect(records[0]).toMatchObject({ level: 30 });
  });

  it('should emit level 40 for warn', () => {
    const { stream, records } = createMockCaptureStream();
    const logger = createLogger({ logLevel: 'info' }, stream);

    logger.warn('warn message');

    expect(records[0]).toMatchObject({ level: 40 });
  });

  it('should emit level 50 for error', () => {
    const { stream, records } = createMockCaptureStream();
    const logger = createLogger({ logLevel: 'info' }, stream);

    logger.error('error message');

    expect(records[0]).toMatchObject({ level: 50 });
  });
});
