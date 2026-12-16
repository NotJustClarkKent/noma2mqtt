import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { CAPTURE_FILE_NAME, CAPTURE_FILE_VERSION } from './capture-constants';
import { CaptureUsageError } from './capture-errors';

import type { CaptureFile } from './capture-types';

const fingerprintSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('number'), number: z.number() }),
  z.object({ kind: z.literal('boolean'), boolean: z.boolean() }),
  z.object({ kind: z.literal('null') }),
  z.object({ kind: z.literal('string'), length: z.number().int(), hash: z.string() }),
  z.object({ kind: z.literal('other'), typeName: z.string(), hash: z.string() }),
  z.object({ kind: z.literal('absent') }),
]);

const metadataSchema = z.object({
  baseType: z.string().optional(),
  direction: z.string().optional(),
  displayName: z.string().optional(),
  isReadOnly: z.boolean().optional(),
});

const changeSchema = z.object({
  name: z.string(),
  before: fingerprintSchema,
  after: fingerprintSchema,
});

const captureFileSchema = z.object({
  version: z.literal(CAPTURE_FILE_VERSION),
  salt: z.string(),
  deviceHash: z.string(),
  oemModel: z.string(),
  model: z.string(),
  properties: z.array(
    z.object({ name: z.string(), fingerprint: fingerprintSchema, metadata: metadataSchema }),
  ),
  backgroundPropertyNames: z.array(z.string()),
  observations: z.array(
    z.object({
      kind: z.enum(['action', 'idle']),
      label: z.string(),
      outcome: z.enum(['changed', 'background-only', 'no-change']),
      isSettled: z.boolean(),
      elapsedSeconds: z.number(),
      secondsToFirstChange: z.number().optional(),
      changes: z.array(changeSchema),
      backgroundChanges: z.array(changeSchema),
      movedPropertyNames: z.array(z.string()),
    }),
  ),
});

/** Parses JSON text, returning undefined when it is not valid JSON. */
function parseJsonOrUndefined(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Reads and writes the single saved capture inside one directory. */
export interface CaptureStore {
  exists(): Promise<boolean>;
  load(): Promise<CaptureFile>;
  save(capture: CaptureFile): Promise<void>;
}

/**
 * Creates the store for a capture directory; the directory is created on first save.
 *
 * @example
 * ```ts
 * const store = createCaptureStore(join(repositoryRoot, '.captures'));
 * ```
 */
export function createCaptureStore(directory: string): CaptureStore {
  const filePath = join(directory, CAPTURE_FILE_NAME);

  async function exists(): Promise<boolean> {
    try {
      await readFile(filePath);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  async function load(): Promise<CaptureFile> {
    let text: string;
    try {
      text = await readFile(filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new CaptureUsageError(
          'No capture found. Run "npm run capture -- start --device <n>" first.',
        );
      }
      throw error;
    }

    const parsed = captureFileSchema.safeParse(parseJsonOrUndefined(text));
    if (!parsed.success) {
      throw new CaptureUsageError(
        'The saved capture is not in the expected format. Run "start --device <n> --replace" to begin again.',
      );
    }
    return parsed.data;
  }

  async function save(capture: CaptureFile): Promise<void> {
    await mkdir(directory, { recursive: true });
    await writeFile(filePath, `${JSON.stringify(capture, null, 2)}\n`, 'utf8');
  }

  return { exists, load, save };
}
