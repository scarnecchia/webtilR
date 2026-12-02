#!/usr/bin/env node
// pattern: Imperative Shell
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { create, CODEC_RAW, CODEC_DCBOR, toString } from '@atcute/cid';
import { encode } from '@atcute/cbor';
import { TilePublisher } from '@dasl/atile/dist/tile-at.js';

const did = 'did:plc:uyqnubfj3qlho6psy6uvvt6u';
const rkey = '3n3nl2mslmc2t';
const uri = `at://${did}/ing.dasl.masl/${rkey}`;
const directory = resolve('dist-tile');
async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  assert.equal(response.status, 200, `GET failed: ${url} (${response.status})`);
  return response;
}
const doc = await (await get(`https://plc.directory/${did}`)).json();
const pds = doc.service.find(service => service.id.endsWith('#atproto_pds')).serviceEndpoint;
assert.equal(new URL(pds).protocol, 'https:');
const endpoint = `${pds}/xrpc/com.atproto.repo.getRecord?${new URLSearchParams({ repo: did, collection: 'ing.dasl.masl', rkey })}`;
const record = await (await get(endpoint)).json();
assert.equal(record.uri, uri);
assert.equal(record.value.$type, 'ing.dasl.masl');
const manifestCid = toString(await create(CODEC_DCBOR, encode(record.value.tile)));
assert.equal(manifestCid, record.value.cid, 'manifest CID mismatch');
assert.equal(record.value.tile.resources['/']['content-type'], 'text/html');
const publisher = new TilePublisher({ tid: rkey });
await publisher.loadFromDirectory(directory);
publisher.validate();
const files = publisher.files;
assert.deepEqual(Object.keys(record.value.tile.resources).sort(), files.map(file => file.resource).sort());
let total = 0;
for (const file of files) {
  const resource = record.value.tile.resources[file.resource];
  const local = await readFile(resolve(directory, file.file));
  assert(local.length <= 5 * 1024 * 1024, `${file.resource}: local >5MiB`);
  assert(local.length <= 4.5 * 1024 * 1024, `${file.resource}: local >4.5MiB`);
  assert.equal(resource.src.size, local.length, `${file.resource}: size mismatch`);
  const cid = toString(await create(CODEC_RAW, local));
  assert.equal(resource.src.ref.$link, cid, `${file.resource}: CID mismatch`);
  const response = await get(`${pds}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did, cid })}`);
  const remote = Buffer.from(await response.arrayBuffer());
  assert(remote.equals(local), `${file.resource}: remote bytes differ`);
  total += remote.length;
}
const final = await (await get(endpoint)).json();
assert.equal(final.cid, record.cid, 'record changed during verification');
console.log(JSON.stringify({ uri, recordCid: record.cid, manifestCid, resources: files.length, totalBytes: total,
  largestBytes: Math.max(...files.map(file => file.size)), rootContentType: record.value.tile.resources['/']['content-type'],
  allRemoteBytesMatch: true, allAtMost5MiB: true, allAtMost4_5MiB: true, pds }, null, 2));
