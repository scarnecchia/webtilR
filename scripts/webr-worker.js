// pattern: Imperative Shell
// Tile CSP permits only file-backed workers; webR requests this exact filename.
// Buffer init before the first await: webR posts it without a ready handshake.
const pendingMessages = [];
self.onmessage = (event) => pendingMessages.push(event);

(async () => {
  const nativeFetch = self.fetch.bind(self);
  const NativeXHR = self.XMLHttpRequest;
  const cache = new Map();
  const resourceLimit = 4.5 * 1024 * 1024;
  const cacheLimit = 64 * 1024 * 1024;
  const entryLimit = 1024;
  let cacheBytes = 0;
  let cacheEntries = 0;
  function reserve(size) {
    if (++cacheEntries > entryLimit || (cacheBytes += size) > cacheLimit) throw new Error('preload cache limit exceeded');
  }
  async function readBounded(response, limit) {
    const length = response.headers.get('content-length');
    if (length !== null && /^\d+$/.test(length) && Number(length) > limit) throw new Error('response exceeds byte limit');
    if (!response.body) return new Uint8Array();
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw new Error('response exceeds byte limit');
        chunks.push(value);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  }
  async function readIndex(response) {
    return JSON.parse(new TextDecoder().decode(await readBounded(response, resourceLimit)));
  }
  const indexResponse = await nativeFetch('/webr/parts.json');
  if (!indexResponse.ok) throw new Error(`parts index returned ${indexResponse.status}`);
  const index = await readIndex(indexResponse);
  for (const [path, entry] of Object.entries(index)) {
    const compressed = entry.encoding === 'gzip';
    const storedSize = compressed ? entry.encodedSize : entry.size;
    if (!/^\/webr\/[A-Za-z0-9._/-]+$/.test(path) || path.split('/').includes('..') || !Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > 25 * 1024 * 1024 || !Array.isArray(entry.parts) || !entry.parts.length || !/^[a-f0-9]{64}$/.test(entry.sha256)
      || (entry.encoding !== undefined && !compressed) || !Number.isSafeInteger(storedSize) || storedSize <= 0 || storedSize > 25 * 1024 * 1024
      || (compressed && !/^[a-f0-9]{64}$/.test(entry.encodedSha256)) || (!compressed && (entry.encodedSize !== undefined || entry.encodedSha256 !== undefined))
      || entry.parts.length !== Math.ceil(storedSize / (4.5 * 1024 * 1024)) || new Set(entry.parts).size !== entry.parts.length) {
      throw new Error(`invalid split resource: ${path}`);
    }
    reserve(entry.size);
    let bytes = new Uint8Array(storedSize);
    let offset = 0;
    for (const part of entry.parts) {
      if (typeof part !== 'string' || !/^\/webr\/parts\/[A-Za-z0-9._/-]+$/.test(part) || part.split('/').includes('..')) throw new Error('invalid part URL');
      const url = new URL(part, self.location.href);
      if (url.origin !== self.location.origin || !url.pathname.startsWith('/webr/parts/')) throw new Error('invalid part URL');
      const response = await nativeFetch(url);
      if (!response.ok) throw new Error(`part ${part} returned ${response.status}`);
      const chunk = await readBounded(response, Math.min(resourceLimit, storedSize - offset));
      if (!chunk.length || chunk.length > 4.5 * 1024 * 1024 || offset + chunk.length > bytes.length) throw new Error(`invalid part size: ${part}`);
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset !== storedSize) throw new Error(`resource size mismatch: ${path}`);
    if (compressed) {
      const encodedHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (encodedHash !== entry.encodedSha256) throw new Error(`encoded resource checksum mismatch: ${path}`);
      const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      const decoded = new Uint8Array(entry.size);
      offset = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (offset + value.length > decoded.length) throw new Error(`decompressed resource exceeds declared size: ${path}`);
          decoded.set(value, offset);
          offset += value.length;
        }
      } catch (error) {
        await reader.cancel().catch(() => {});
        throw new Error(`failed to decompress resource ${path}: ${error.message || 'invalid gzip stream'}`);
      } finally { reader.releaseLock(); }
      bytes = decoded;
    }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
    if (offset !== entry.size || hash !== entry.sha256) throw new Error(`resource checksum mismatch: ${path}`);
    cache.set(path, bytes);
  }
  const preloadResponse = await nativeFetch('/webr/preload.json');
  if (!preloadResponse.ok) throw new Error(`preload index returned ${preloadResponse.status}`);
  const preload = await readIndex(preloadResponse);
  // Preload compressed images too: their later synchronous mount must be memory-only.
  // Limit concurrency so the tile host is not flooded with requests during boot.
  const entries = Object.entries(preload);
  let nextEntry = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (nextEntry < entries.length) {
      const [path, entry] = entries[nextEntry++];
      const url = new URL(path, self.location.href);
      if (path.includes('\\') || url.origin !== self.location.origin || url.pathname !== path || url.search || url.hash || (!path.startsWith('/webr/vfs/') && !['/webr/libRblas.so', '/webr/libRlapack.so'].includes(path)) || path.split('/').includes('..') || !Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > 25 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error(`invalid preload resource: ${path}`);
      let bytes = cache.get(path);
      if (!bytes) {
        if (entry.size > resourceLimit) throw new Error(`invalid preload resource: ${path}`);
        reserve(entry.size);
        const response = await nativeFetch(url);
        if (!response.ok) throw new Error(`preload ${path} returned ${response.status}`);
        bytes = await readBounded(response, entry.size);
      }
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (bytes.length !== entry.size || hash !== entry.sha256) throw new Error(`preload checksum mismatch: ${path}`);
      cache.set(path, bytes);
    }
  }));
  self.webtilrReadPreloaded = (input) => {
    const url = new URL(input, self.location.href);
    const bytes = url.origin === self.location.origin && cache.get(url.pathname);
    if (!bytes) throw new Error(`resource was not preloaded: ${url.pathname}`);
    return bytes;
  };
  self.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, self.location.href);
    const bytes = url.origin === self.location.origin && cache.get(url.pathname);
    if (!bytes) return nativeFetch(input, options);
    return new Response(bytes, { headers: { 'content-type': url.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } });
  };
  // Hosts refuse synchronous XHR. Never turn a sync request into network I/O.
  self.XMLHttpRequest = class extends NativeXHR {
    open(method, url, async = true, ...rest) {
      if (!async) throw new Error('synchronous XHR is unavailable in this tile');
      const resolved = new URL(url, self.location.href);
      this.cachedPath = resolved.origin === self.location.origin && cache.has(resolved.pathname) ? resolved.pathname : null;
      if (!this.cachedPath) return super.open(method, url, async, ...rest);
      if (method.toUpperCase() !== 'GET') throw new Error('split resources support GET only');
      Object.defineProperty(this, 'readyState', { configurable: true, value: 1 });
    }
    send(body) {
      if (!this.cachedPath) return super.send(body);
      queueMicrotask(() => {
        const bytes = cache.get(this.cachedPath);
        const response = this.responseType === 'arraybuffer' ? bytes.slice().buffer : new TextDecoder().decode(bytes);
        for (const [key, value] of Object.entries({ status: 200, statusText: 'OK', readyState: 4, response, responseURL: new URL(this.cachedPath, self.location.href).href })) {
          Object.defineProperty(this, key, { configurable: true, value });
        }
        if (!this.responseType || this.responseType === 'text') Object.defineProperty(this, 'responseText', { configurable: true, value: response });
        for (const type of ['readystatechange', 'load', 'loadend']) {
          const event = new Event(type);
          this.dispatchEvent(event);
        }
      });
    }
  };
  const instantiateStreaming = WebAssembly.instantiateStreaming.bind(WebAssembly);
  WebAssembly.instantiateStreaming = async (response, imports) => {
    const resolved = await response;
    // The cached response already has the MIME type required for streaming.
    return instantiateStreaming(resolved, imports);
  };
  importScripts('/webr/webr-worker-core.js');
  const coreHandler = self.onmessage;
  if (typeof coreHandler !== 'function') throw new Error('webR worker did not install a message handler');
  for (const event of pendingMessages.splice(0)) coreHandler.call(self, event);
})().catch((error) => {
  // The application's boot timeout supplies its static fallback on worker failure.
  console.error('webR worker boot failed', error);
  setTimeout(() => { throw error; });
});
