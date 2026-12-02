// pattern: Mixed (unavoidable)
// CLI orchestration includes validation exercised through injected dependencies.
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync, gunzipSync } from 'node:zlib';
import { omitRuntimeResource, pruneRuntimeDeclarations } from './runtime-policy.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PART_LIMIT = 4.5 * 1024 * 1024;
export const TOTAL_LIMIT = 25 * 1024 * 1024;
export async function filesBelow(directory, prefix = '') {
  const paths = [];
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) paths.push(...await filesBelow(directory, path));
    else if (entry.isFile()) paths.push(path);
    else throw new Error(`unsupported file type: ${path}`);
  }
  return paths.sort();
}
export function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
export async function buildTile(output = join(ROOT, 'dist-tile')) {
  const pins = JSON.parse(await readFile(join(ROOT, 'scripts/pins.json'), 'utf8'));
  const archive = join(ROOT, '.cache', `webr-${pins.webr.version}.tar.gz`);
  await mkdir(dirname(archive), { recursive: true });
  let bytes;
  try { bytes = await readFile(archive); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const response = await fetch(pins.webr.url);
    if (!response.ok) throw new Error(`runtime download returned ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length !== pins.webr.size || sha256(bytes) !== pins.webr.sha256) throw new Error('runtime archive checksum mismatch');
    await writeFile(archive, bytes);
  }
  if (bytes.length !== pins.webr.size || sha256(bytes) !== pins.webr.sha256) throw new Error('runtime archive checksum mismatch');
  const members = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n');
  if (members.some((name) => !name.startsWith(pins.webr.prefix) || name.split('/').includes('..'))) throw new Error('unsafe archive member');
  const staging = await mkdtemp(join(tmpdir(), 'webtilr-build-'));
  try {
    execFileSync('tar', ['-xzf', archive, '-C', staging], { stdio: 'ignore' });
    const extracted = join(staging, pins.webr.prefix);
    if (!Object.keys(pins.webr.files).length) throw new Error('runtime per-file pins are empty');
    const dataset = await readFile(join(ROOT, 'tile-src/data/penguins.csv'));
    if (dataset.length !== pins.dataset.size || sha256(dataset) !== pins.dataset.sha256) throw new Error('dataset checksum mismatch');
    const target = resolve(output);
    if (target === ROOT || !target.startsWith(`${ROOT}/`)) throw new Error('output must be a child of the project directory');
    // Output is always rebuilt cleanly; no stale oversized originals survive.
    await rm(target, { recursive: true, force: true });
    await mkdir(join(target, 'webr'), { recursive: true });
    await cp(join(ROOT, 'tile-src'), target, { recursive: true });
    const parts = {};
    const preload = {};
    for (const [name, expected] of Object.entries(pins.webr.files)) {
      if (name.startsWith('/') || name.split('/').includes('..')) throw new Error(`unsafe runtime path: ${name}`);
      let file = await readFile(join(extracted, name));
      if (file.length !== expected.size || sha256(file) !== expected.sha256) throw new Error(`runtime file checksum mismatch: ${name}`);
      if (omitRuntimeResource(name)) continue;
      if (name.startsWith('vfs/') || name.endsWith('.so')) preload[`/webr/${name}`] = expected;
      if (name === 'R.js') {
        // Verify upstream bytes first, then adapt only the pinned lazy-file hook.
        // R executes synchronously, so its VFS reads must use preloaded memory.
        const anchor = '  let fn = ENVIRONMENT_IS_NODE ? FS.createPreloadedFile : FS.createLazyFile;';
        const binaryAnchor = 'readBinary=url=>{var xhr=new XMLHttpRequest;xhr.open("GET",url,false);xhr.responseType="arraybuffer";xhr.send(null);return new Uint8Array(xhr.response)}';
        let source = pruneRuntimeDeclarations(file.toString('utf8'), Object.keys(pins.webr.files).filter(omitRuntimeResource));
        if (source.split(binaryAnchor).length !== 2) throw new Error('unsupported R.js binary loader hook');
        source = source.replace(binaryAnchor, 'readBinary=url=>globalThis.webtilrReadPreloaded(url).slice()');
        if (source.split(anchor).length !== 2) throw new Error('unsupported R.js lazy filesystem hook');
        file = Buffer.from(source.replace(anchor, `  Module.downloadFileContent = (url) => ({ status: 200, response: globalThis.webtilrReadPreloaded(url).slice().buffer });
  let fn = (dir, file, url, read, write) => FS.createDataFile(dir, file, globalThis.webtilrReadPreloaded(url), read, write);`));
      }
      const relative = name === 'webr-worker.js' ? 'webr-worker-core.js' : name;
      const originalPath = `/webr/${relative}`;
      const original = { size: file.length, sha256: sha256(file) };
      const encoded = name === 'R.wasm' ? gzipSync(file, { level: 9 }) : file;
      if (name === 'R.wasm' && !gunzipSync(encoded, { maxOutputLength: file.length }).equals(file)) throw new Error('wasm compression roundtrip mismatch');
      if (encoded.length > PART_LIMIT) {
        file = encoded;
        const paths = [];
        for (let offset = 0, number = 0; offset < file.length; offset += PART_LIMIT, number++) {
          const path = `/webr/parts/${relative}/${relative.split('/').at(-1)}${name === 'R.wasm' ? '.gz' : ''}.${String(number).padStart(3, '0')}.part`;
          await mkdir(dirname(join(target, path)), { recursive: true });
          await writeFile(join(target, path), file.subarray(offset, offset + PART_LIMIT));
          paths.push(path);
        }
        parts[originalPath] = { ...original, parts: paths, ...(name === 'R.wasm' ? { encoding: 'gzip', encodedSize: file.length, encodedSha256: sha256(file) } : {}) };
      } else {
        await mkdir(dirname(join(target, originalPath)), { recursive: true });
        await writeFile(join(target, originalPath), file);
      }
    }
    await cp(join(ROOT, 'scripts/webr-worker.js'), join(target, 'webr/webr-worker.js'));
    await writeFile(join(target, 'webr/parts.json'), `${JSON.stringify(parts, null, 2)}\n`);
    await writeFile(join(target, 'webr/preload.json'), `${JSON.stringify(preload, null, 2)}\n`);
    const resourceFiles = await filesBelow(target);
    const manifestResources = Object.fromEntries(resourceFiles.map(path => [path === 'index.html' ? '/' : `/${path}`, {}]));
    await writeFile(join(target, 'manifest.json'), `${JSON.stringify({ name: 'R in a tile', description: 'Explore Palmer penguins with R, running entirely inside this tile.', sizing: { width: 560, height: 420, fit: 'height' }, categories: ['tools', 'science'], resources: manifestResources }, null, 2)}\n`);
    let total = 0;
    const resources = await filesBelow(target);
    for (const path of resources) {
      const size = (await readFile(join(target, path))).length;
      if (size > PART_LIMIT) throw new Error(`resource exceeds 4.5 MiB: ${path}`);
      total += size;
    }
    if (total > TOTAL_LIMIT) throw new Error(`tile exceeds 25 MiB: ${total} bytes`);
    console.log(`built ${target}: ${resources.length} resources, ${total} bytes (${(total / 1024 ** 2).toFixed(2)} MiB)`);
    return target;
  } finally { await rm(staging, { recursive: true, force: true }); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildTile().catch((error) => { console.error(`build failed: ${error.message}`); process.exitCode = 1; });
}
