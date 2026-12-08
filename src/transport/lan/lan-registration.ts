import http from 'node:http';
import { LAN_LOCAL_URI } from '@/lib/constants';

export interface LanRegistrationOptions {
  dsn: string;
  deviceIp: string;
  advertiseIp: string;
  listenPort: number;
  notify?: number; // default 1
}

interface MakeHttpRequestOptions {
  ip: string;
  method: string;
  path: string;
  body: Record<string, unknown>;
  opLabel: string;
}

function makeHttpRequest(options: MakeHttpRequestOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(options.body);
    const req = http.request(
      {
        hostname: options.ip,
        port: 80,
        path: options.path,
        method: options.method,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyStr),
          Connection: 'close',
        },
      },
      (res) => {
        let responseBody = '';
        res.on('data', (chunk) => {
          responseBody += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve();
          } else {
            reject(
              new Error(
                `Failed to ${options.opLabel}: ${res.statusCode} ${res.statusMessage} [http://${options.ip}${options.path}] ${responseBody}`,
              ),
            );
          }
        });
      },
    );

    req.on('error', (err) => {
      reject(new Error(`Failed to ${options.opLabel} (network error): ${err.message}`));
    });

    req.write(bodyStr);
    req.end();
  });
}

/** Registers the controller with the Ayla device via HTTP POST to establish a LAN session. */
export async function registerController(options: LanRegistrationOptions): Promise<void> {
  const notify = options.notify ?? 1;
  const path = `/local_reg.json?dsn=${options.dsn}`;
  const body = {
    local_reg: {
      ip: options.advertiseIp,
      port: options.listenPort,
      uri: LAN_LOCAL_URI,
      notify,
    },
  };

  await makeHttpRequest({
    ip: options.deviceIp,
    method: 'POST',
    path,
    body,
    opLabel: 'register controller',
  });
}

/** Sends a keep-alive ping to the Ayla device via HTTP PUT to maintain the LAN session. */
export async function sendKeepAlive(options: Omit<LanRegistrationOptions, 'dsn'>): Promise<void> {
  const notify = options.notify ?? 1;
  const path = `/local_reg.json`;
  const body = {
    local_reg: {
      ip: options.advertiseIp,
      port: options.listenPort,
      uri: LAN_LOCAL_URI,
      notify,
    },
  };

  await makeHttpRequest({
    ip: options.deviceIp,
    method: 'PUT',
    path,
    body,
    opLabel: 'send keep-alive',
  });
}
