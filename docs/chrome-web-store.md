# Chrome Web Store & Browser Extension Connectors

`agentic-gateway` provides two cleanly separated, zero-dependency, Web-standard JavaScript modules (`<600` lines/file, zero `node:*` imports) for Chromium Manifest V3 (`MV3`) extension development and Chrome Web Store (`https://chromewebstore.google.com` & API v2 `https://chromewebstore.googleapis.com`) release management:

1. **`connectors/browser-extension.mjs`** (`connectors/browser-extension.d.mts`) — Pure local/device MV3 manifest builder and compliance validator, `[a-p]{32}` extension ID and origin derivation from SPKI public keys, bidirectional `_locales` checker, deterministic zero-dependency `STORE` ZIP packer and archive preflight inspector, and a bounded `chrome.runtime` <-> `agentic-gateway` local capability bridge.
2. **`connectors/chrome-web-store.mjs`** (`connectors/chrome-web-store.d.mts`) — Canonical `chromewebstore.google.com` and Developer Console URL builders/parsers, Store Listing & Privacy/Limited-Use review readiness validator, offline Chrome Web Store API v2 request builders and response projectors (`upload`, `fetchStatus`, `publish`, `cancelSubmission`, `setPublishedDeployPercentage`), and `createChromeWebStoreClient` host-reserved single-call `$0` transport.

Both modules run offline in browser documents, MV3 extension service workers, and Node.js `>=22.22.0` without ambient credentials or network side effects on import.

---

## 1. Module Boundary & Design Rules

| Concern | `connectors/browser-extension.mjs` | `connectors/chrome-web-store.mjs` |
|---|---|---|
| Scope | Local Chromium MV3 extension source, ZIP bundle, identity, and `chrome.runtime` bridge | Public Store / Dev Console URLs, listing/privacy review checks, and CWS API v2 (`chromewebstore.googleapis.com`) |
| Exports | 23 exports (`connectors/browser-extension.d.mts` 1:1 parity) | 21 exports (`connectors/chrome-web-store.d.mts` 1:1 parity) |
| Resolver capability ID | `extension/browser-extension` (`major: 1`, `locality: 'device'`, `routes: ['local', 'runtime-bridge']`) | `extension/chrome-web-store` (`major: 1`, `locality: 'device'`, `routes: ['offline', 'api']`) |
| `schemaDigest` (SHA-256) | `989e65827a4660d343d34e2735f7b8d75f1f6545f7dc2d93a0ddf77a0ab53e0e` | `d4a4552e775e1e484306bfb5ef69391da9d057292c751f59056bfc782d2a461f` |
| Git blob `revision` (SHA-1) | `e13dd7bc322404c750a4134953eccbbf8c8b0f01` (`52,226` B) | `da100ff49958f53c47a1b28ee15d973c7c981985` (`35,491` B) |
| Error convention | `Error` with deterministic `error.code` prefixed `EXT_*` | `Error` with deterministic `error.code` prefixed `CWS_*` |
| Runtime dependencies | Zero npm packages; zero `node:*` built-in imports | Zero npm packages; zero `node:*` built-in imports |
| Cost & network posture | `costUsd: 0`, `offline: true`; never makes HTTP calls | Offline builders/projectors; live HTTP requires atomic `$0` host reservation + explicit mutation confirmation |

Neither module imports the other, preventing store/API dependencies from entering local extension runtimes.

---

## 2. Browser Extension Development & Packaging (`connectors/browser-extension.mjs`)

### Extension Identity, Constants & Pure-JS Digest Helpers
- **`browserExtensionLimits` / `OFFSCREEN_REASONS` / `HIGH_SCRUTINY_PERMISSIONS` / `BROAD_HOST_PATTERNS`**: Frozen MV3 compliance constants (15 offscreen reasons, 17 high-scrutiny permissions, 4 broad host patterns, archive/manifest/message byte bounds).
- **`crc32(bytes)` / `sha256Hex(input)`**: Pure Web-standard CRC32 and synchronous SHA-256 helpers used for deterministic ZIP packaging, SPKI hashing, and `schemaDigest` verification.
- **`isValidExtensionId(id)`**: Checks `/^[a-p]{32}$/`.
- **`deriveExtensionIdFromPublicKey(keyInput)`**: Accepts a Base64 `manifest.key` string, PEM `PUBLIC KEY`, or raw `Uint8Array`/`ArrayBuffer` ASN.1 DER `SubjectPublicKeyInfo` (`0x30` SEQUENCE; rejects private keys via `EXT_FORBIDDEN_PRIVATE_KEY`), computes synchronous pure-JS SHA-256, and maps the first 16 bytes' 32 big-endian nibbles (`0..15`) to `'a'..'p'`.
- **`buildExtensionOrigin(extensionId, path)` / `parseExtensionOrigin(url)`**: Builds and parses `chrome-extension://<itemId>/<path>` while rejecting `..` (`%2e%2e`) traversal, credentials, ports, query/hash injection, and backslashes.
- **`buildChromiumAppRedirectUrl(extensionId, path)`**: Builds `https://<itemId>.chromiumapp.org/<path>` matching `chrome.identity.getRedirectURL`.

### Manifest V3, Localization & Offscreen Validation
- **`parseExtensionVersion(version)` / `compareExtensionVersions(left, right)`**: Enforces 1–4 dot-separated integers in `0..65535` with no leading zeros on non-zero segments and rejects all-zero versions (`"0"`, `"0.0.0.0"`).
- **`buildExtensionManifest(spec)` / `validateExtensionManifest(manifest, { target })`**:
  - Requires `manifest_version: 3`, `name` (`1..75` chars), and valid `version`; checks `description` (`<=132` chars) and `short_name` (`<=12` chars).
  - Rejects MV2 fields (`browser_action`, `page_action`, `background.scripts`, `background.page`, `background.persistent`, string `content_security_policy`, string-array `web_accessible_resources`, URL match patterns inside `permissions`).
  - Audits `content_security_policy.extension_pages` (`'self'`, `'none'`, `'wasm-unsafe-eval'` only; blocks `'unsafe-eval'`, `'unsafe-inline'`, remote `http:`/`https:`, `blob:`, `data:`, and blocks `localhost`/`127.0.0.1` when `target === 'chrome-web-store'`).
  - Classifies broad host patterns (`<all_urls>`, `*://*/*`) and high-scrutiny permissions (`cookies`, `webRequest`, `declarativeNetRequestWithHostAccess`, `browsingData`, `history`, `bookmarks`, `topSites`, `tabs`, `identity`, `debugger`, `proxy`, `management`, `clipboardRead`, `desktopCapture`, `tabCapture`, `userScripts` with `minimum_chrome_version >= 120`), plus `side_panel`, `offscreen`, `declarative_net_request`, and `web_accessible_resources`.
- **`validateExtensionLocales({ defaultLocale, locales, manifest })`**: Enforces the bidirectional `default_locale` <-> `_locales/` presence rule, `/^[A-Za-z0-9_@]+$/` message keys, placeholder definitions, and `__MSG_<key>__` resolution in `manifest`.
- **`validateOffscreenDocumentRequest({ url, reasons, justification })`**: Validates MV3 offscreen document creation requests against the 15 official Chromium `OFFSCREEN_REASONS` and non-empty justification rule.

### Deterministic ZIP Packaging & Archive Preflight
- **`packExtensionArchive(files)`**: Canonically sorts relative POSIX paths, encodes UTF-8 text, and emits a reproducible `STORE` (`method 0`) ZIP `Uint8Array` with pure-JS CRC32, fixed DOS timestamps, and `sha256Hex`.
- **`inspectExtensionArchive(zipBytesOrFileMap, options)`**: Inspects ZIP Central Directory + Local File Headers (or an in-memory file map) up to `2 GiB`, requires root `manifest.json`, rejects `.pem` private keys (`EXT_FORBIDDEN_PRIVATE_KEY`), path traversal, and dev clutter (`.git/`, `node_modules/`, `.env*`, `.DS_Store`, `Thumbs.db`, `*.map` for store builds), verifies every manifest-referenced asset exists, and checks PNG IHDR dimensions (`16`, `32`, `48`, `128`) on icons.

### Local Runtime Capability Bridge & Resolver Descriptor
- **`createExtensionMessageBridge({ resolver, allowedExtensionIds, allowContentScripts, maxBytes })`**: Validates `chrome.runtime` sender identity, bounds JSON payloads to `<= 480,000` UTF-8 bytes, and routes `discover` / `invoke` calls to `agentic-gateway` `createResolver` under `costUsd: 0` and `offline: true`.
- **`browserExtensionManifest` / `createBrowserExtensionManifest` / `createBrowserExtensionEntry`**: `validateManifest`-compliant descriptor and `createResolver` entry helper for `extension/browser-extension`.

---

## 3. Chrome Web Store Management (`connectors/chrome-web-store.mjs`)

### Store Metadata, Store URLs & Developer Console URLs
- **`chromeWebStore`**: Frozen metadata descriptor (`storeOrigin`, `legacyStoreOrigin`, `devConsoleOrigin`, `apiOrigin`, `apiVersion: 'v2'`, `v1SunsetDate: '2026-10-15'`, `scopes`, `apiCallCostUsd: 0`, `consoleRegistrationFeeUsd: 5`, `supportsCreateItemViaApi: false`, `supportsVisibilityChangeViaApi: false`, `categories`, `itemStates`, `uploadStates`, `publishTypes`).
- **`buildChromeWebStoreDetailUrl({ itemId, slug, hl, utm, authuser })`**: Builds canonical `https://chromewebstore.google.com/detail/[<slug>/]<itemId>` URLs with validated localization and UTM query parameters.
- **`parseChromeWebStoreUrl(url)`**: Parses both `https://chromewebstore.google.com/detail/...` and legacy `https://chrome.google.com/webstore/detail/...` URLs into `{ itemId, slug, canonicalUrl, isLegacyHost, query }`, rejecting non-HTTPS schemes, credentials, fragments, and unknown parameters.
- **`buildChromeWebStoreConsoleUrl({ publisherId, itemId, section })`**: Builds Developer Console URLs (`https://chrome.google.com/webstore/devconsole`, `/{publisherId}`, `/{publisherId}/{itemId}/edit[/<section>]`) and explicitly refuses `section: 'register'` (`CWS_PAID_REGISTRATION_DISALLOWED`) so automated workflows never enter the one-time `$5.00 USD` console signup flow.

### Store Listing & Privacy Readiness
- **`validateChromeWebStoreListing(listing)`**: Checks Store Listing copy/asset bounds (`name <= 75`, `shortDescription <= 132`, `detailedDescription <= 16,000`, 11 official CWS categories, `singlePurpose`, `128x128` PNG store icon, `1..5` screenshots at `1280x800` or `640x400`, optional `440x280` / `1400x560` promo tiles), per-permission plain-English justifications (rejecting generic `"needed to work"` boilerplate), `https://` `privacyPolicyUrl`, Data Use disclosures, and `limitedUseCertified === true`.

### Offline Chrome Web Store API v2 Contracts (`https://chromewebstore.googleapis.com`)
API v2 operates on existing items named `publishers/{publisherId}/items/{itemId}` (`formatChromeWebStoreItemName` / `parseChromeWebStoreItemName`). New item creation and visibility changes are dashboard-only in v2; legacy v1.1 sunsets **October 15, 2026**.

1. **Upload**: `buildChromeWebStoreUploadRequest` (`POST /upload/v2/publishers/{publisherId}/items/{itemId}:upload?uploadType=media`, `PK\x03\x04` ZIP or `Cr24` CRX, `<= 2 GiB`, scope `chromewebstore`) + `projectChromeWebStoreUploadResponse`.
2. **Fetch Status**: `buildChromeWebStoreFetchStatusRequest` (`GET /v2/publishers/{publisherId}/items/{itemId}:fetchStatus`, scope `chromewebstore.readonly` or `chromewebstore`) + `projectChromeWebStoreStatusResponse` (`publishedItemRevisionStatus`, `submittedItemRevisionStatus`, `distributionChannels`, `lastAsyncUploadState`, `publicKey`, `takenDown`, `warned`).
3. **Publish**: `buildChromeWebStorePublishRequest` (`POST /v2/publishers/{publisherId}/items/{itemId}:publish`, `DEFAULT_PUBLISH | STAGED_PUBLISH`, `deployInfos`, `skipReview`, `blockOnWarnings`) + `projectChromeWebStorePublishResponse`.
4. **Cancel Submission**: `buildChromeWebStoreCancelSubmissionRequest` (`POST /v2/publishers/{publisherId}/items/{itemId}:cancelSubmission`) + `projectChromeWebStoreCancelSubmissionResponse`.
5. **Set Published Deploy Percentage**: `buildChromeWebStoreSetDeployPercentageRequest` (`POST /v2/publishers/{publisherId}/items/{itemId}:setPublishedDeployPercentage`, integer `0..100`, strictly `> currentDeployPercentage`, requires `> 10,000` 7-day active users) + `projectChromeWebStoreSetDeployPercentageResponse`.

### Guarded Zero-Cost Transport & Resolver Descriptor
- **`createChromeWebStoreClient({ publisherId, allowedItemIds, allowMutations, reserve, fetchImpl, now })`**:
  - Calls `await reserve(effect)` with a frozen `effect` (`provider: 'chrome-web-store'`, `publisherId`, `itemId`, `operation`, `method`, `url`, `requiredScope`, `bodyByteLength`, `costUsd: 0`).
  - Verifies `grant.effect === effect`, `grant.freeTier === true`, `grant.providerHardCapUsd === 0`, `grant.reservedCalls === 1`, future integer `grant.expiresAt`, valid `grant.bearerToken`, and sufficient OAuth 2.0 scope before sending a single `fetch` (`redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`, `<= 30s` deadline, `<= 480,000` response bytes, zero retries).
  - Mutating operations (`upload`, `publish`, `cancelSubmission`, `setPublishedDeployPercentage`) require both `allowMutations: true` on the client and `{ confirmMutation: true }` on the call.
- **`chromeWebStoreManifest` / `createChromeWebStoreManifest` / `createChromeWebStoreEntry`**: `validateManifest`-compliant descriptor and `createResolver` entry helper for `extension/chrome-web-store`.

---

## 4. Prompt Presets

`catalog/PROMPT-PRESETS.md` includes two zero-spend presets projected via `npm run presets:build`:
- **`browser-extension-mv3-preflight`** (`/browser-extension-mv3-preflight-prompt-preset` -> `/validation.run`)
- **`chrome-web-store-v2-release`** (`/chrome-web-store-v2-release-prompt-preset` -> `/tool.gateway.audit`)

---

## 5. Follow-Up `--readmit` Checklist (Post Sibling-Lane Integration)

This lane (`agent/device-0232231d4a19/chrome-web-store`) was provisioned with a strictly disjoint `--write` set while sibling lanes (`cloud-run-gateway`, `github-mcp-profile`, `mcp-server-publish`) held shared Gateway index files. Once those lanes integrate on `main`, run an explicit `agentic-os` `--readmit` (or successor lane) for `package.json,connectors/profiles.json,provider-profiles.mjs,qualification/provider-handoff.md,README.md` to complete top-level registration:

1. **`package.json`**:
   - Add subpath exports `"./connectors/browser-extension": { "types": "./connectors/browser-extension.d.mts", "default": "./connectors/browser-extension.mjs" }` and `"./connectors/chrome-web-store": { "types": "./connectors/chrome-web-store.d.mts", "default": "./connectors/chrome-web-store.mjs" }`.
   - Append `test/browser-extension.test.mjs` and `test/chrome-web-store.test.mjs` to `scripts.test` (and remove the interim imports from `test/presets.test.mjs` if desired).
2. **`connectors/profiles.json` & `test/provider-connectors.test.mjs`**:
   - Append `extension/browser-extension` (`schemaDigest: "989e65827a4660d343d34e2735f7b8d75f1f6545f7dc2d93a0ddf77a0ab53e0e"`, `revision: "e13dd7bc322404c750a4134953eccbbf8c8b0f01"`) and `extension/chrome-web-store` (`schemaDigest: "d4a4552e775e1e484306bfb5ef69391da9d057292c751f59056bfc782d2a461f"`, `revision: "da100ff49958f53c47a1b28ee15d973c7c981985"`), and update the profile count/name map in `test/provider-connectors.test.mjs`.
3. **`provider-profiles.mjs`**:
   - Add lazy dynamic-import loaders (`createBrowserExtensionBridge`, `createChromeWebStoreGateway`) alongside `createHostedMcpGateway` while keeping top-level `discoverProviderProfiles` offline and side-effect-free.
4. **`qualification/provider-handoff.md` & `README.md`**:
   - Link [qualification/chrome-web-store.md](../qualification/chrome-web-store.md) and [docs/chrome-web-store.md](chrome-web-store.md) from the main connector overview.
