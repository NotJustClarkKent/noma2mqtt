import { EventEmitter } from 'node:events';
import http from 'node:http';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { registerController, sendKeepAlive } from './lan-registration';

interface MockResponse extends EventEmitter {
  statusCode?: number;
  statusMessage?: string;
}

interface MockRequest extends EventEmitter {
  write: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
}

describe('LanRegistration', () => {
  let mockRequest: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mockRequest = vi
      .spyOn(http, 'request')
      .mockImplementation(
        (
          _options: http.RequestOptions | string,
          cb?: ((_res: http.IncomingMessage) => void) | http.RequestOptions,
        ) => {
          const res = new EventEmitter() as unknown as MockResponse;
          res.statusCode = 200;
          res.statusMessage = 'OK';

          if (typeof cb === 'function') {
            cb(res as unknown as http.IncomingMessage);
          }

          process.nextTick(() => {
            res.emit('data', 'OK');
            res.emit('end');
          });

          const req = new EventEmitter() as unknown as MockRequest;
          req.write = vi.fn();
          req.end = vi.fn();
          return req as unknown as http.ClientRequest;
        },
      );
  });

  afterEach(() => {
    mockRequest.mockRestore();
  });

  it('registerController should POST with dsn and correct body', async () => {
    await registerController({
      dsn: 'test-dsn',
      deviceIp: '10.0.0.1',
      advertiseIp: '10.0.0.2',
      listenPort: 8080,
      notify: 1,
    });

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const callArgs = mockRequest.mock.calls[0]![0] as unknown as http.RequestOptions;
    expect(callArgs.hostname).toBe('10.0.0.1');
    expect(callArgs.method).toBe('POST');
    expect(callArgs.path).toBe('/local_reg.json?dsn=test-dsn');
    expect((callArgs.headers as Record<string, string>)['Connection']).toBe('close');
  });

  it('registerController should default notify to 1', async () => {
    await registerController({
      dsn: 'test-dsn',
      deviceIp: '10.0.0.1',
      advertiseIp: '10.0.0.2',
      listenPort: 8080,
    });

    const reqMock = mockRequest.mock.results[0]!.value;
    const writeArg = reqMock.write.mock.calls[0][0];
    expect(JSON.parse(writeArg).local_reg.notify).toBe(1);
  });

  it('registerController should throw on non-ok response', async () => {
    mockRequest.mockImplementation(
      (
        _options: http.RequestOptions | string,
        cb?: ((_res: http.IncomingMessage) => void) | http.RequestOptions,
      ) => {
        const res = new EventEmitter() as unknown as MockResponse;
        res.statusCode = 500;
        res.statusMessage = 'Internal Server Error';
        if (typeof cb === 'function') cb(res as unknown as http.IncomingMessage);
        process.nextTick(() => {
          res.emit('data', 'Error body');
          res.emit('end');
        });
        const req = new EventEmitter() as unknown as MockRequest;
        req.write = vi.fn();
        req.end = vi.fn();
        return req as unknown as http.ClientRequest;
      },
    );

    await expect(
      registerController({
        dsn: 'test-dsn',
        deviceIp: '10.0.0.1',
        advertiseIp: '10.0.0.2',
        listenPort: 8080,
      }),
    ).rejects.toThrow(
      'Failed to register controller: 500 Internal Server Error [http://10.0.0.1/local_reg.json?dsn=test-dsn] Error body',
    );
  });

  it('sendKeepAlive should PUT without dsn and correct body', async () => {
    await sendKeepAlive({
      deviceIp: '10.0.0.1',
      advertiseIp: '10.0.0.2',
      listenPort: 8080,
      notify: 0,
    });

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const callArgs = mockRequest.mock.calls[0]![0] as unknown as http.RequestOptions;
    expect(callArgs.hostname).toBe('10.0.0.1');
    expect(callArgs.method).toBe('PUT');
    expect(callArgs.path).toBe('/local_reg.json');
  });

  it('sendKeepAlive should throw on non-ok response', async () => {
    mockRequest.mockImplementation(
      (
        _options: http.RequestOptions | string,
        cb?: ((_res: http.IncomingMessage) => void) | http.RequestOptions,
      ) => {
        const res = new EventEmitter() as unknown as MockResponse;
        res.statusCode = 404;
        res.statusMessage = 'Not Found';
        if (typeof cb === 'function') cb(res as unknown as http.IncomingMessage);
        process.nextTick(() => {
          res.emit('end');
        });
        const req = new EventEmitter() as unknown as MockRequest;
        req.write = vi.fn();
        req.end = vi.fn();
        return req as unknown as http.ClientRequest;
      },
    );

    await expect(
      sendKeepAlive({
        deviceIp: '10.0.0.1',
        advertiseIp: '10.0.0.2',
        listenPort: 8080,
      }),
    ).rejects.toThrow('Failed to send keep-alive: 404 Not Found [http://10.0.0.1/local_reg.json] ');
  });
});
