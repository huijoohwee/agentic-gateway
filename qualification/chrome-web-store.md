# Chrome Web Store & Manifest V3 Extension Qualification

| Handoff | Evidence and preserved features | Limits and explicit losses |
|---|---|---|
| Chromium Manifest V3 (`MV3`) → Gateway `extension/browser-extension` | Pure Web-standard JS (`connectors/browser-extension.mjs`, zero `node:*` imports, zero npm runtime dependencies) derives deterministic `[a-p]{32}` extension IDs from SPKI DER public keys (cross-checked against `node:crypto` SHA-256), builds `chrome-extension://` and `chromiumapp.org` origins, validates MV3 manifests, version ordering, `extension_pages` CSP, high-scrutiny permissions, `web_accessible_resources`, `side_panel`, `offscreen`, `declarative_net_request`, bidirectional `_locales`, and PNG icon dimensions (`16`, `32`, `48`, `128`), emits deterministic `STORE` ZIP bytes with pure-JS CRC32, inspects ZIP Central Directories up to `2 GiB` (rejecting `.pem` private keys and path traversal), and bridges `chrome.runtime` messages into `createResolver` at `$0` offline cost. | Static manifest/ZIP preflight does not execute extension service workers or content scripts in Chromium, sign `.crx` packages with a `.pem` private key, or guarantee human CWS reviewer approval. Compressed `DEFLATE` ZIP entries can have metadata/paths audited from headers, while full payload decompression stays with the host toolchain when `STORE` is not used. |
| Chrome Web Store (`chromewebstore.google.com` & API v2) → Gateway `extension/chrome-web-store` | Pure Web-standard JS (`connectors/chrome-web-store.mjs`, zero `node:*` imports, zero npm runtime dependencies) builds and canonicalizes `https://chromewebstore.google.com/detail/[<slug>/]<itemId>` and legacy `chrome.google.com/webstore/detail/...` URLs, builds Developer Console edit URLs while blocking `/register` (`$5` signup), validates Store Listing copy/dimensions and Privacy/Limited-Use readiness against requested permissions, builds offline requests and projects responses for all 5 API v2 item endpoints (`upload`, `fetchStatus`, `publish`, `cancelSubmission`, `setPublishedDeployPercentage`), and gates live `fetch` calls behind an atomic single-call `$0` host reservation (`freeTier: true`, `providerHardCapUsd: 0`, `reservedCalls: 1`, `redirect: 'error'`, `credentials: 'omit'`, `<= 480,000` response bytes, `<= 30s` timeout, zero retries). | API v2 cannot create a new item or change item visibility (`Public`, `Unlisted`, `Private`); initial item creation and privacy questionnaires remain Developer Console actions. `setPublishedDeployPercentage` is strictly increasing and requires `> 10,000` seven-day active users. Connector holds no OAuth credentials or refresh tokens. |

---

## Verified Chrome Web Store API v2 Matrix (`https://chromewebstore.googleapis.com`)

 Chrome Web Store API v2 launched October 15, 2025; legacy API v1.1 (`www.googleapis.com/chromewebstore/v1.1/...`) sunsets **October 15, 2026** and is rejected by `agentic-gateway`. API calls cost **$0.00 USD**; the one-time **$5.00 USD** developer registration fee is console-only and never automated.

| Operation | HTTP Method & Endpoint | Required OAuth Scope | Key Request / Response Constraints |
|---|---|---|---|
| `upload` | `POST /upload/v2/publishers/{publisherId}/items/{itemId}:upload?uploadType=media` | `https://www.googleapis.com/auth/chromewebstore` | Binary `PK\x03\x04` `.zip` (`application/zip`) or `Cr24` `.crx` (`1..2,147,483,648` B); projects `uploadState` (`UPLOAD_STATE_UNSPECIFIED \| SUCCEEDED \| IN_PROGRESS \| FAILED \| NOT_FOUND`) and optional `crxVersion`. |
| `fetchStatus` | `GET /v2/publishers/{publisherId}/items/{itemId}:fetchStatus` | `chromewebstore.readonly` (or `chromewebstore`) | Read-only; projects `name`, `itemId`, optional `publicKey`, optional `publishedItemRevisionStatus` & `submittedItemRevisionStatus` (`ItemState`, `distributionChannels[{deployPercentage, crxVersion}]`), `lastAsyncUploadState`, `takenDown`, `warned`. |
| `publish` | `POST /v2/publishers/{publisherId}/items/{itemId}:publish` | `https://www.googleapis.com/auth/chromewebstore` | Optional `publishType` (`DEFAULT_PUBLISH \| STAGED_PUBLISH`), `deployInfos` (`0..100`), `skipReview`, `blockOnWarnings`; projects `state` and `warnings`. |
| `cancelSubmission` | `POST /v2/publishers/{publisherId}/items/{itemId}:cancelSubmission` | `https://www.googleapis.com/auth/chromewebstore` | Cancels `PENDING_REVIEW` or `STAGED` submission; projects empty `{}` response. |
| `setPublishedDeployPercentage` | `POST /v2/publishers/{publisherId}/items/{itemId}:setPublishedDeployPercentage` | `https://www.googleapis.com/auth/chromewebstore` | `{ "deployPercentage": 0..100 }`; enforces strict `>` increase over current target percentage and requires `> 10,000` 7-day active users; projects `{}`. |

---

## Offline Reproduction

Run from the lane worktree (`/Users/huijoohwee/Documents/GitHub/.worktrees/agentic-gateway/device-0232231d4a19--chrome-web-store`):

```sh
npm run presets:check
npm run references:check
node --test test/browser-extension.test.mjs test/chrome-web-store.test.mjs
npm test
npm run test:browser
npm pack --dry-run --json
```

All tests execute deterministically offline using synthetic SPKI keys, PNG headers, deterministic `STORE` ZIP buffers, saved CWS API v2 response payloads, and loopback `http.createServer` / mock `fetchImpl` peers. Zero requests leave `127.0.0.1`, zero OAuth tokens or `.pem` private keys are stored, and every authored file stays below `600` lines and `500 kB`.

---

## Deferred Top-Level Profile Pinning (`--readmit`)

To preserve strict write-scope disjointness while sibling lanes (`cloud-run-gateway`, `github-mcp-profile`, `mcp-server-publish`) hold `package.json`, `connectors/profiles.json`, `provider-profiles.mjs`, `qualification/provider-handoff.md`, and `README.md`:

- Both connectors export `validateManifest`-verified descriptors (`browserExtensionManifest`, `chromeWebStoreManifest`) and `createResolver` entry builders directly (`createBrowserExtensionEntry`, `createChromeWebStoreEntry`), and `test/presets.test.mjs` imports `./browser-extension.test.mjs` and `./chrome-web-store.test.mjs` so `npm test` covers both suites immediately:
  - `extension/browser-extension` (`connectors/browser-extension.mjs`, `52,226` B, 23 exports, `EXT_*` error codes): `schemaDigest` = `989e65827a4660d343d34e2735f7b8d75f1f6545f7dc2d93a0ddf77a0ab53e0e`, Git blob SHA-1 `revision` = `e13dd7bc322404c750a4134953eccbbf8c8b0f01`.
  - `extension/chrome-web-store` (`connectors/chrome-web-store.mjs`, `35,491` B, 21 exports, `CWS_*` error codes): `schemaDigest` = `d4a4552e775e1e484306bfb5ef69391da9d057292c751f59056bfc782d2a461f`, Git blob SHA-1 `revision` = `da100ff49958f53c47a1b28ee15d973c7c981985`.
- Once those sibling lanes land on `main`, readmit `package.json,connectors/profiles.json,provider-profiles.mjs,qualification/provider-handoff.md,README.md` and enroll these exact `schemaDigest` and `revision` pins into `connectors/profiles.json`.

[Chrome Web Store API v2 Reference](https://developer.chrome.com/docs/webstore/api) · [Manifest V3 Overview](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3) · [Program Policies](https://developer.chrome.com/docs/webstore/program-policies)
