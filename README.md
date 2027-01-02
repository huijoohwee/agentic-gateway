# agentic-gateway

A headless JavaScript resolver, zero-dependency MCP Server (`stdio`, stateless Streamable HTTP `/mcp`, and browser WebMCP), and `$0` capability/open-data connector suite. It runs offline or over allowlisted `$0` read-only endpoints in a browser, edge worker, or Node.js (`>=22.23.0`) host with zero runtime npm dependencies.

## Quick start: MCP Server, Profiles & Portable Skills

Run the MCP server over `stdio` (default), stateless Streamable HTTP (`POST /mcp` + `GET /healthz`), or in-process CLI:

```sh
# Stdio MCP server with focused open-data profile and $0 live public APIs enabled
node bin/agentic-gateway-mcp.mjs --stdio --profile=open-data --enable-open-data

# Stateless Streamable HTTP MCP server on loopback
node bin/agentic-gateway-mcp.mjs --http --host=127.0.0.1 --port=3000 --profile=open-data --enable-open-data

# Inspect profile tools or invoke a tool deterministically from the CLI
node bin/agentic-gateway-mcp.mjs --list-tools --profile=mobility
node bin/agentic-gateway-mcp.mjs --call=gateway.tools.recommend '{"query":"nearest MRT station and rainfall"}'
```

- **Protocol & Transport Guide**: [docs/MCP.md](docs/MCP.md) (`2026-07-28` stateless + `2025-11-25` initialize, `<=256 KiB` wire caps, `Origin`/`Host` DNS-rebinding guards, `ToolAnnotations`, Tier 0–3 `$0` security policy).
- **Public Open-Data & Analytics Suite**: [docs/open-data.md](docs/open-data.md) (`open-data-http`, `open-data-analytics`, `open-data-catalog` with `sg-public` datasets/SingStat/NEA/ACRA/LTA/OneMap, and offline `open-data-sg-rail`).
- **Local Tables & Read-Only SQL**: [docs/tables.md](docs/tables.md) (`--tables=<module>`, `--profile=tables`) lets data-analysis skills and plugins explore, profile and query tables on this computer.
- **Portable Agent Skills & Plugin Manifests**: `skills/gateway-mcp/SKILL.md`, `skills/open-data-research/SKILL.md`, `skills/table-analysis/SKILL.md`, `server.json`, `plugins/agentic-gateway/plugin.json`, `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json`, and `.mcp.json`.

## Local Reference Browser & Resolver API

Run `npm run dev` to browse verified owner catalogs locally at `http://127.0.0.1:4178/`. Filter schemas, dictionaries, parameters, skills, and `/`, `@`, `#` tokens in Table, Multi-Dimensional, or Kanban views. Run `npm test` for contract suites and `npm run test:browser` for desktop/mobile browser checks.

Import `createResolver` and `validateManifest` from `agentic-gateway` to register `{manifest, bindings}`, discover routes against `hostFacts`, and invoke device capabilities admitted with `costUsd: 0` and `offline: true`.

## Cloudflare Worker & Stateless HTTP Server (`server.mjs`)

Run `node server.mjs` (default `0.0.0.0:8080`, or import `createGatewayServer` from `./server.mjs`). `server.mjs` and `npm run dev` share `tools/gateway-http.mjs` with zero runtime npm dependencies:

- `GET`/`HEAD` routes serve the installable offline Reference Browser PWA (`/`, `/manifest.webmanifest`, `/sw.js`, `/icons/*`), `/healthz`, `/readyz` (`503` while draining on `SIGTERM`/`SIGINT`), `/references/*`, `/presets/*`, and `/profiles` under enforced `Content-Security-Policy` and security headers (other methods on non-`/mcp` routes return `405` with `Allow: GET, HEAD`).
- `/mcp` serves stateless Streamable HTTP MCP (`POST /mcp`, `OPTIONS /mcp`, and `405` `Allow: POST, OPTIONS` on `GET`/`DELETE /mcp`).
- Run the Cloudflare Worker locally with `npm run dev:cloudflare`; `npm run build:cloudflare` stages the bounded static/runtime assets and runs `cf build` without uploading. The Node HTTP server remains available through `node server.mjs` and `npm run dev` for local runtime work.
- `.github/workflows/deploy-cloudflare-worker.yml` is manual and requires an exact `main` revision, Cloudflare credentials, a rollback target, and explicit Free-plan/$0/quota evidence. It first deployed the Worker to `https://agentic-gateway.huijoohwee.workers.dev` on 2026-12-27, with the read-only `open-data` tool profile, no caller authentication and WhatsApp off. Every deployment needs a new billing receipt, which is valid for at most one hour, for one revision and on one UTC day. `tools/cloudflare-free-plan.mjs` compares it with the live subscriptions and refuses paid, trial, contract and unknown plans; R2 is the only metered plan it accepts, at no more than half of each free limit. Cloudflare does not list Workers Free through its API, so the receipt must state the plan that the dashboard shows. For `rollback_version_id`, give the Worker version that is live now; `NO_PREVIOUS_WORKER` is only for an account without this Worker.
- `/mcp` refuses to start with Tier 2 tools unless callers must authenticate, loopback included. Set `AGENTIC_GATEWAY_MCP_BEARER_TOKEN`; see [caller authentication](docs/MCP.md#caller-authentication-over-http).
- The Worker deployment binds no WhatsApp secret and serves no WhatsApp tool. Run WhatsApp on a Node host that has a message channel.

## WhatsApp replies

`gateway.whatsapp_business_tools.setup` lists, offline, the steps to set up an account with Meta's WhatsApp Business Tools MCP in one of Meta's supported clients, the webhook address for your host and the environment variable names it needs. See the [setup handoff specification](docs/prd-tad-adr-mvp-gtm-agentic-gateway-whatsapp-business-tools-mcp.md).

`npm run rehearse:message-channel` posts signed local fixtures through the webhook route and prints every request body and turn state. It needs no Meta account and makes no outside connection. Add `-- --practice` to keep a host running on the same fixtures and try the setup, read and send tools from your own MCP client.

To answer people in chat, give `createGatewayServer` a `messageChannel`. The channel accepts each message once, calls your handler, and sends at most one reply inside the 24-hour window and the monthly cap. Otherwise it records why it stayed silent. `turn.first` stays true until a reply has been sent in the conversation, so use it for a notice that must not be skipped.

A draft with `control: 'handoff'` pauses the conversation. Later messages then go to `onHeld`, and a person can send one reply to each with `messageChannel.answer(turnId, draft)` or the Tier 2 tool `gateway.whatsapp_cloud.send`. `messageChannel.resumeConversation(senderKey)` turns automatic replies back on. If a held message asks to stop, return a draft with `control: 'stop'` from `onHeld`: the conversation closes, the draft is sent once as the confirmation, and only the restart word reopens it. The channel does not recognize stop words itself.

```js
import { createMessageChannel } from 'agentic-gateway/connectors/message-channel';
import { callWhatsAppCloudTool } from 'agentic-gateway/connectors/whatsapp-cloud';

const messageChannel = createMessageChannel({
  store,   // your durable MessageTurnStore; createMemoryTurnStore() is for tests only
  handler: async turn => ({ kind: 'text', text: 'Which area do you mean?' }),
  send: call => callWhatsAppCloudTool({ ...call, accessToken, phoneNumberId }),
  onHeld: async ({ turn, reason }) => { /* show the message to a person, or return a stop draft */ },
  policy: { phoneNumberId, senderKeySecret, timeZone: 'Asia/Singapore' },
});
```

In your own server, pass the raw body to `receiveWhatsAppWebhook({ body, signature, appSecret, channel })`, send the answer it returns, then call `messageChannel.drain()`. Call `drain()` at start-up and about once a minute too: it resumes stored turns and deletes expired data. Template status, account and display-name changes arrive at `onEvent` as `account_change` events. Turn and draft shapes are in [message-channel.d.mts](connectors/message-channel.d.mts), and store duties in [message-channel-store.d.mts](connectors/message-channel-store.d.mts). Live use is not approved; see F6 in the [specification](docs/prd-tad-adr-mvp-gtm-agentic-gateway.md#conversational-channel-turns--built-offline).

## Governing References, Prompt Presets & Hosted MCP Routing

- **Pinned References (`agentic-gateway/references`)**: [references/README.md](references/README.md) lists SHA-256-pinned guidelines, schemas, dictionaries, and portable skills.
- **Prompt Presets (`agentic-gateway/presets`)**: [catalog/PROMPT-PRESETS.md](catalog/PROMPT-PRESETS.md) defines SHA-256-verified prompt presets (`npm run presets:build`).
- **Hosted MCP Routing (`agentic-gateway/provider-profiles`)**: `discoverProviderProfiles(hostFacts)` inspects capability manifests offline; `createHostedMcpGateway(bindings)` dispatches host-reserved `$0` single-call MCP `2026-07-28` requests (`cloudflare`, `google-maps`, `byteplus-supabase`, `tiktok-ads`, `self-hosted-mcp`) with `<=480,000` B caps and zero retries.

## Table handoff — reference implementation: Lark Base

**Default: occasional offline export.** Use the provider's Excel/CSV export and existing local importers; no connector, background service or credentials are needed for downstream file use. CSV is flat interchange, XLSX is spreadsheet handoff, and native Base files remain provider-specific. Verify the export's table/view/field scope; do not assume stable IDs, relations or rich metadata survive. Keep a schema/identity manifest when reconciliation matters. Markdown is a derived presentation, not a canonical data or synchronization format. A browser URL is only a locator, and can select a non-table block.

**Advanced: explicit read-only refresh.** Import `createLarkBaseClient` and `projectLarkBaseSnapshot` from `agentic-gateway/connectors/lark-base`. A trusted server/device host supplies `{sourceId, baseToken, tableId, viewId?, identity: 'user', principalId, fieldIds, reserve}` at runtime; business callers cannot choose the source, endpoint, identity or field set. Reuse the existing exact-effect, expiring hard-$0 reservation contract described below, now for each `fields`/`records` effect. The host must verify current permission and quota; a grant object alone is not proof. Never put credentials or tenant bindings in browser bundles, fixtures or repository configuration.

Construction makes no request. `client.read()` acquires on first use and returns the same immutable cached snapshot thereafter; `client.read({refresh: true}, {signal})` explicitly reacquires, and `client.clear()` drops only the volatile cache. Cache is per bound principal/client with no TTL, timer, retry, polling or cross-user sharing: its `fetchedAt` must remain visible. Concurrent refreshes and clearing during refresh reject `BUSY`; a failed refresh preserves the accepted snapshot. Discard the client/cache when permissions or principal change. No OAuth, write endpoints, live host or scheduler is supplied.

The reader uses schema GET and read-only records/search POST, with selected field names resolved from stable field IDs. Text, number and checkbox are supported; unknown field/value types reject. It checks selected schema again after pagination and fails on observed drift, duplicates, unexpected fields, incomplete totals or cursor loops. The result is `record-snapshot/v1`: source identity, timestamp, columns, namespaced row IDs and typed rows, plus original selected `rawRecords` and explicit rich-text display losses. Rich text/link targets remain in raw values; projections expose display text only. `completeness: 'query-window'` and `transactionallyConsistent: false` are intentional: paging and schema comparisons cannot establish an atomic provider snapshot. No Base token or bearer is returned.

Limits: 64 selected columns, 1,000 schema fields, 2,000 records, 10 pages per phase, 24 total calls, 480,000 combined response bytes, 480,000 snapshot bytes, 16,000 request bytes and a 30-second deadline; scalar strings are at most 1,024 UTF-8 bytes. The shared transport rejects redirects and exposes only `LARK_DATABASE_*` error codes, never provider bodies or credentials. One explicit refresh is schema-before → records → schema-after; cached local fan-out adds zero provider requests.

`projectLarkBaseSnapshot(snapshot, {id, name})` reuses the scalar projection owner and returns `table`, literal `cells`, `view` and native `provenance`, with no invented SQL-function metadata. Use existing Base/Sheets relational consumers, typed worksheet input, and `serializeRecordView` for CSV/JSON/Markdown. Preserve the original snapshot beside derived files; matrix JSON/CSV/Markdown alone does not contain identity or rich metadata. Worksheet row limits still apply independently, and Graph Markdown rendering is a presentation rather than a byte-exact canonical store. Existing sanitized Graph knowledge ingestion is intentionally retained, not replaced.

The [joined specification](docs/prd-tad-adr-mvp-gtm-lark-suites.md) records the default/advanced decision, VCCs, boundaries and pending adoption. Validation is synthetic and offline under `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1`; this candidate does not configure live access, adopt downstream pins or add UI/tool routes.

## Lark Base Database (optional, read-only)

Import `createLarkDatabaseClient` and `digestLarkDatabaseReadContract` from `agentic-gateway/connectors/lark-base-database`. A trusted host binds `sourceId`, the real application `siteToken` (not a Base token or the public Lark homepage), `environment: 'preview' | 'prod'`, `identity: 'user' | 'bot'`, `principalId`, and an allowlist of `{functionId, contractDigest}`. Obtain and review the published function contract under that same identity, then persist its digest; never automatically approve a changed contract. The host's `reserve(effect)` must verify the authenticated principal, allowed function/deployment, provider-backed hard-$0 cap and remaining quota, and atomically issue `{effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt, bearerToken}` for that exact effect. These fields are a trusted-host contract, not proof supplied by a browser. Keep this client and credentials server-side.

When this host already has an authenticated `lark-cli` session, `createLarkDatabaseCliClient` from the same module wires that session into the existing SQL reader contract. It binds `createLarkCliFetch` and `createLarkCliReserve` internally, preserves the reviewed function allowlist and digest pinning, and still requires explicit `{sourceId, siteToken, environment, identity, principalId, functions}` input from the caller. This convenience path reduces local host glue; it does not widen remote authority.

For a concrete host-side assembly pattern that constructs both CLI-backed clients from explicit config, see [docs/lark-cli-host-example.mjs](file:///Users/huijoohwee/Documents/GitHub/agentic-gateway/docs/lark-cli-host-example.mjs). That module now also exposes `buildExampleLarkCliHostConfigFromEnv(...)` and `createExampleLarkCliHostFromEnv(...)` for a small env-driven adoption path. The exact variable list is documented in [docs/lark-cli-host-env.md](file:///Users/huijoohwee/Documents/GitHub/agentic-gateway/docs/lark-cli-host-env.md).

`client.read({functionId, params})` reads current function detail, requires an exposed, ready SQL function explicitly classified `access: 'read'`, verifies the full reviewed contract digest, and invokes it once. Only declared primitive/array parameters are accepted; provider SQL performs final schema and authorization validation. Both requests need independent reservations. The fixed global Lark API origin, site, environment, identity and function cannot be overridden through business parameters. Redirects, retries, AI, mutation and unknown-access functions are refused. Each read has a 30-second deadline, a 480,000-byte combined response budget, a 16,000-byte request budget and a 2,000-row ceiling. Function detail and invocation are not atomic: the host must control deployment changes; the digest alone cannot prevent a concurrent remote replacement or grant authority.

Responses contain `sourceId`, `functionId`, `fetchedAt`, `rowCount`, `rows`, optional `logId` and `completeness: 'query-window'`. A successful bounded SQL query is not a complete Base snapshot. Database Function reads use the application owner's data scope, so each published query must enforce caller visibility and select only permitted columns; neither hidden UI nor native Base permissions are sufficient. No automatic account switch, credential discovery, Base schema change, cache, database import or write-back is provided.

`projectLarkDatabaseResult(result, {id, name, key, columns})` from `agentic-gateway/connectors/lark-base-database-projection` maps explicitly selected scalar columns (`{id, name, source, kind}`) to the existing Base relational-table contract, literal typed Sheets cells, and a Gateway record-export view. Supported kinds are `text`, `number` and `boolean`; nulls and stable row IDs are preserved, unsupported values are rejected. Use `table` with Base's `defineRelationalTable` or Sheets' `addTable`, `cells` with Sheets' `setValues`, and `view` with Gateway's `serializeRecordView` for formula-safe CSV or escaped Markdown. Graph can use its existing document import for that Markdown; its existing sanitized Lark snapshot reader is not replaced, and no `complete: true` knowledge-source envelope is fabricated. Local Database persistence remains an explicit host-authorized operation, not a second writable authority for Lark-owned data.

Projection accepts the client result directly and requires each row to contain only the selected source fields plus the key. It permits up to 64 columns and 2,000 rows, with 1,024-byte scalar strings and separate 480,000-byte combined-input and total-output budgets. Sheets relational tables can retain the full bounded result, but worksheet cells currently allow 512 rows including the header: split larger matrices across worksheets or use the relational table instead; `addTable` does not populate worksheet cells. Keep `provenance` alongside exports because CSV/Markdown serialization alone does not carry it.

`discoverProviderProfiles(hostFacts)` includes `data/lark-base-database` and its missing host requirements without accessing Lark. The exported profile is `agentic-gateway/connectors/profiles/lark-base-database.json`; satisfying discovery facts is not a grant to invoke. The optional client is not registered as a public MCP tool.

All validation here is offline/fixture-based unless separately recorded. Installing the CLI skill does not configure a site, authenticate this host, prove a zero-cost entitlement or publish consumer dependency pins.

## Notion and Airtable (optional, read-only query windows)

Import `createNotionClient` from `agentic-gateway/connectors/notion`, `createAirtableClient` from `agentic-gateway/connectors/airtable`, and `projectRecordSnapshot` from `agentic-gateway/connectors/record-snapshot`. These headless adapters share the scalar projection owner with Lark while retaining separate provider contracts. Offline export remains the default for occasional handoffs; no new public MCP tools, UI routes, dependencies or writable synchronization authority are introduced.

A trusted server/device host binds `sourceId`, `principalId`, `maxRows` (1–100, a local window ceiling), `resultMapping` and `reserve`. Notion additionally requires `dataSourceId` and calls only `notion-query-data-sources` with `mode: 'rows'`, a bound `collection://` locator and `limit`; SQL and view creation are unavailable. Airtable additionally requires `baseId`, `tableId`, unique selected `fieldIds` and an explicitly reviewed `protocolVersion: '2026-07-28' | '2025-06-18'`; it calls only `list_records_for_table` with those bindings and `pageSize`. Airtable protocol support is not inferred or auto-negotiated: the host must qualify its selected version before live use. The fixed origins are `https://mcp.notion.com/mcp` and `https://mcp.airtable.com/mcp`.

`resultMapping` is an explicit host-reviewed decoding contract, not an assumed provider schema:

```js
{
  encoding: 'structured', // or 'json-text' for one JSON text content block
  rowsPath: ['reviewedRowsProperty'],
  keyPath: ['reviewedStableKeyProperty'],
  valuesPath: ['reviewedValuesProperty'], // [] when values are on the row itself
  hasMorePath: null, // or the reviewed path to a boolean continuation indicator
  columns: [{ id: 'title', name: 'Title', source: 'reviewedTitleProperty', kind: 'text' }]
}
```

Paths are arrays of literal object keys, never expressions. Verify the current tool schema, read-only semantics, field visibility and stable key under the same principal before binding; there is no automatic tool discovery, contract approval or permission proof. Public Airtable docs do not specify a stable record-result/cursor schema. Notion documents rows under `results` and `has_more`, but the MCP content encoding and stable-key selection still require host review. The example above is schematic, not a ready-to-use provider result shape. Missing selected fields, non-string/duplicate keys, rich objects, unsupported kinds or scalar coercion fail closed. Unselected metadata is discarded; this is not a lossless provider export. Notion string values retain provider Markdown literally, and `textFormat: 'provider-markdown'` records that fact. Airtable strings are also literal, not rendered HTML.

Each outbound POST has its own frozen effect `{provider, sourceId, principalId, endpoint, method, protocolVersion, rpcMethod, tool, bodyJson}`. `reserve(effect)` must authenticate the principal and verify current authorization, reviewed read-only tool semantics, quota and provider-backed hard-$0 entitlement, then atomically return `{effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt, bearerToken}` with that exact effect object. These fields are a trusted-host contract, not proof from a browser. Every legacy initialization/notification also requires a reservation. No OAuth, PAT setup, credential discovery/refresh, identity switching or paid fallback is supplied; credentials and bindings must remain outside browser bundles and repository fixtures.

Construction is offline. `client.read()` acquires once and returns the same deeply frozen volatile cache; `client.read({refresh: true}, {signal})` explicitly reacquires, and `client.clear()` only drops the cache. A failed refresh preserves the previous value. Concurrent refreshes and clear-during-refresh reject; a cached read during refresh returns the previous value. There is no TTL, timer, retry, background poll, cross-principal cache or persistence. Discard the client when permissions or principal change and display `fetchedAt` when consuming cached data.

Reads produce `record-query-window/v1`: native provider/source/collection/principal provenance, namespaced stable row IDs, timestamp, ordered nullable scalar columns and rows, `completeness: 'query-window'`, `transactionallyConsistent: false`, and `hasMore: boolean | null`. A null continuation flag means unknown; even false is not a complete-workspace or atomic-snapshot claim. Neither adapter auto-pages: Notion rows mode has no cursor, and Airtable cursor semantics are not invented. Limits are 64 selected columns, 1,024 UTF-8 bytes per scalar/identity, 480,000 combined response bytes, 16,000 request bytes, at most 24 requests and a 30-second overall deadline. The neutral snapshot supports at most 2,000 rows, but each provider read is locally capped at 100. Projection separately bounds combined input and total output to 480,000 bytes. Transport failures expose redacted `READONLY_MCP_*` codes; record validation uses `RECORD_*` codes. Redirects, nonterminal MCP results, write dispatch, SSE reconnection and follow-up resource URLs are refused.

`projectRecordSnapshot(window, {id, name})` returns `table`, literal typed `cells`, `view` and `provenance`. Reuse Base/Sheets relational consumers, Sheets worksheet input and `serializeRecordView` for formula-safe CSV or escaped Markdown. Keep the window/provenance beside derived files; Markdown is presentation rather than a canonical store, and Graph's existing sanitized knowledge ingestion remains separate. Worksheet limits and local persistence authorization still apply. Downstream dependency pins are not adopted by this candidate, and validation is synthetic/offline under `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1`, not live provider compatibility evidence.

Protocol and tool references: [Notion MCP clients](https://developers.notion.com/guides/mcp/build-mcp-client.md), [Notion database tools](https://developers.notion.com/guides/mcp/tools-databases-reference.md), [Airtable MCP](https://airtable.com/developers/agents/mcp/getting-started), [Airtable CLI tool discovery](https://airtable.com/developers/agents/skills-and-plugins/airtable-cli).

## Provider Connectors & Transfer Modules

- **Open Data & Spatial**: `connectors/open-data-http`, `connectors/open-data-analytics`, `connectors/open-data-catalog`, `connectors/open-data-sg-rail`, `connectors/social-posts` and `connectors/osm-businesses` ([Guide](docs/open-data.md)), `connectors/google-maps-mcp` ([Guide](docs/google-maps-mcp.md)).
- **Developer, Creative & Extensions**: `connectors/github-mcp` ([Guide](docs/github-mcp.md)), `connectors/x-mcp` ([Guide](docs/x-mcp.md)), `connectors/whatsapp-business-tools-mcp` ([Specification](docs/prd-tad-adr-mvp-gtm-agentic-gateway-whatsapp-business-tools-mcp.md)), `connectors/blender-mcp` ([Guide](docs/blender-mcp.md)), `connectors/browser-extension` & `connectors/chrome-web-store` ([Guide](docs/chrome-web-store.md)), `connectors/hyperframes`, `connectors/openai-audio`.
- **Commerce & Market Replay**: `connectors/hitpay`, `connectors/stripe-payment-link` ([Guide](docs/stripe.md)), `connectors/x402-{wire,qualification,facilitator}` ([Guide](docs/a2a-x402.md)), and offline `connectors/moomoo*` ([Qualification](qualification/provider-handoff.md)).
- **Commerce Protocol Interoperability**: `connectors/{commerce-interoperability,ucp-commerce,acp-commerce,stripe-directory}` provide offline, version-pinned UCP and ACP checkout descriptors and Stripe Directory route inspection in the `commerce` MCP profile. The adapters do not fetch profiles, add credentials, dispatch requests, complete checkouts, or authorize settlement. See [the protocol boundary and source pins](docs/protocol-interoperability.md).
- **Web App / PWA & Transfer**: `connectors/web-app-{manifest,capabilities}` ([Guide](docs/web-app-pwa.md)), `transfer/{copied-page,browser-files,record-export}`.
- **Sign-in**: `connectors/{identity-sign-in,signed-identity-token}` ([Guide](docs/identity-sign-in.md)): the one Google and GitHub sign-in for every repo.
- **File sync & storage**: `transfer/{file-sync,file-sync-folder,sync-settings}`, `connectors/file-storage` ([Guide](docs/file-sync.md)): preview, two-way sync and conflict-safe transfers for Cloudflare, GitHub, Google Drive and OneDrive.

## Offline transit inputs

`agentic-gateway/connectors/open-data-sg-network` accepts the pinned
[LTA MRT Station Exit snapshot](https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view)
dated 29 December 2026 and accessed on 31 December, under the [Singapore Open Data Licence](https://data.gov.sg/open-data-licence).
`singaporeRailNetwork(bytes)` checks SHA-256, associates station aliases and averages exit coordinates.
The dated line order follows the [LTA train map](https://www.lta.gov.sg/content/ltagov/en/map/train.html).
It includes the Circle Line extension and the
[Thomson-East Coast and Downtown line extension](https://www.lta.gov.sg/content/ltagov/en/newsroom/2026/11/news-releases/tel5-dtl3e-passenger-service-26-dec-2026.html)
that opened on 26 December 2026. It leaves out Marina South, which has not opened.
The 624 input exits include 4 withheld rows. Review departures, aliases, order, file hash, dates and exclusions
together before accepting another snapshot. The result describes a model, with no actual departure times.

`agentic-gateway/connectors/transit-feed` exposes `compileServiceDay(tables, serviceDate, literalRecords)`.
Supply verified local UTF-8 text keyed by table stem, YYYYMMDD, and the literal reader from Sheets.
The [GTFS Schedule](https://gtfs.org/documentation/schedule/reference/) subset covers one Singapore agency,
flat stops and routes of types 0–4, trips, exact stop times with pickup/drop-off 0 or 1, and calendar or
calendar_dates. Call times can extend through 47:59:59. The caller checks provenance and byte digests.
Extra tables, unresolved references, duplicate keys, approximate times, and an empty service day fail.
This adapter does not certify a feed’s compliance or fetch any data.
