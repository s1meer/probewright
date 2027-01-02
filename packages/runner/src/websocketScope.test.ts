import * as http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { parseQaConfig } from '@probewright/core';
import {
  hostResolverRules,
  openScopedSession,
  type ScopedSession,
} from './browser.js';

const servers: http.Server[] = [];
const sockets: Socket[] = [];
let session: ScopedSession | undefined;

afterEach(async () => {
  await session?.close();
  session = undefined;
  sockets.splice(0).forEach((s) => s.destroy());
  await Promise.all(
    servers.splice(0).map((s) => new Promise((done) => s.close(done))),
  );
});

// Counts TCP connections and completes WebSocket handshakes.
async function listen(host: string, html: () => string, workerJs = () => '') {
  const seen = { connections: 0, upgrades: 0 };
  const server = http.createServer((req, res) => {
    const isWorker = req.url === '/worker.js';
    res.setHeader('content-type', isWorker ? 'text/javascript' : 'text/html');
    res.end(isWorker ? workerJs() : html());
  });
  server.on('connection', (socket) => {
    seen.connections += 1;
    sockets.push(socket);
  });
  server.on('upgrade', (req, socket) => {
    seen.upgrades += 1;
    const accept = createHash('sha1')
      .update(
        `${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`,
      )
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
  });
  await new Promise<void>((done) => server.listen(0, host, done));
  servers.push(server);
  return { seen, port: (server.address() as AddressInfo).port };
}

function open() {
  return openScopedSession(
    parseQaConfig({
      baseUrl: 'http://localhost',
      scope: { allowedHosts: ['localhost'], authorizedBy: 'test' },
      models: {
        planner: { provider: 'fake', model: 'fake' },
        writer: { provider: 'fake', model: 'fake' },
        judge: { provider: 'fake', model: 'fake' },
      },
    }),
  );
}

const pause = () => new Promise((done) => setTimeout(done, 1000));

describe('websocket scope guard', () => {
  it('reports an off-scope websocket and never connects to it', async () => {
    const off = await listen('127.0.0.1', () => '');
    const app = await listen(
      'localhost',
      () => `<script>new WebSocket('ws://127.0.0.1:${off.port}/x')</script>`,
    );
    session = await open();
    const run = async () => {
      await session!.runAction({
        kind: 'navigate',
        url: `http://localhost:${app.port}/`,
      });
      await pause();
      await session!.runAction({ kind: 'press', key: 'Tab' });
    };
    await expect(run()).rejects.toThrow('off-scope websocket');
    expect(off.seen.connections).toBe(0);
  });

  it('blocks off-scope websockets opened by web workers', async () => {
    const off = await listen('127.0.0.1', () => '');
    const socket = () => `new WebSocket('ws://127.0.0.1:${off.port}/x')`;
    const app = await listen(
      'localhost',
      () =>
        `<script>new Worker('/worker.js');new Worker(URL.createObjectURL(new Blob([${JSON.stringify(socket())}])))</script>`,
      socket,
    );
    session = await open();
    await session.runAction({
      kind: 'navigate',
      url: `http://localhost:${app.port}/`,
    });
    await pause();
    expect(off.seen.connections).toBe(0);
  });

  it('still connects an in-scope websocket', async () => {
    const app = await listen(
      'localhost',
      () =>
        `<script>const s=new WebSocket('ws://'+location.host);s.onopen=()=>document.body.append('socket open')</script><body></body>`,
    );
    session = await open();
    // Chromium separately gates loopback sockets behind a permission.
    await session.page.context().grantPermissions(['local-network-access']);
    await session.runAction({
      kind: 'navigate',
      url: `http://localhost:${app.port}/`,
    });
    await session.page.getByText('socket open').waitFor({ timeout: 3000 });
    expect(app.seen.upgrades).toBe(1);
  });

  it('builds resolver rules without letting an entry add its own', () => {
    expect(
      hostResolverRules(['a.test', '*.b.test', '[::1]', 'x, MAP * 1.2.3.4']),
    ).toBe('MAP * ~NOTFOUND, EXCLUDE a.test, EXCLUDE *.b.test, EXCLUDE ::1');
  });
});
