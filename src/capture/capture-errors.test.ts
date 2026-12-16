import { z } from 'zod';
import { CloudAuthError, CloudRequestError } from '@/cloud/errors';
import { withRequestTimeout } from './capture-api';
import { CaptureUsageError, describeCaptureError } from './capture-errors';

describe('describeCaptureError', () => {
  it('should pass through messages written to be shown', () => {
    expect(describeCaptureError(new CaptureUsageError('Fix the flag.'))).toBe('Fix the flag.');
    expect(describeCaptureError(new CloudAuthError('Sign-in failed: Bad app credentials.'))).toBe(
      'Sign-in failed: Bad app credentials.',
    );
  });

  it('should show only the status of a failed cloud request, not its path', () => {
    const error = new CloudRequestError(502, '/apiv1/dsns/AC000CLARK01/properties.json', 'boom');

    expect(describeCaptureError(error)).toBe('Cloud request failed with status 502.');
  });

  it('should describe a response of the wrong shape without echoing it', () => {
    const result = z.object({ name: z.string() }).safeParse({ name: 42, extra: 'Superman' });

    expect(describeCaptureError(result.error)).toBe(
      'The cloud response did not have the expected shape.',
    );
  });

  it('should describe a timeout', () => {
    expect(describeCaptureError(new DOMException('timed out', 'TimeoutError'))).toBe(
      'The cloud request timed out.',
    );
  });

  it('should reduce an unknown error to its type and system code', () => {
    const error = new Error('contains Superman', { cause: { code: 'ECONNRESET' } });

    expect(describeCaptureError(error)).toContain('Unexpected Error');
    expect(describeCaptureError(error)).not.toContain('Superman');
  });

  it('should handle a thrown non-error', () => {
    expect(describeCaptureError('Superman')).toBe('Unexpected non-error failure.');
  });
});

describe('withRequestTimeout', () => {
  it('should abort a request that never answers', async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });

    await expect(withRequestTimeout(hangingFetch, 10)('https://example.com')).rejects.toMatchObject(
      {
        name: 'TimeoutError',
      },
    );
  });

  it('should keep a caller-supplied abort signal', async () => {
    const controller = new AbortController();
    const echoFetch: typeof fetch = async (_input, init) =>
      Response.json({ isSameSignal: init?.signal === controller.signal });

    const response = await withRequestTimeout(echoFetch, 10)('https://example.com', {
      signal: controller.signal,
    });

    expect(await response.json()).toEqual({ isSameSignal: true });
  });
});
