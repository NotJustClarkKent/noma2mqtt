import { LOGGER_REDACTED_PATHS } from '@/lib/constants';

describe('LOGGER_REDACTED_PATHS', () => {
  it('should cover every known secret field and its one-level-nested form', () => {
    const requiredPaths = [
      'password',
      '*.password',
      'lanip_key',
      '*.lanip_key',
      'app_secret',
      '*.app_secret',
      'access_token',
      '*.access_token',
      'refresh_token',
      '*.refresh_token',
    ];

    for (const requiredPath of requiredPaths) {
      expect(LOGGER_REDACTED_PATHS).toContain(requiredPath);
    }
  });
});
