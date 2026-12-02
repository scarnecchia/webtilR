// pattern: Imperative Shell
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTile, filesBelow, PART_LIMIT, TOTAL_LIMIT, ROOT, sha256 } from './build-tile.mjs';
import { gunzipSync } from 'node:zlib';

export async function checkTile(directory = join(ROOT, 'dist-tile')) {
  const pins = JSON.parse(await readFile(join(ROOT, 'scripts/pins.json'), 'utf8'));
  const archive = join(ROOT, '.cache', `webr-${pins.webr.version}.tar.gz`);
  const archiveBytes = await readFile(archive);
  assert.equal(archiveBytes.length, pins.webr.size, 'runtime archive size');
  assert.equal(sha256(archiveBytes), pins.webr.sha256, 'runtime archive checksum');
  const upstreamR = execFileSync('tar', ['-xOzf', archive, `${pins.webr.prefix}R.js`], { maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  assert.equal(upstreamR.length, pins.webr.files['R.js'].size, 'upstream R.js size');
  assert.equal(sha256(upstreamR), pins.webr.files['R.js'].sha256, 'upstream R.js checksum');
  // Derive the permitted output independently of the build's transformation.
  const replacements = [
    ['readBinary=url=>{var xhr=new XMLHttpRequest;xhr.open("GET",url,false);xhr.responseType="arraybuffer";xhr.send(null);return new Uint8Array(xhr.response)}', 'readBinary=url=>globalThis.webtilrReadPreloaded(url).slice()'],
    ['  let fn = ENVIRONMENT_IS_NODE ? FS.createPreloadedFile : FS.createLazyFile;', `  Module.downloadFileContent = (url) => ({ status: 200, response: globalThis.webtilrReadPreloaded(url).slice().buffer });
  let fn = (dir, file, url, read, write) => FS.createDataFile(dir, file, globalThis.webtilrReadPreloaded(url), read, write);`],
  ];
  let expectedR = upstreamR.toString('utf8');
  for (const [anchor, replacement] of replacements) {
    assert.equal(expectedR.split(anchor).length, 2, 'unique upstream R.js transformation anchor');
    expectedR = expectedR.replace(anchor, replacement);
  }
  const omitted = Object.keys(pins.webr.files).filter((name) => name.startsWith('vfs/') && (/\/(?:doc|help|html|demo)\.(?:data\.gz|js\.metadata)$/.test(name) || /\/translations[/.]/.test(name)));
  expectedR = expectedR.split('\n').filter((line) => !(/^(loadImage|loadFile)\(/.test(line) && omitted.some((name) => line.includes(`'${name}'`)))).join('\n');
  const derivedR = Buffer.from(expectedR);
  const index = JSON.parse(await readFile(join(directory, 'webr/parts.json'), 'utf8'));
  const expectedFiles = ['manifest.json', 'webr/parts.json', 'webr/preload.json', 'webr/webr-worker.js'];
  const expectedPreload = {};
  const expectedSplit = [];
  for (const [name, sourcePin] of Object.entries(pins.webr.files)) {
    if (omitted.includes(name)) continue;
    if (name.startsWith('vfs/') || name.endsWith('.so')) expectedPreload[`/webr/${name}`] = sourcePin;
    const pin = name === 'R.js' ? { size: derivedR.length, sha256: sha256(derivedR) } : sourcePin;
    const path = `webr/${name === 'webr-worker.js' ? 'webr-worker-core.js' : name}`;
    if (pin.size > PART_LIMIT) {
      expectedSplit.push(`/${path}`);
      const entry = index[`/${path}`];
      assert.ok(entry, `missing split index: ${path}`);
      assert.equal(entry.size, pin.size, `split size: ${path}`);
      assert.equal(entry.sha256, pin.sha256, `split checksum pin: ${path}`);
      const compressed = name === 'R.wasm';
      if (compressed) {
        assert.equal(entry.encoding, 'gzip', 'wasm encoding');
        assert.ok(Number.isSafeInteger(entry.encodedSize) && entry.encodedSize > 0 && entry.encodedSize <= TOTAL_LIMIT, 'encoded size bounds');
        assert.match(entry.encodedSha256, /^[a-f0-9]{64}$/, 'encoded hash');
      } else {
        assert.equal(entry.encoding, undefined, 'unexpected encoding');
        assert.equal(entry.encodedSize, undefined, 'unexpected encoded size');
        assert.equal(entry.encodedSha256, undefined, 'unexpected encoded hash');
      }
      const storedSize = compressed ? entry.encodedSize : pin.size;
      assert.equal(entry.parts.length, Math.ceil(storedSize / PART_LIMIT), `part count: ${path}`);
      const chunks = [];
      for (let i = 0; i < entry.parts.length; i++) {
        const expected = `/webr/parts/${path.slice(5)}/${path.split('/').at(-1)}${compressed ? '.gz' : ''}.${String(i).padStart(3, '0')}.part`;
        assert.equal(entry.parts[i], expected, `part order/path: ${path}`);
        const bytes = await readFile(join(directory, expected));
        assert.equal(bytes.length, Math.min(PART_LIMIT, storedSize - i * PART_LIMIT), `part size: ${expected}`);
        chunks.push(bytes);
        expectedFiles.push(expected.slice(1));
      }
      let reassembled = Buffer.concat(chunks);
      if (compressed) {
        assert.equal(sha256(reassembled), entry.encodedSha256, `encoded checksum: ${path}`);
        reassembled = gunzipSync(reassembled, { maxOutputLength: pin.size });
      }
      assert.equal(reassembled.length, entry.size, `reassembled size: ${path}`);
      assert.equal(sha256(reassembled), entry.sha256, `reassembled checksum: ${path}`);
    } else {
      const bytes = await readFile(join(directory, path));
      assert.equal(bytes.length, pin.size, `runtime size: ${path}`);
      assert.equal(sha256(bytes), pin.sha256, `runtime checksum: ${path}`);
      expectedFiles.push(path);
    }
  }
  assert.deepEqual(Object.keys(index).sort(), expectedSplit.sort(), 'split index coverage');
  assert.equal(await readFile(join(directory, 'webr/preload.json'), 'utf8'), `${JSON.stringify(expectedPreload, null, 2)}\n`, 'preload index coverage, pins, and deterministic encoding');
  const appFiles = await filesBelow(join(ROOT, 'tile-src'));
  for (const path of appFiles) {
    const bytes = await readFile(join(directory, path));
    assert.deepEqual(bytes, await readFile(join(ROOT, 'tile-src', path)), `app copy: ${path}`);
    expectedFiles.push(path);
  }
  assert.deepEqual(await readFile(join(directory, 'webr/webr-worker.js')), await readFile(join(ROOT, 'scripts/webr-worker.js')), 'worker wrapper copy');
  assert.deepEqual(await filesBelow(directory), expectedFiles.sort(), 'exact build inventory');
  for (const path of [...appFiles, 'manifest.json']) {
    if (!/\.(?:html|css|js|mjs|json|csv|txt|svg)$/.test(path)) continue;
    let source = await readFile(join(directory, path), 'utf8');
    // Remove only full comment lines (not URL-like strings inside executable code).
    source = source.replace(/^\s*\/\/[^\n]*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
    assert.ok(!/https?:\/\//i.test(source), `remote URL in app resource: ${path}`);
  }
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.sizing, { width: 560, height: 420, fit: 'height' });
  assert.deepEqual(manifest.categories, ['tools', 'science']);
  assert.deepEqual(Object.keys(manifest.resources).sort(), expectedFiles.filter(path => path !== 'manifest.json').map(path => path === 'index.html' ? '/' : `/${path}`).sort(), 'manifest resource inventory');
  let total = 0;
  for (const path of expectedFiles) {
    const size = (await readFile(join(directory, path))).length;
    assert.ok(size <= PART_LIMIT, `resource exceeds 4.5 MiB: ${path}`);
    total += size;
  }
  assert.ok(total <= TOTAL_LIMIT, `tile exceeds 25 MiB: ${total} bytes`);
  console.log(`checked ${directory}: ${expectedFiles.length} resources, ${total} bytes (${(total / 1024 ** 2).toFixed(2)} MiB), ${TOTAL_LIMIT - total} bytes headroom`);
}

async function main() {
  await checkTile();
  if (!process.argv.includes('--repro')) return;
  const directories = [join(ROOT, '.cache/repro-a'), join(ROOT, '.cache/repro-b')];
  try {
    for (const directory of directories) { await buildTile(directory); await checkTile(directory); }
    const files = await filesBelow(directories[0]);
    assert.deepEqual(files, await filesBelow(directories[1]));
    const { createHash } = await import('node:crypto');
    // Raw CIDv1: identical resource bytes imply identical upload resource CIDs.
    for (const path of files) {
      const [first, second] = await Promise.all(directories.map((directory) => readFile(join(directory, path))));
      assert.deepEqual(first, second, `reproducible bytes: ${path}`);
      // CID multihash is SHA-256; verify its complete raw CID byte representation.
      const a = Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), createHash('sha256').update(first).digest()]);
      const b = Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), createHash('sha256').update(second).digest()]);
      assert.deepEqual(a, b, `reproducible CID: ${path}`);
    }
    console.log(`reproducibility passed: ${files.length} byte-identical resources and raw CIDs`);
  } finally { for (const directory of directories) await rm(directory, { recursive: true, force: true }); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`check failed: ${error.message}`); process.exitCode = 1; });
}
