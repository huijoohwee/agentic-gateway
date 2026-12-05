# agentic-gateway

A headless JavaScript resolver for locally configured capabilities. It runs offline in a browser or a Node host with zero runtime dependencies. The host supplies each native adapter and its cost, locality and revision evidence.

Run `npm run dev` to browse the verified owner catalogs locally at `http://127.0.0.1:4178/`. Use the category and search controls to find schemas, dictionaries, parameters, skills, and individual `/`, `@`, and `#` entries. Dictionary and invocation-catalog rows identify their respective declarations. Scroll through the full filtered inventory in the table, multi-dimensional table, or Kanban, then select a record to open its pinned owner source. Run `npm ci` to install the shared preview assets, then the preview can run offline. Source links open the owner repositories. Run `npx playwright install chromium` once and `npm run test:browser` to verify browsing and annotation targets on desktop and mobile. Use `npm run dev -- --port 0` for an ephemeral local port.

Import `createResolver` and `validateManifest` from `agentic-gateway`. Register entries shaped as `{manifest, bindings}`. Each binding is addressed by route. Call `discover()` to list descriptors and configured routes. Pass `discover(hostFacts, { route })` to find every capability advertising a particular route. The optional provider discovery entry accepts the same filter. The reverse lookup uses the pinned Base record-link module distributed with Gateway so it also works directly in an offline browser. Call `invoke(plan, nativeRequest, nativeGrant)` to check the requested pin, route, features and accepted losses before calling the selected native handler. The result carries the capability, revision, declared losses and native response. A native refusal or exception retains its native form. The local v1 profile admits device execution with a known zero provider cost.

Run `npm test` in the source checkout for the portable contract fixtures. The native cross-product qualification runs in [Trading PR 8](https://github.com/huijoohwee/agentic-trading-platform/pull/8) against [Graph PR 2064](https://github.com/huijoohwee/agentic-graph/pull/2064).

## Cloud Run server

Run `node server.mjs` to start the stateless read-only HTTP server on `HOST` (default `0.0.0.0`, or `--host`) and `PORT` (default `8080`, or `--port`), or import `createGatewayServer` from `./server.mjs`. Set `AGENTIC_GATEWAY_REVISION` to publish an explicit commit revision on `/healthz` (otherwise `server.mjs` falls back to `K_REVISION` or a clean local Git `HEAD` when `.git` is present, and runs cleanly without `.git`). `server.mjs` and `npm run dev` share `tools/gateway-http.mjs` with zero runtime npm dependencies. Run `node --test test/server.test.mjs` to verify the server, graceful drain, and container/workflow contracts.

`server.mjs` accepts `GET` and `HEAD` only (`405` with `Allow: GET, HEAD` otherwise) and sends enforced `Content-Security-Policy` plus strict response headers on every route:

- `/` (with `/manifest.webmanifest`, `/sw.js`, `/icons/icon-any.svg`, `/icons/icon-maskable.svg`, `/reference-view.css`, `/reference-view.mjs`, and `/shared/*`) serves the installable offline Reference Browser PWA without loopback-only links.
- `/healthz` returns `{status: 'ok', service, version, revision, uptimeSeconds}`; `/readyz` returns `200` with verified reference, preset, and profile counts/digests, flipping to `503` while draining on `SIGTERM` or `SIGINT`.
- `/references/index.json`, `/references/pin.json`, and `/references/browse.json` serve the verified reference catalog, pin, and browse projection.
- `/presets` and `/presets/index.json` serve preset metadata without reading prompt bodies; `/presets/pin.json`, `/presets/<id>`, and `/presets/bodies/<sha256>.txt` serve the pin, verified preset selection, and SHA-256-verified text bodies.
- `/profiles` runs offline provider and capability discovery with optional `?facts=a,b&route=r` filters.

Build and run the multi-stage `node:22.22.3-alpine` non-root (`USER node`) container locally with `Dockerfile`:

```sh
docker build -t agentic-gateway .
docker run --rm -p 8080:8080 -e AGENTIC_GATEWAY_REVISION="$(git rev-parse HEAD)" agentic-gateway
```

`.github/workflows/deploy-cloud-run.yml` is a manual `workflow_dispatch`-only workflow and never deploys automatically. Preflight fails closed unless dispatched from `refs/heads/main` with a 40-hex `revision` verified as an ancestor of `origin/main`, `confirm_zero_cost_cap=true`, Workload Identity Federation variables (`GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `GCP_ARTIFACT_REPOSITORY`), and non-empty `GCP_BILLING_ZERO_CAP_PROOF` secret confirming a hard `$0` billing cap. After `npm ci --ignore-scripts --no-audit --no-fund`, `npm test`, and `node --test test/server.test.mjs` pass on the exact revision, it deploys the exact-SHA image with `--min-instances=0`, `--max-instances=1`, `--no-allow-unauthenticated` by default, and `/healthz` + `/readyz` readback verification.

## Governing references

Find owner files by ID or alias in the [pinned reference index](references/README.md). The optional `agentic-gateway/references` module lists metadata offline and verifies the bytes supplied by the host on selection.

## Prompt presets

The optional `agentic-gateway/presets` export reads a pinned metadata index. Its `list()` operation reads zero prompt bodies. `select(idOrAlias, readBody)` reads a single content-addressed text body, checks its SHA-256, and returns the text and metadata. The host handles explicit submission.

Edit shared presets in [catalog/PROMPT-PRESETS.md](catalog/PROMPT-PRESETS.md). Run `npm ci`, `npm run presets:build`, then `npm test`. Commit the authored Markdown and its generated index, pin and body files together. The source revision in the index is the Git blob ID of the Markdown. Consumers pin a gateway commit. The OS compatibility export retains its existing path and refreshes from a gateway commit.

## Hosted MCP routing

Import `createHostedMcpGateway` from `agentic-gateway/provider-profiles` on the credential-owning host. The factory loads the hosted adapter on demand. Each provider has one binding. Omitting `provider` selects Cloudflare. Supabase requires both `provider: 'supabase'` and the exact bound development project reference on every call.

```js
import { createHostedMcpGateway } from 'agentic-gateway/provider-profiles';

const gateway = await createHostedMcpGateway([
  {provider: 'cloudflare', accountId, reserve: reserveCloudflareCall},
  {provider: 'supabase', projectRef, reserve: reserveSupabaseRead},
]);
const identity = await gateway.callTool({tool: 'whoami'});
const tables = await gateway.callTool({
  provider: 'supabase', projectRef, tool: 'list_tables',
  arguments: {schemas: ['public']},
});
```

Cloudflare uses its API MCP endpoint. It supports `whoami`, `docs`, `search` and `execute`. The adapter binds `execute` to the configured `account_id`. Supabase uses its hosted endpoint with `project_ref`, `read_only=true` and `features=database`. Its allowlist contains `list_tables`, `list_extensions` and `list_migrations`. The gateway rejects other Supabase tools, project overrides, duplicate provider bindings and unknown selectors before reserving a call. [Cloudflare MCP](https://github.com/cloudflare/mcp) · [Supabase MCP](https://github.com/supabase/mcp)

Implement each `reserve(effect)` on the trusted host. The frozen effect contains `provider`, `scope` (account ID or project reference), `endpoint`, `tool` and the exact `argumentsJson`. Verify the credential, current Free plan, provider-enforced zero charge including downstream effects, and sufficient quota. For Cloudflare `execute`, verify the exact code and use a credential restricted to the bound account and authorized operations. Reject any effect whose scope or cost is unknown. Atomically reserve one call against the verified headroom before returning `{effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt, bearerToken}`. Return the original effect object and an expiry in Unix milliseconds. Keep evidence, quota accounting and tokens on the host. A reservation is spent even if the connection fails.

Each admitted call sends one MCP 2026-07-28 HTTP POST. The adapter refuses redirects and caps the response at 480,000 bytes and the transport deadline at the earlier of grant expiry or 30 seconds. Pass `{signal}` as the second argument to cancel. The native tool result, including a tool refusal or request for further input, goes back to the caller. HTTP, protocol and transport failures end the call. There is no automatic retry or provider switch. [MCP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)

## Optional provider connectors

Import `agentic-gateway/connectors/hyperframes` for standalone declarative HTML. Pass the source and a browser document to `importHyperframesHtml` to get inspected HTML, composition identity, dimensions, duration in milliseconds and ordered clip intervals. The host applies clip visibility at each seek. The authored HTML remains the editable source.

Use `agentic-gateway/connectors/moomoo-coverage` with the packaged catalog and public field register for offline discovery. `publicRoutes(catalog)` keeps the documented REST, MCP and Push spellings and their source digests. `coverageRelations(catalog, routes)` looks up tools and references in both directions. `httpFieldInventory(register, catalog)` exposes individual field records, and `namingDictionaries(catalog)` resolves the published dictionary links. The consumer supplies its own admission and evidence when displaying a route.

Use `agentic-gateway/connectors/moomoo-market-rest` for documented market reads. `marketRestRoutes` includes the nine ARK routes; `describeMoomooArk(tool)` exposes their field types and bounded inputs, while `buildMoomooMarketRequest` and `projectMoomooMarketResponse` validate requests and project saved response text. These functions do not send requests or own credentials, rights, quota, or retention; the host owns those decisions.

Import `agentic-gateway/connectors/hitpay` for HitPay payment requests and webhook checks. `buildHitpayPaymentRequest` defaults an API key to the sandbox and a Vercel bearer token to live `HITPAY_ACCESS_TOKEN`. Amounts stay decimal text. PayNow QR is limited to the documented QR methods, and FPX is live-only. `verifyHitpaySignature` checks `Hitpay-Signature` over the raw body with that webhook endpoint's salt. `verifyHitpayParameterHmac` checks the older `hmac` field with the API-key salt. A checkout redirect is not payment proof. The connector does not send requests, store secrets, refund, transfer, or change settings. `hitpayMcpClientConfig` points Cursor at `https://mcp.hit-pay.com/`. Hosted MCP and WebMCP keep HitPay's published read and confirmation limits. `planHitpayStripeCheckout` maps a Stripe Custom Payment Method to a HitPay one-time payment, a tokenized auto-charge, or an out-of-band invoice. PayNow cannot be tokenized. Cards, ShopeePay, GrabPay, and Touch 'n Go can. The Stripe PaymentIntent stays incomplete until a Payment Record is reported, and an invoice is marked paid out of band only after HitPay status is completed. Consumers such as agentic-graph import this module instead of copying payment rules. [Build with AI](https://docs.hitpayapp.com/apis/guide/build-with-ai) · [Create payment request](https://docs.hitpayapp.com/apis/payment-request/create-request) · [Webhooks](https://docs.hitpayapp.com/apis/guide/events)

Import `agentic-gateway/connectors/stripe-payment-link` to build a Stripe Payment Link without sending it. `buildStripePaymentLink` accepts up to 20 fixed or inline prices, a recurring trial, promotion codes, and a completed-session limit. That limit counts how many customers can use the link, not how many times a subscription bills. Customers can choose an amount only for one quantity of one price, and that price cannot recur. Omit `paymentMethodTypes` to keep Stripe’s dynamic methods. `shareStripePaymentLink` adds the documented reference, email, promotion-code, and UTM parameters to a `buy.stripe.com`, `book.stripe.com`, or `donate.stripe.com` URL. The secret key stays in `STRIPE_SECRET_KEY`. [Payment Links](https://docs.stripe.com/payment-links.md)

Import `agentic-gateway/connectors/moomoo` to project a one-symbol OpenD snapshot. `replayMoomooSnapshot(symbol, response)` labels local evidence as replay. `bindMoomooSnapshot(client, grant)` accepts an authenticated quote client and an explicit one-read entitlement with a zero USD cost and expiry. The host supplies that evidence and selects the online read. The optional Python bridge uses the operator’s local OpenD and separately installed SDK.

[Qualified features, losses and verification](qualification/provider-handoff.md)

### Saved securities history

For a saved securities history page, import `buildMoomooSecuritiesHistoryRequest` and `projectMoomooSecuritiesHistoryResponse` from `agentic-gateway/connectors/moomoo-securities-history`. Supply `account_orders_history` or `account_fills_history`, the original request selectors including the exact decimal account ID and trading market, and the response text to the projection. It returns exact amounts, microsecond timestamps and the next opaque page flag. Each call reads one page locally. The account comes from the request path. Provider pages omit a stream cursor and normally omit an account ID. Order windows select by creation time, so reconciliation also needs a baseline for orders already working when a connection drops. Fill windows select by update time.

For the orders already working at disconnect, use `buildMoomooOpenOrdersRequest` and `projectMoomooOpenOrdersResponse` from the same module. Follow each returned `next_page_flag` until `completed`. Pass the selected `{acc_id, trd_market}` and saved `{request: {method, path}, wire}` exchanges to `replayMoomooOpenOrdersBaseline` in request order. It returns `working_orders` and `terminal_orders` only after it verifies the entire page chain. For one file at a time, create a listing with `createMoomooOpenOrdersBaseline`, call `append` with each saved exchange and call `result` after completion. A rejected page can be retried. Unknown statuses remain visible on individual pages and prevent classifying a baseline. A completed listing describes the captured pages. The stream still needs independent account and continuity evidence. [Open orders](https://open.moomoo.com/api/trading/order/get-open-orders) · [Order statuses](https://open.moomoo.com/api/trading/naming-dictionary#order-status)

For a sequence of saved history pages, call `createMoomooSecuritiesHistoryPages(tool, {acc_id, trd_market})`, then `append({request, wire})` for each original GET and response. Each result contains that page’s records, its position in the saved files, and whether the first saved request already had a continuation flag. A rejected page leaves the reader ready to retry. The returned window uses exact Unix microseconds. When both time selectors default to the provider’s clock, its absolute bounds are unknown.

### Offline provider discovery

`discoverProviderProfiles(hostFacts)` from `agentic-gateway/provider-profiles` loads metadata only. The optional gateway module registers both manifests with the existing resolver. Each entry returns its input, output, features, losses and per-route requirements. The caller supplies only facts it can establish. For example, a Trading process can declare `snapshot-replay` and `opend-reader` without checking a port or reading credentials.

`createResolver(entries).discover(hostFacts)` also assesses any registered manifest with per-route requirements. `available` means the supplied facts satisfy those requirements. Native invocation still applies the host's binding, cost and grant checks. Existing `discover()` callers retain their original response shape. The manifest revision is the connector’s Git blob ID, and its schema digest covers the functional profile and its route requirements. Consumers pin the complete gateway package.

## Import and export

Applications can import individual transfer modules in a browser or Node host. Each module works offline. Importing one loads no provider connectors.

- `agentic-gateway/transfer/copied-page` stages HTML or plain text supplied with a source URL. Create one store per workspace with `createPageCaptureStore({maxBytes})`. Pass the result of a user-initiated `readCopiedPage()` or a paste to `store.stage(url, html, text)`, then call `store.consume(requestUrl)` once. The host converts the returned source content for display.
- `agentic-gateway/transfer/browser-files` supplies file picker, write and Blob download functions. Host renderers can supply any file type, including documents, images and 3D scenes. For imports, `importWithFallback` dispatches the selected source to a primary host handler. The host declares which results it accepts and which errors permit fallback.
- `agentic-gateway/transfer/record-export` exposes `recordFormats`, `serializeRecordView` and `downloadRecordView`. Supply ordered columns and rows, and optionally a transposed orientation. CSV protects spreadsheet formula cells. JSON retains column order, duplicate labels and scalar types. Markdown escapes table syntax. The caller chooses the records its view permits exporting.
- `./connectors/web-app-manifest.mjs` and `./connectors/web-app-capabilities.mjs` validate W3C/PWA manifests offline (separate `any` and `maskable` icons, `window-controls-overlay`, `file_handlers`, `share_target`, `protocol_handlers`) and bridge `launchQueue` files, Web Share / Share Target payloads, zero-timer input-mode hysteresis, and managed configuration without User-Agent sniffing. [Web App & PWA Guide](docs/web-app-pwa.md)

The optional `agentic-gateway/connectors/openai-audio` export transcribes an uploaded file and requests WAV speech from a locally operated OpenAI-compatible server. Supply its loopback `/v1` base URL and installed model ID. Requests run on explicit invocation, accept an abort signal and time out after 30 seconds. The adapter requires no API key and follows the dedicated file transcription and speech contracts. [Audio API guide](https://developers.openai.com/api/docs/guides/audio)
