import { test, expect } from '@playwright/test';
import { readFile, cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { checkTile } from '../scripts/check-tile.mjs';
import { sha256 } from '../scripts/build-tile.mjs';

const worker = await readFile(new URL('../scripts/webr-worker.js', import.meta.url), 'utf8');
const raw = Buffer.from('verified wasm test payload');
const gzip = gzipSync(raw);
const part = '/webr/parts/test/000.part';

async function boot(entryUpdates = {}, payload = gzip, overrides = {}) {
  const entry = { size: raw.length, sha256: sha256(raw), encoding: 'gzip', encodedSize: payload.length, encodedSha256: sha256(payload), parts: [part], ...entryUpdates };
  let imports = 0;
  let requests = 0;
  let finish;
  const result = new Promise((resolve) => { finish = resolve; });
  const self = {
    location: new URL('http://tile.test/webr/webr-worker.js'),
    XMLHttpRequest: class {},
    fetch: async (input) => {
      const path = new URL(input, self.location).pathname;
      requests++;
      if (overrides[path]) return overrides[path]();
      if (path === '/webr/parts.json') return Response.json({ '/webr/R.wasm': entry });
      if (path === '/webr/preload.json') return Response.json({});
      if (path === part) return new Response(payload);
      throw new Error(`unexpected request: ${path}`);
    },
  };
  const context = createContext({ self, URL, Request, Response, Blob, DecompressionStream, Uint8Array, TextDecoder, Map, Set, crypto: webcrypto, WebAssembly: { instantiateStreaming: WebAssembly.instantiateStreaming }, console: { error: (_message, error) => finish(error.message) }, setTimeout: () => {}, queueMicrotask,
    importScripts: () => { imports++; self.onmessage = () => finish('ready'); },
  });
  runInContext(worker, context);
  self.onmessage({ data: 'init' });
  return { message: await result, imports, requests };
}

test('compressed worker verifies a gzip roundtrip and replays buffered init', async () => {
  expect(await boot()).toEqual({ message: 'ready', imports: 1, requests: 3 });
});

for (const [name, updates, payload, expected] of [
  ['encoded corruption', { encodedSha256: '0'.repeat(64) }, gzip, /encoded resource checksum mismatch/],
  ['invalid gzip with valid encoded checksum', {}, Buffer.from('not gzip'), /header|compression|gzip|data/i],
  ['decompressed overflow', { size: raw.length - 1 }, gzip, /exceeds declared size/],
  ['decompressed underflow', { size: raw.length + 1 }, gzip, /resource checksum mismatch/],
  ['decoded checksum mismatch', { sha256: '0'.repeat(64) }, gzip, /resource checksum mismatch/],
  ['unbounded encoded allocation', { encodedSize: 26_214_401 }, gzip, /invalid split resource/],
  ['unsupported encoding', { encoding: 'br' }, gzip, /invalid split resource/],
  ['missing encoded checksum', { encodedSha256: undefined }, gzip, /invalid split resource/],
]) {
  test(`compressed worker rejects ${name} before importing core`, async () => {
    const result = await boot(updates, payload);
    expect(result.message).toMatch(expected);
    expect(result.imports).toBe(0);
    if (/invalid split resource/.test(result.message)) expect(result.requests).toBe(1);
  });
}

test('worker rejects oversized content length without reading the body', async () => {
  let read = false;
  const result = await boot({}, gzip, { [part]: () => ({ ok: true, headers: new Headers({ 'content-length': String(gzip.length + 1) }), get body() { read = true; throw new Error('body read'); } }) });
  expect(result.message).toMatch(/response exceeds byte limit/);
  expect(read).toBe(false);
  expect(result.imports).toBe(0);
});

test('worker cancels an oversized stream while reading', async () => {
  let cancelled = false;
  const stream = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(gzip.length)); }, cancel() { cancelled = true; } });
  const result = await boot({}, gzip, { [part]: () => new Response(stream) });
  expect(result.message).toMatch(/response exceeds byte limit/);
  expect(cancelled).toBe(true);
  expect(result.imports).toBe(0);
});

test('worker rejects an oversized index before parsing', async () => {
  const result = await boot({}, gzip, { '/webr/parts.json': () => new Response('invalid', { headers: { 'content-length': '4718593' } }) });
  expect(result.message).toMatch(/response exceeds byte limit/);
  expect(result.imports).toBe(0);
});

test('worker enforces the preload cache entry budget', async () => {
  const entries = Object.fromEntries(Array.from({ length: 1024 }, (_, i) => [`/webr/vfs/${i}`, { size: 1, sha256: sha256(Buffer.from([0])) }]));
  const result = await boot({}, gzip, { '/webr/preload.json': () => Response.json(entries), ...Object.fromEntries(Object.keys(entries).map(path => [path, () => new Response(new Uint8Array([0]))])) });
  expect(result.message).toMatch(/preload cache limit exceeded/);
  expect(result.imports).toBe(0);
});

test('worker rejects backslash traversal before fetching it', async () => {
  const result = await boot({}, gzip, { '/webr/preload.json': () => Response.json({ '/webr/vfs/..\\\\escape': { size: 1, sha256: '0'.repeat(64) } }) });
  expect(result.message).toMatch(/invalid preload resource/);
  expect(result.requests).toBe(3);
  expect(result.imports).toBe(0);
});

test('inventory checker rejects a corrupted compressed part', async () => {
  const directory = await mkdtemp(new URL('../.cache/corruption-', import.meta.url));
  try {
    await cp(new URL('../dist-tile', import.meta.url), directory, { recursive: true });
    const index = JSON.parse(await readFile(`${directory}/webr/parts.json`, 'utf8'));
    const path = directory + index['/webr/R.wasm'].parts[0];
    const bytes = await readFile(path);
    bytes[100] ^= 1;
    await writeFile(path, bytes);
    await expect(checkTile(directory)).rejects.toThrow(/encoded checksum/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
