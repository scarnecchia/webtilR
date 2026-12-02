# webtilR

Last verified: 2026-12-02

## Purpose and layout

This proof of concept runs webR inside a self-contained Web Tile.
The tile contains Palmer penguins data, a fixed analysis, and an R editor.

- `tile-src/`: app files, worker wrapper, and bundled data.
- `scripts/`: build, inventory checks, local server, and publication helpers.
- `scripts/pins.json`: immutable source URLs and checksums.
- `dist-tile/`: generated public resources. Keep credentials and development files outside this directory.
- `test/`: publication unit tests and Playwright checks under the replicated tile policy.
- `docs/publish-workflow.md`: operator gates and publication procedure.
- `docs/runtime-size.md`: runtime size reductions and unsupported reference/localization assets.

## Commands

Use the repository root and the package lock.

- `npm ci`: install pinned dependencies.
- `node scripts/build-tile.mjs`: build the tile.
- `node scripts/check-tile.mjs`: check the resource inventory.
- `node scripts/check-tile.mjs --repro`: check reproducible output.
- `node scripts/serve-tile.mjs`: start the local policy harness.
- `node --test test/post-tile.test.mjs test/publish-tile.test.mjs`: run publication unit tests.
- `npx playwright test`: run browser tests.
- `node scripts/post-tile.mjs --help`: show the post helper options.
- `node scripts/publish-tile.mjs --help`: show the verified tile publisher options.

## Contracts

Keep webR pinned to v0.5.9 unless a verified API or loader failure requires the approved alternative.
Abort the build on a checksum mismatch. Do not use a CDN fallback.
Use the actual pinned archive layout (`R.js`, `R.wasm`, and lazy VFS assets), not filenames assumed by the original plan.
Verify upstream checksums before runtime transformations or omissions.
Bundle every supported runtime dependency. The tile must not fetch remote resources.
Keep each resource part at or below 4.5 MiB for the target PDS blob limit; before any upload, `scripts/publish-tile.mjs` also enforces this per-file limit with a recursive `lstat` preflight that rejects symlinks and non-regular entries.
Keep all tile resources within the 25 MiB appmosphe.re loader limit; build, checker, and publisher enforce it, with the publisher preflight counting all files including `manifest.json`. Publisher identifier saves use fsync-before-rename under the atomic lock.
Keep the gzip-compressed split `R.wasm` and the help/docs/demos/translations omissions documented in `docs/runtime-size.md`; first load is roughly 25.6 MB.
Use the PostMessage channel because the real runtime has no SharedArrayBuffer.
Keep the file-backed worker wrapper and its synchronous init-message buffer.
The wrapper must install its buffer before its first await, then replay messages exactly once after the core loads.
Use asynchronous requests. The real runtime refuses synchronous XHR and blob-backed workers.
Keep per-run Shelter cleanup and close consumed ImageBitmaps.

## Publication boundary

Tile publication requires an explicit operator request. Bluesky posting is operator-owned; agents never initiate posts.
The Blastile gate must pass before publication. Local browser checks cannot replace it.
Use `scripts/publish-tile.mjs` for bounded, verified tile creation or CID-guarded updates at the same record key.
It uses serial uploads with timeouts, no automatic retries, and record read-back verification; updates require `--expected-record-cid`.
The post helper defaults to preview; `--verify-only` checks an existing post. Neither mode logs in or writes.
Only the operator invokes post write mode (`--publish --blastile-passed`), which reuses an identity-bound stored atile login.
Use interactive `atile login` for credential setup. Keep passwords and session tokens outside chat, arguments, logs, and repository files; agents do not inspect credential storage.
Report the mu.social inline-rendering outcome separately from post-record verification.
Keep unexecuted live gates marked pending. Do not describe them as passed.
