# webtilR

webtilR is a proof of concept for developers who want to run R inside a self-contained Web Tile. A Web Tile bundles a small web app for a restricted browser environment. This project uses webR, bundled Palmer penguins data, two demos, and an R editor.

**Current status:** The [published tile](https://appmosphe.re/@scarnecchia.net/3n3nl2mslmc2t) has an auto-run regression demo, a **Demo #2** button on the right side of the header's boot-status row (where `R 4.5.1 ready` appears), and an R editor. The Sankey demo passed in Blastile and on appmosphe.re. Publication used a CID-guarded update at the existing tile URI after a fresh Blastile preview gate. Local checks passed: 23 Chromium tests, 58 publisher/post unit tests, and a reproducibility check with 52 byte-identical resources. The build totals 25,554,848 bytes (24.37 MiB). The operator authored the [Bluesky post](https://bsky.app/profile/scarnecchia.net/post/3n3nmi2zht22h); its pinned CID is discussed [below](#gate-outcomes-and-live-links).

## Install and run

Use the hosted tile in a browser with JavaScript enabled. No local installation is required. The project does not document a supported operating-system matrix. Developers can use the [local setup](#developer-setup) below.

1. Open the [published tile](https://appmosphe.re/@scarnecchia.net/3n3nl2mslmc2t).
2. Wait for the status to show `R <version> ready`.
3. Check the auto-run regression demo's fitted-line plot and R analysis output.
4. Select **Demo #2** on the right side of the header, on the same row as the boot status, to draw species → island flows from the bundled penguins data.
5. Enter `print(head(penguins, 3))` in the **R code** field.
6. Select **Run**.

A successful editor run shows three penguin records in **R output**. Startup, the regression demo, and editor execution passed on appmosphe.re; the Sankey demo also passed there after the update. Before the Sankey update, startup, regression, and editor checks passed inline on the operator's [mu.social post](https://mu.social/profile/scarnecchia.net/post/3n3nmi2zht22h), which booted to R 4.5.1.

If startup fails, the tile can show **Precomputed analysis · not live** and disable the editor. That saved summary does not prove that R works. Reload the tile to retry. Reload also stops an infinite R loop, because this runtime cannot interrupt one.

No account is required for local testing. Publication requires an operator-approved account and an app password. See the [publication procedure](docs/publish-workflow.md) before any live action.

## Developer setup

### Prerequisites

- Node.js 22 or later, as required by locked dependencies.
- npm and the repository's `package-lock.json`.
- `tar` on the command path for the webR archive.
- Chromium for the Playwright browser tests.
- Network access for dependency installation and the first webR archive download.

The manifest pins Playwright to `1.65.2` and `@dasl/atile` to `3.0.1`. The runtime pins select webR `0.5.9`. The project does not specify an npm version.

### Prepare the source

1. Obtain a copy of this repository.
2. Open a terminal in the repository root, which contains `package.json`.
3. Install the locked dependencies:

   ```sh
   npm ci
   ```

4. If Playwright's Chromium is absent, install it:

   ```sh
   npx playwright install chromium
   ```

5. Build the tile:

   ```sh
   node scripts/build-tile.mjs
   ```

The build downloads the pinned webR archive into `.cache/` when needed. It verifies checksums and replaces `dist-tile/` with generated public resources. A checksum mismatch stops the build. There is no CDN fallback.

No database, local account, or credential configuration is required for this setup.

### Start the local preview

1. Start the local server:

   ```sh
   node scripts/serve-tile.mjs
   ```

2. Open the printed address, normally `http://127.0.0.1:4173`.
3. Follow the browser workflow above.
4. Press Ctrl+C in the terminal to stop the server.

The server serves the built files. Rebuild after source changes, then reload the browser. Use `PORT` to select another server port if needed.

The local server approximates the tile security policy. It does not reproduce the real runtime's random origin or service worker.

### Check changes

Run these commands from the repository root after a build:

```sh
node scripts/check-tile.mjs
node scripts/check-tile.mjs --repro
npx playwright test
```

The inventory check compares output files, checksums, resource parts, and manifest settings. The reproducibility check builds twice and compares bytes and resource content identifiers (CIDs).

Playwright starts its own local server and runs Chromium tests. Stop an interactive server on the same port first. Use `TILE_TEST_PORT` to select another test port.

All 23 local Chromium tests and 58 publisher/post unit tests passed. The reproducibility check passed with 52 byte-identical resources. Repeat these checks after resource changes.

Run the publisher/post unit tests separately:

```sh
node --test test/publish-tile.test.mjs test/post-tile.test.mjs
```

The package scripts also provide `npm run build`, `npm run check`, and `npm test`. There is no lint command in `package.json`.

## Build and publication workflow

Tile publication requires an explicit operator request and a passing Blastile gate. Posting to Bluesky is operator-owned. Only the operator decides whether to post. Agents must not create posts.

`scripts/publish-tile.mjs` performed the verified tile creation and CID-guarded update. The update checks the expected record CID before replacement. The operator authored the linked Bluesky post.

Use the [publication procedure](docs/publish-workflow.md) for workflow background. Its status table and payload estimate describe earlier work. The verified outcomes below supersede those historical entries.

1. Build the tile and complete the local checks.
2. Load `dist-tile/` in [Blastile](https://make.webtil.es/).
3. Check startup, the auto-run regression demo, the **Demo #2** button on the right side of the header's boot-status row and its Sankey plot, and one editor command in the real runtime.
4. Check the console and network requests for policy violations.
5. Record the Blastile outcome before publication.
6. Follow the [publication procedure](docs/publish-workflow.md) to publish and check the appmosphe.re page.
7. Preview the post with the helper before any record write.
8. Leave the decision and action to post to the operator.
9. Verify the stored post record.
10. Check inline execution separately on mu.social.

Stop if a required check fails. Repeat the Blastile gate after any resource change.

The post helper documents its options here:

```sh
node scripts/post-tile.mjs --help
```

Its default mode verifies a public tile and previews JSON without login or writes. `--verify-only` checks an existing post without writes. The operator-only write mode requires both `--publish` and `--blastile-passed`. Those flags do not perform the manual gate or authorize an agent to post.

The post uses an external card with an `external.tile` extension. A correct post record does not prove that a client renders the tile inline.

Enter app passwords only at interactive prompts. Keep passwords and session tokens outside chat, command arguments, logs, and repository files. All files in `dist-tile/` become public.

## Gate outcomes and live links

The Sankey update kept the existing tile URI. A fresh Blastile preview gate passed before the CID-guarded update. Earlier post-record and mu.social checks are identified separately below.

| Item | Verified outcome |
| --- | --- |
| Build and inventory checks | Passed as part of `check-tile.mjs --repro` |
| Reproducibility check | Passed, 52 byte-identical resources |
| Local Chromium tests | Passed, 23 tests |
| Publisher/post unit tests | Passed, 58 tests |
| Blastile real-runtime gate | Fresh preview gate passed; Sankey demo verified running |
| Served resources | 52 resources, 25,554,848 bytes (24.37 MiB) total, each at or below 4.5 MiB |
| appmosphe.re visual check | Sankey demo verified running; startup, regression, and editor checks passed previously |
| Post-record verification | Previously passed: read-back confirmed the external embed and `external.tile` extension; pinned CID predates Sankey |
| mu.social inline-rendering gate | Passed before the Sankey update: R 4.5.1 booted, the regression rendered, and an editor command executed inline |

- Published tile URI: `at://did:plc:uyqnubfj3qlho6psy6uvvt6u/ing.dasl.masl/3n3nl2mslmc2t`.
- [appmosphe.re tile](https://appmosphe.re/@scarnecchia.net/3n3nl2mslmc2t).
- Operator-authored post URI: `at://did:plc:uyqnubfj3qlho6psy6uvvt6u/app.bsky.feed.post/3n3nmi2zht22h`.
- [Bluesky post](https://bsky.app/profile/scarnecchia.net/post/3n3nmi2zht22h).
- [mu.social post with inline execution](https://mu.social/profile/scarnecchia.net/post/3n3nmi2zht22h).

Post-record verification and inline execution are separate checks. Both passed for this operator-authored post before the Sankey update. The post embeds the tile by URI and renders the latest version, but its `tile.cid` field still pins the pre-Sankey manifest CID, `bafyreicghodlekrhegabah27olxtihwohqwdzw6tksn2advjdngo2etk2a`. Posts are operator-owned: whether to update that pinned CID is the operator's decision, not an agent action.

## Runtime constraints

The pinned webR v0.5.9 archive contains `R.js`, `R.wasm`, and a lazy virtual filesystem (VFS). The build preloads that filesystem to avoid synchronous XMLHttpRequest (XHR). It gzip-compresses `R.wasm` into resource parts and omits help, documentation, demos, and translations.

Those omitted features are not supported. See [runtime size and supported features](docs/runtime-size.md) for the tradeoffs and validation details.

- Bundle all runtime dependencies and data. The tile must not fetch remote resources.
- Keep each resource part at or below 4.5 MiB for the target personal data server's 5 MiB blob limit.
- Use the PostMessage channel because the real runtime has no SharedArrayBuffer.
- Use a file-backed worker. The real runtime refuses blob-backed workers and synchronous XHR.
- Install the worker's initialization-message buffer before its first asynchronous wait. Replay each buffered message once after the core loads.
- Preserve per-run Shelter cleanup, which releases protected R objects. Close consumed ImageBitmaps after drawing plots.
- Allow roughly 25.6 MB (24.4 MiB) for the first load and enough memory for WebAssembly.
- Keep the full build within 25 MiB, the appmosphe.re loader limit. The builder and checker enforce this cap.
- Treat saved fallback output as static. It cannot cover every process-killing out-of-memory failure.

The two demos use bundled R packages, not ggplot2. The auto-run regression demo uses base R, removes incomplete records, and fits bill length against flipper length. The pooled comparison includes species differences and does not establish causation.

The **Sankey demo** draws species → island flows from the bundled penguins data with base R and `grid`. Dedicated Sankey packages are not vendored, and network package installs are prohibited. Its R source is the `SANKEY` constant in [`tile-src/tile.js`](tile-src/tile.js).

Both follow-up changes are complete and published: selecting **Demo #2** in the header's boot-status row loads its exact R source into the editor for users to inspect and edit; a playful extra flow, **came in fluffer**, has value 1 and a node dangling below the island column. The latter adds a fourth column with `cbind` and an extra vertical drop for that node in `SANKEY`. All 23 browser tests and 58 unit tests passed, with [`test/sankey-demo.test.mjs`](test/sankey-demo.test.mjs) asserting that the editor is populated. Both changes were verified in Blastile and on appmosphe.re and are covered by the published-build gate results above.

## Project files

| Path | Purpose |
| --- | --- |
| [`tile-src/`](tile-src/) | Browser app, R editor, saved fallback, and bundled dataset |
| [`scripts/pins.json`](scripts/pins.json) | Pinned source URLs, sizes, and checksums |
| [`scripts/build-tile.mjs`](scripts/build-tile.mjs) | Runtime download, verification, adaptation, and resource splitting |
| [`scripts/webr-worker.js`](scripts/webr-worker.js) | File-backed worker wrapper and initialization-message buffer |
| [`scripts/check-tile.mjs`](scripts/check-tile.mjs) | Inventory and reproducibility checks |
| [`scripts/serve-tile.mjs`](scripts/serve-tile.mjs) | Local server with tile policy headers |
| [`scripts/publish-tile.mjs`](scripts/publish-tile.mjs) | Verified tile creation and CID-guarded updates |
| [`scripts/post-tile.mjs`](scripts/post-tile.mjs) | Post preview, record verification, and operator-only write mode |
| [`test/`](test/) | Local browser checks |
| [`test/sankey-demo.test.mjs`](test/sankey-demo.test.mjs) | Sankey demo browser test, including editor population |
| `dist-tile/` | Generated public resources, not a location for credentials |
| [`docs/publish-workflow.md`](docs/publish-workflow.md) | Publication procedure with historical status entries |
| [`docs/runtime-size.md`](docs/runtime-size.md) | Payload budget, omitted assets, and compression tradeoffs |
