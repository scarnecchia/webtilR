# Publish and post workflow

Tile publication requires an explicit operator request. Bluesky posting is operator-owned; agents never initiate posts.
This procedure does not run automatically during a build or a test.
All tile resources become public.

## Status

| Check | Outcome |
| --- | --- |
| Blastile real-runtime gate | Passed 2026-12-02 with the compact build |
| PDS tile-record verification | Passed 2026-12-02: 51 resources, each at or below 4.5 MiB |
| appmosphe.re run | Passed 2026-12-02 |
| Post-record verification | Passed 2026-12-02 for the operator's post |
| mu.social inline-rendering gate | Passed 2026-12-02 on the operator's post |
| Operator decision if inline rendering fails | Not required; inline rendering passed |
| sankey-demo stable update | Passed 2026-12-02: fresh Blastile preview gate (boot, fixed demo, sankey run); CID-guarded stable update via scripts/publish-tile.mjs; read-back verified; sankey run verified on appmosphe.re |
| sankey follow-up stable update | Passed 2026-12-02: sankey button loads its R code into the editor and the sankey gains a "came in fluffer" value-1 dangling node; 18 local browser tests; fresh Blastile preview gate including the fluffer render; CID-guarded update at expected record CID bafyreiad7g2rafrmbtpobm6de753ejwlg2cblied4xmx2w364lxezouunu; read-back verified; verified on appmosphe.re |
| Demo #2 relocation stable update | Passed 2026-12-02: sankey button renamed to Demo #2 and moved into the header status row beside the ready status; 18 local browser tests; fresh Blastile preview gate (boot, fixed demo, Demo #2 run with editor code load and fluffer row); CID-guarded stable update; read-back verified; verified on appmosphe.re |
| Operator decision on the post's pinned manifest CID | Pending; the current manifest CID differs from the CID pinned in the operator's post |

Record each outcome here and in the README after the operator runs the live steps.
Include the tested manifest CID so a later publication does not obscure the result.

## Build and check

Run these commands from the repository root after dependency setup:

```sh
node scripts/build-tile.mjs
node scripts/check-tile.mjs
node scripts/check-tile.mjs --repro
node --test test/post-tile.test.mjs test/publish-tile.test.mjs
npx playwright test
```

The Playwright configuration starts the local policy harness.
For an interactive local check, run `node scripts/serve-tile.mjs` and open its printed address.
Stop the server with Ctrl+C.

The harness approximates the tile policy.
It cannot reproduce the real runtime's random origin or service worker.

## Blastile gate: required before publication

1. Open [Blastile](https://make.webtil.es/).
2. Load the `dist-tile/` directory through its preview controls.
3. Wait for R to become ready.
4. Check the fixed analysis output and plot.
5. Run one R editor command.
6. Check the tile frame's developer console for CSP violations.
7. Check network requests for cross-origin traffic.
8. Record the outcome before you continue.

Stop if any check fails.
Rebuild and repeat this gate after any resource change.

## Publish the tile

The repository pins `@dasl/atile`. Use its local executable through `npx` for interactive login.
Create an app password in [Bluesky settings](https://bsky.app/settings/app-passwords).
Use the app password, not the main account password.
Enter the password only at the interactive prompt.

```sh
npx atile login scarnecchia.net
```

Use `scripts/publish-tile.mjs` to publish `dist-tile/` with the selected account and a preselected canonical TID saved as `TILE_RKEY`:

```sh
node scripts/publish-tile.mjs --handle scarnecchia.net --did did:plc:uyqnubfj3qlho6psy6uvvt6u --tid "$TILE_RKEY" --publish --blastile-passed
```

The publisher is create-only by default. For an explicitly authorized stable update, keep the same `TILE_RKEY` and add `--expected-record-cid "$EXPECTED_RECORD_CID"` using the current repository record CID, not the manifest CID.
It checks that CID before uploading and uses `swapRecord` to refuse concurrent changes.
Uploads are serial, with a 120-second timeout each and no automatic retries.
The publisher verifies uploaded bytes and reads back the written record before saving the directory association in `~/.atile/identifiers.json`.
If a write outcome is uncertain, read back the same key before any retry; do not select a new TID.
Keep the same absolute output directory for later updates.
The publisher reuses an identity-bound stored atile login. The CLI stores login credentials in the OS keychain.
Keep that credential storage outside the repository and outside agent inspection.

Save the printed `at://` URI as `TILE_URI` in your terminal.
This URI is public, not a credential.
The post helper requires the DID-based URI for this account:
`at://did:plc:uyqnubfj3qlho6psy6uvvt6u/ing.dasl.masl/<tile-record-key>`.

The CLI checks uploaded blob CIDs and sizes.
The post helper checks the published manifest CID, resource sizes, and root content type before it constructs a post.
These checks do not download and validate each published resource blob again.

1. Open `https://appmosphe.re/@scarnecchia.net/<tile-record-key>`.
2. Check the running tile visually.
3. Record the tile URI and this page URL in the README.

## Preview a Bluesky post

Choose one unused TID for the post and save it as `POST_RKEY`.
A TID has 13 characters in AT Protocol's sortable base32 alphabet.
For example, generate one from the installed API dependency's TID helper:

```sh
node --input-type=module -e 'import { TID } from "@atproto/common-web"; console.log(TID.nextStr())'
```

Run the helper with the public tile URI and the chosen post TID:

```sh
node scripts/post-tile.mjs --tile-uri "$TILE_URI" --rkey "$POST_RKEY"
```

The default mode reads the published tile and prints the proposed post JSON.
It does not log in or write records.
Use `--text` to replace the default post text.
The helper enforces Bluesky's text limits.
It takes the card title and description from the published manifest.
It does not upload an optional thumbnail.

The post uses `app.bsky.embed.external` and the observed `external.tile` extension:

```text
external.uri = https://tiles.mu.social/profile/scarnecchia.net/post/<POST_RKEY>
external.tile = { cid: <manifest CID>, uri: <TILE_URI> }
```

The manifest CID is `ing.dasl.masl`'s `value.cid`, not the repository record's outer CID.
The helper recomputes it from the encoded `value.tile` object.

## Create and verify the post

After approving the preview and confirming the Blastile result, the operator runs this command. Agents never run it:

```sh
node scripts/post-tile.mjs --tile-uri "$TILE_URI" --rkey "$POST_RKEY" --publish --blastile-passed
```

If you previewed custom text, supply the same `--text` value in this command.
Only explicit `--publish` mode reuses the identity-bound stored atile login; preview and `--verify-only` never access credentials or log in.
If no matching login is stored, the operator must run `npx atile login scarnecchia.net` interactively first.
Publish mode opens a session using that stored login. Avoid repeated login attempts because the PDS limits session creation.
The helper checks the authenticated DID and handle before the write.
It uses `createRecord` with the chosen TID. It does not overwrite an existing post.
It then reads the post from the PDS and checks the text and complete external embed.

If a write times out or verification fails, the post might already exist.
Keep the same TID and check it without another login:

```sh
node scripts/post-tile.mjs --tile-uri "$TILE_URI" --rkey "$POST_RKEY" --verify-only
```

Supply the same `--text` here if you used custom text.
Do not choose another TID until you know whether the first post exists.
The helper does not retry writes or rate-limited requests automatically.
If the PDS returns HTTP 429, wait for its retry/reset window before a manual retry.
A changed tile publication can make verification of an older post fail.
Inspect the stored manifest CID before deciding whether to create another post.

## mu.social inline-rendering gate

Record verification does not prove inline rendering.
The extension matches a live mu.social-authored Doom post, but client behavior remains a separate check.

1. Open the printed mu.social post URL.
2. Start the inline tile.
3. Check the fixed analysis and plot inside the post.
4. Run one R editor command inside the post.
5. Record the post URL, date, manifest CID, and outcome in the README.

If the post shows only a link card, report that outcome to the operator.
Offer the working appmosphe.re page as a narrower result.
Alternatively, let the operator repost the published tile through mu.social's own UI.
The operator must explicitly accept the narrower result or complete the repost fallback.
Do not mark this gate passed from a successful record check alone.

## Runtime constraints

The tile bundles its data and supported webR files because the tile cannot fetch dependencies from the network.
The builder and checker enforce a 25 MiB total resource cap for the appmosphe.re loader and a 4.5 MiB limit per resource for the target PDS.
The pinned archive uses `R.js`, `R.wasm`, and lazy VFS assets. Upstream checksums are verified before transformations or omissions.
The build gzip-compresses and splits `R.wasm`; help/docs/demos/translations omissions and supported features are documented in [Runtime payload and supported features](runtime-size.md).
A file-backed worker wrapper joins and hashes the parts, decompresses encoded wasm, and verifies the original hash before it loads webR's worker core.
It buffers early initialization messages while it downloads the parts.
Without that buffer, webR can lose its first message and hang at startup.

The PostMessage channel works without SharedArrayBuffer.
It cannot interrupt an infinite R loop. Reload the tile if a program hangs.
The first load transfers roughly 25.6 MB and needs enough memory for WebAssembly.
The static fallback covers detectable boot failures, not every process-killing out-of-memory failure.
The demo does not install R packages or use ggplot2.

## References

- [Web Tiles authoring and publishing guide](https://webtil.es/llms.txt)
- [Web Tiles specification](https://dasl.ing/tiles.html)
- [Reference Doom post](https://bsky.app/profile/renderg.host/post/3n3n2qrh6yc2p)
- [Bluesky rate limits](https://docs.bsky.app/docs/advanced-guides/rate-limits)
