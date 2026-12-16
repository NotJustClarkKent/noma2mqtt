/** Seconds between cloud property polls while `diff` waits for a change. */
export const DIFF_POLL_INTERVAL_SECONDS = 3;

/** How long `diff` waits for a change when `--wait` is not given. */
export const DIFF_DEFAULT_WAIT_SECONDS = 60;

/** Consecutive identical polls required before a changed state counts as settled. */
export const DIFF_STABLE_POLL_COUNT = 2;

/** Longest `diff` keeps polling for a changed state to settle before recording it as unsettled. */
export const DIFF_SETTLE_LIMIT_SECONDS = 30;

/** Per-request network timeout for every cloud call the capture script makes. */
export const CAPTURE_REQUEST_TIMEOUT_MS = 15_000;

/** Capture file name inside the capture directory. */
export const CAPTURE_FILE_NAME = 'capture.json';

/** Directory (relative to the repository root) that holds the saved capture. */
export const CAPTURE_DIRECTORY_NAME = '.captures';

/** Schema version of the saved capture file. */
export const CAPTURE_FILE_VERSION = 1;

/** Shortest secret or identifier that `scan` will search for; shorter values match too much text. */
export const SCAN_MIN_NEEDLE_LENGTH = 8;

/** Largest text file `scan` reads, in bytes. */
export const SCAN_MAX_FILE_BYTES = 2_000_000;

/** Ayla settings that must all be present for any command that talks to the cloud. */
export const REQUIRED_AYLA_VARIABLES = [
  'AYLA_APP_ID',
  'AYLA_APP_SECRET',
  'AYLA_EMAIL',
  'AYLA_PASSWORD',
] as const;

/** Optional Ayla host overrides. */
export const OPTIONAL_AYLA_VARIABLES = {
  userHost: 'AYLA_USER_HOST',
  adsHost: 'AYLA_ADS_HOST',
} as const;
