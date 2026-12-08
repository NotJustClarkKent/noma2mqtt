import type { LanConfig, LanKeyProvider } from './types';
import type { Config } from '@/config/config';

export class StaticLanKeyProvider implements LanKeyProvider {
  constructor(private readonly config: NonNullable<Config['lan']>) {}

  async getLanConfig(dsn: string): Promise<LanConfig> {
    if (dsn !== this.config.dsn) {
      throw new Error(
        `StaticLanKeyProvider: requested DSN ${dsn} does not match configured DSN ${this.config.dsn}`,
      );
    }

    return {
      lanipKey: this.config.lanKey,
      lanipKeyId: this.config.lanKeyId,
      keepAlive: this.config.keepAlive,
      autoSync: this.config.autoSync,
    };
  }
}
