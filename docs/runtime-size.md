# Runtime payload and supported features

The production build keeps webR v0.5.9 pinned. It checks the archive and every runtime file before transforming or omitting files. There is no CDN fallback.

The tile budget is 25 MiB (26,214,400 bytes) across every resource, including app files, indexes, and the manifest. Every resource must also fit the 4.5 MiB blob limit. Both the builder and checker enforce these limits.

## Size reductions

- `R.wasm` is gzip-compressed at level 9 and split into blob-sized parts. `parts.json` records the original and encoded sizes and SHA-256 hashes. The worker verifies encoded bytes, decompresses with `DecompressionStream('gzip')`, bounds output to its declared size, and verifies the original hash before starting webR. The server need not set `Content-Encoding`.
- VFS images and metadata named `doc`, `help`, `html`, and `demo`, plus the translations package, are omitted. Corresponding `R.js` file/image declarations and preload entries are removed. These omissions reduce offline reference material and localization, not computational package code.
- Computational packages, graphics libraries, fonts, R shared assets, spatial assets, BLAS, and LAPACK remain bundled. The fixed regression, plot, data editor, and tested package-loading behavior remain supported.

Help pages, documentation browsers, package demos, and translated messages are not supported. Arbitrary editor code that depends on those assets may fail. Gzip decoding adds boot-time CPU work and requires browser `DecompressionStream` support. It avoids a CDN or a server-side compression dependency.

## Verification and publication

Run `node scripts/build-tile.mjs`, `node scripts/check-tile.mjs --repro`, and `npx playwright test`. Tests cover corrupted encoded parts, invalid gzip, decoded overflow/underflow, hash mismatches, invalid metadata, and the existing browser functionality under the replicated tile policy.

Local checks do not replace Blastile. The changed compressed loader must pass the live Blastile gate before publication. An already-published oversized record does not become compliant when local resources are rebuilt: it still requires an explicitly authorized stable-record update after that gate. No publication is performed by these build or check commands. The mu.social inline-rendering outcome remains a separate live gate.
