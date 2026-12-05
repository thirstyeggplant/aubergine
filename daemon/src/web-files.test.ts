import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Settings } from '@aubergine/shared';
import { ASSET_CACHE, buildServer } from './server';
import { TmuxRuntime } from './runtime/tmux-runtime';
import { Sessions } from './sessions';
import { StateHub } from './state-hub';
import { JsonStore } from './store/json-store';
import { destroyTmuxServer, testSocketName } from './test-support';
import { loadOrCreateToken } from './token';

/**
 * How the page's own files are sent: a file under `assets/` is kept by a browser for good, and sent as the build
 * compressed it to a browser that takes that; the page itself is asked for each time. Every file is in a temporary
 * folder of the test's own.
 */

const SOCKET = testSocketName('web-files');
const runtime = new TmuxRuntime({ socket: SOCKET });
const PAGE_HTML = '<!doctype html><html lang="en">\n  <head>\n    <title>Aubergine</title>\n  </head>\n  <body></body>\n</html>\n';
const SCRIPT = `export const words = ${JSON.stringify('a line of the page, said again and again. '.repeat(200))};\n`;

let dir: string;
let app: FastifyInstance;
let port: number;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'aubergine-web-files-'));
  const token = await loadOrCreateToken(dir);
  const store = new JsonStore(dir);
  const hub = new StateHub(await store.load(), store);
  const web = path.join(dir, 'web');
  await mkdir(path.join(web, 'assets'), { recursive: true });
  await writeFile(path.join(web, 'index.html'), PAGE_HTML);
  await writeFile(path.join(web, 'manifest.webmanifest'), '{}');
  await writeFile(path.join(web, 'assets', 'app.js'), SCRIPT);
  await writeFile(path.join(web, 'assets', 'app.js.br'), brotliCompressSync(Buffer.from(SCRIPT)));
  await writeFile(path.join(web, 'assets', 'app.js.gz'), gzipSync(Buffer.from(SCRIPT)));
  await writeFile(path.join(web, 'assets', 'plain.css'), 'body { margin: 0; }\n');
  app = await buildServer({
    hub,
    sessions: new Sessions(hub, runtime, {}),
    runtime,
    settings: async () => Settings.parse({}),
    token,
    devOrigin: null,
    webDist: web,
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
});

afterEach(async () => {
  await app?.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

afterAll(async () => {
  await destroyTmuxServer(runtime, SOCKET);
});

const ask = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers: { host: `127.0.0.1:${port}`, ...headers } });

describe("the page's own files", () => {
  it('sends a file under assets/ to be kept for good', async () => {
    const answer = await ask('/assets/app.js');
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['cache-control']).toBe(ASSET_CACHE);
    expect(ASSET_CACHE).toContain('immutable');
    expect(answer.headers['content-encoding']).toBeUndefined();
    expect(answer.body).toBe(SCRIPT);
  });

  it('sends the compressed file to a browser that takes it, and says the answer depends on that', async () => {
    const br = await ask('/assets/app.js', { 'accept-encoding': 'gzip, deflate, br' });
    expect(br.headers['content-encoding']).toBe('br');
    expect(br.headers['content-type']).toMatch(/javascript/);
    expect(br.headers['cache-control']).toBe(ASSET_CACHE);
    expect(String(br.headers.vary)).toMatch(/accept-encoding/i);
    expect(brotliDecompressSync(br.rawPayload).toString('utf8')).toBe(SCRIPT);
    expect(br.rawPayload.length).toBeLessThan(SCRIPT.length / 5);

    const gz = await ask('/assets/app.js', { 'accept-encoding': 'gzip' });
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gz.rawPayload).toString('utf8')).toBe(SCRIPT);
  });

  it('sends a file that was not compressed as it is', async () => {
    const answer = await ask('/assets/plain.css', { 'accept-encoding': 'gzip, br' });
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['content-encoding']).toBeUndefined();
    expect(answer.body).toBe('body { margin: 0; }\n');
  });

  it('asks again each time for the page and for a file with no hash in its name', async () => {
    expect((await ask('/')).headers['cache-control']).toBe('no-cache');
    expect(String((await ask('/manifest.webmanifest')).headers['cache-control'])).not.toContain('immutable');
  });
});
