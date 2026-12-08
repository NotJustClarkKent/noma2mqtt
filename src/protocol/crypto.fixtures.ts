import type { KeyExchangeInput } from '@/protocol/crypto';

/** Known-answer test inputs (non-secret; the algorithm is key-independent). */
export const KAT_INPUT: KeyExchangeInput = {
  lanipKey: 'EXAMPLE_lanip_key_not_a_real_secret_000',
  random1: 'AAAAAAAAAAAAAAAA',
  random2: 'BBBBBBBBBBBBBBBB',
  time1: '100000000000000',
  time2: '200000000000000',
};

const MOCK_KAT_APP_SIGN_KEY = '110f7ed5d77181e84383be343dde13c292cd36f43be196a680a313718306e146';
const MOCK_KAT_APP_CRYPTO_KEY = '01e6a570135fedadecad7d78330e06c49d9b518b2961dd00e3e450ae7eac8320';
const MOCK_KAT_APP_IV_SEED = '0fbe861c70a97638cff6eaf88aded645';
const MOCK_KAT_DEV_SIGN_KEY = '7ae34b68be1893bf7bc71a3a176e7fc301f4c0b603359243aea2ab9fec6de11b';
const MOCK_KAT_DEV_CRYPTO_KEY = '87be6715176717f007faf8216548c968c1bb0d9b0418343ff6303a1ce750f849';
const MOCK_KAT_DEV_IV_SEED = 'e9e0d217c69adf880ef365920a56aa39';

const MOCK_KAT_ENVELOPE_1_ENC =
  'ut82sukCo8dChWMF1zTtvV8bkILw+UqWRKgeL0SB+pmR5GqkcMVBszlO0ZNu2EyEgzd3yGD879A1Iow+ISIpRgbgVYOveOYrBBzq9ykD6oaLmW2blrfJlK+XuXcgtywn3rGmrcHjJwytBTXG+QFRktZr7SA3SXYxEmHOHuUC0Vs=';
const MOCK_KAT_ENVELOPE_1_SIGN = 'FfKvTVltYDRu3mRinkmOpQ0Iq90uyXrgD+fULkxaQiU=';

const MOCK_KAT_ENVELOPE_2_ENC = 'AdSQ0RR4re7UqoRKPb6okSKojt6Gz5Sotf35di3BbO8=';
const MOCK_KAT_ENVELOPE_2_SIGN = 'bhDwV8Hi8X0BrAV/IwalL4Dl1ITCx1PzeMKooIwevxw=';

/** The derived session keys (hex) expected from the known-answer inputs. */
export const KAT_KEYS_HEX = {
  appSignKey: MOCK_KAT_APP_SIGN_KEY,
  appCryptoKey: MOCK_KAT_APP_CRYPTO_KEY,
  appIvSeed: MOCK_KAT_APP_IV_SEED,
  devSignKey: MOCK_KAT_DEV_SIGN_KEY,
  devCryptoKey: MOCK_KAT_DEV_CRYPTO_KEY,
  devIvSeed: MOCK_KAT_DEV_IV_SEED,
} as const;

/** Message 1 — seq_no 0; the `data` payload passed to encrypt(). */
export const KAT_MESSAGE_1_DATA = {
  properties: [
    {
      property: { name: 'nightMode_prop', value: 0, base_type: 'boolean', dsn: 'DSNEXAMPLE' },
    },
  ],
};

/** Expected outgoing envelopes — the CBC stream is continuous, so message order matters. */
export const KAT_ENVELOPE_1 = {
  enc: MOCK_KAT_ENVELOPE_1_ENC,
  sign: MOCK_KAT_ENVELOPE_1_SIGN,
} as const;

/** Message 2 — seq_no 1, data = {}; same cipher object continued from message 1. */
export const KAT_ENVELOPE_2 = {
  enc: MOCK_KAT_ENVELOPE_2_ENC,
  sign: MOCK_KAT_ENVELOPE_2_SIGN,
} as const;
