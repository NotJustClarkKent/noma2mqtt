import type { CAPTURE_FILE_VERSION } from './capture-constants';

/** A property value reduced to what is safe to print and save; strings are only length and a salted hash. */
export type ValueFingerprint =
  | { kind: 'number'; number: number }
  | { kind: 'boolean'; boolean: boolean }
  | { kind: 'null' }
  | { kind: 'string'; length: number; hash: string }
  | { kind: 'other'; typeName: string; hash: string }
  | { kind: 'absent' };

/** Property metadata exactly as the API returned it; any field may be missing. */
export interface PropertyMetadata {
  baseType?: string;
  direction?: string;
  displayName?: string;
  isReadOnly?: boolean;
}

/** A property as returned by the cloud, before redaction; never persisted or printed. */
export interface LiveProperty {
  name: string;
  value: unknown;
  metadata: PropertyMetadata;
}

/** A property after redaction. */
export interface CapturedProperty {
  name: string;
  fingerprint: ValueFingerprint;
  metadata: PropertyMetadata;
}

/** One property whose value differs between two snapshots. */
export interface PropertyChange {
  name: string;
  before: ValueFingerprint;
  after: ValueFingerprint;
}

/** One labelled `diff` run. */
export interface LabelledObservation {
  kind: 'action' | 'idle';
  label: string;
  /** `background-only`: only properties known to move by themselves changed. */
  outcome: 'changed' | 'background-only' | 'no-change';
  isSettled: boolean;
  /** Whole run, including settling. */
  elapsedSeconds: number;
  /** Time to the first change that is not a background property; absent when there was none. */
  secondsToFirstChange?: number;
  /** Net changes in properties not known to move by themselves. */
  changes: PropertyChange[];
  /** Net changes in properties known to move by themselves. */
  backgroundChanges: PropertyChange[];
  /** Idle runs only: properties that moved at any poll, even if they returned to baseline. */
  movedPropertyNames: string[];
}

/** The saved capture. Holds no DSN, IP, MAC, device name or string value. */
export interface CaptureFile {
  version: typeof CAPTURE_FILE_VERSION;
  salt: string;
  deviceHash: string;
  oemModel: string;
  model: string;
  properties: CapturedProperty[];
  /** Properties seen moving by themselves in idle runs; they can still be controls. */
  backgroundPropertyNames: string[];
  observations: LabelledObservation[];
}

/** A device from the account, with the extra fields only `scan` needs. */
export interface AccountDevice {
  dsn: string;
  model: string;
  oemModel: string;
  lanIp: string | null;
  mac: string | null;
  name: string | null;
  connectionStatus: string;
}

/** What a command prints and how the process should exit. */
export interface CommandResult {
  lines: string[];
  exitCode: number;
}

/** Everything the commands need from the outside world. */
export interface CaptureDependencies {
  fetch: typeof fetch;
  env: NodeJS.ProcessEnv;
  now(): number;
  sleep(milliseconds: number): Promise<void>;
  captureDirectory: string;
  repositoryRoot: string;
  nodeVersion: string;
}
