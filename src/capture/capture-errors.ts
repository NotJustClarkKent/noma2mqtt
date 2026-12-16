import { ZodError } from 'zod';
import { CloudAuthError, CloudRequestError } from '@/cloud/errors';

/** Thrown for bad usage or a precondition the user can fix; the message is safe to print. */
export class CaptureUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CaptureUsageError';
  }
}

/**
 * Turns any failure into one printable line carrying status and cause only; request paths,
 * response bodies and arbitrary error text can hold DSNs or credentials and are never included.
 *
 * @example
 * ```ts
 * process.stderr.write(`${describeCaptureError(error)}\n`);
 * ```
 */
export function describeCaptureError(error: unknown): string {
  if (error instanceof CaptureUsageError || error instanceof CloudAuthError) {
    return error.message;
  }
  if (error instanceof CloudRequestError) {
    return `Cloud request failed with status ${error.status}.`;
  }
  if (error instanceof ZodError) {
    return 'The cloud response did not have the expected shape.';
  }
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'The cloud request timed out.';
  }
  if (error instanceof Error) {
    const cause = error.cause;
    const code =
      cause instanceof Error && 'code' in cause && typeof cause.code === 'string'
        ? ` (${cause.code})`
        : '';
    return `Unexpected ${error.name}${code}; no further detail is shown to keep output free of personal data.`;
  }
  return 'Unexpected non-error failure.';
}
