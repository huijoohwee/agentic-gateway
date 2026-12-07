# agentic-gateway

A headless JavaScript resolver, zero-dependency MCP Server (`stdio`, stateless Streamable HTTP `/mcp`, and browser WebMCP), and `$0` capability/open-data connector suite. It runs offline or over allowlisted `$0` read-only endpoints in a browser, edge worker, or Node.js (`>=22.4.0`) host with zero runtime npm dependencies.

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
- **Portable Agent Skills & Plugin Manifests**: `skills/gateway-mcp/SKILL.md`, `skills/open-data-research/SKILL.md`, `server.json`, `plugins/agentic-gateway/plugin.json`, `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json`, and `.mcp.json`.

## Local Reference Browser & Resolver API

Run `npm run dev` to browse verified owner catalogs locally at `http://127.0.0.1:4178/`. Filter schemas, dictionaries, parameters, skills, and `/`, `@`, `#` tokens in Table, Multi-Dimensional, or Kanban views. Run `npm test` for contract suites and `npm run test:browser` for desktop/mobile browser checks.

Import `createResolver` and `validateManifest` from `agentic-gateway` to register `{manifest, bindings}`, discover routes against `hostFacts`, and invoke device capabilities admitted with `costUsd: 0` and `offline: true`.

## Cloud Run & Stateless HTTP Server (`server.mjs`)

Run `node server.mjs` (default `0.0.0.0:8080`, or import `createGatewayServer` from `./server.mjs`). `server.mjs` and `npm run dev` share `tools/gateway-http.mjs` with zero runtime npm dependencies:

- `GET`/`HEAD` routes serve the installable offline Reference Browser PWA (`/`, `/manifest.webmanifest`, `/sw.js`, `/icons/*`), `/healthz`, `/readyz` (`503` while draining on `SIGTERM`/`SIGINT`), `/references/*`, `/presets/*`, and `/profiles` under enforced `Content-Security-Policy` and security headers (other methods on non-`/mcp` routes return `405` with `Allow: GET, HEAD`).
- `/mcp` serves stateless Streamable HTTP MCP (`POST /mcp`, `OPTIONS /mcp`, and `405` `Allow: POST, OPTIONS` on `GET`/`DELETE /mcp`).
- Build the non-root `node:22.22.3-alpine` container via `Dockerfile`. `.github/workflows/deploy-cloud-run.yml` is manual `workflow_dispatch`-only and gated on `refs/heads/main`, a 40-hex ancestor `revision`, `confirm_zero_cost_cap=true`, Workload Identity Federation, and `GCP_BILLING_ZERO_CAP_PROOF`.

## Governing References, Prompt Presets & Hosted MCP Routing

- **Pinned References (`agentic-gateway/references`)**: [references/README.md](references/README.md) lists SHA-256-pinned guidelines, schemas, dictionaries, and portable skills.
- **Prompt Presets (`agentic-gateway/presets`)**: [catalog/PROMPT-PRESETS.md](catalog/PROMPT-PRESETS.md) defines SHA-256-verified prompt presets (`npm run presets:build`).
- **Hosted MCP Routing (`agentic-gateway/provider-profiles`)**: `discoverProviderProfiles(hostFacts)` inspects capability manifests offline; `createHostedMcpGateway(bindings)` dispatches host-reserved `$0` single-call MCP `2026-07-28` requests (`cloudflare`, `supabase`, `google-maps`) with `<=480,000` B caps and zero retries.

## Lark Base Database (optional, read-only)

Import `createLarkDatabaseClient` and `digestLarkDatabaseReadContract` from `agentic-gateway/connectors/lark-base-database`. A trusted host binds `sourceId`, the real application `siteToken` (not a Base token or the public Lark homepage), `environment: 'preview' | 'prod'`, `identity: 'user' | 'bot'`, `principalId`, and an allowlist of `{functionId, contractDigest}`. Obtain and review the published function contract under that same identity, then persist its digest; never automatically approve a changed contract. The host's `reserve(effect)` must verify the authenticated principal, allowed function/deployment, provider-backed hard-$0 cap and remaining quota, and atomically issue `{effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt, bearerToken}` for that exact effect. These fields are a trusted-host contract, not proof supplied by a browser. Keep this client and credentials server-side.

`client.read({functionId, params})` reads current function detail, requires an exposed, ready SQL function explicitly classified `access: 'read'`, verifies the full reviewed contract digest, and invokes it once. Only declared primitive/array parameters are accepted; provider SQL performs final schema and authorization validation. Both requests need independent reservations. The fixed global Lark API origin, site, environment, identity and function cannot be overridden through business parameters. Redirects, retries, AI, mutation and unknown-access functions are refused. Each read has a 30-second deadline, a 480,000-byte combined response budget, a 16,000-byte request budget and a 2,000-row ceiling. Function detail and invocation are not atomic: the host must control deployment changes; the digest alone cannot prevent a concurrent remote replacement or grant authority.

Responses contain `sourceId`, `functionId`, `fetchedAt`, `rowCount`, `rows`, optional `logId` and `completeness: 'query-window'`. A successful bounded SQL query is not a complete Base snapshot. Database Function reads use the application owner's data scope, so each published query must enforce caller visibility and select only permitted columns; neither hidden UI nor native Base permissions are sufficient. No automatic account switch, credential discovery, Base schema change, cache, database import or write-back is provided.

`projectLarkDatabaseResult(result, {id, name, key, columns})` from `agentic-gateway/connectors/lark-base-database-projection` maps explicitly selected scalar columns (`{id, name, source, kind}`) to the existing Base relational-table contract, literal typed Sheets cells, and a Gateway record-export view. Supported kinds are `text`, `number` and `boolean`; nulls and stable row IDs are preserved, unsupported values are rejected. Use `table` with Base's `defineRelationalTable` or Sheets' `addTable`, `cells` with Sheets' `setValues`, and `view` with Gateway's `serializeRecordView` for formula-safe CSV or escaped Markdown. Graph can use its existing document import for that Markdown; its existing sanitized Lark snapshot reader is not replaced, and no `complete: true` knowledge-source envelope is fabricated. Local Database persistence remains an explicit host-authorized operation, not a second writable authority for Lark-owned data.

Projection accepts the client result directly and requires each row to contain only the selected source fields plus the key. It permits up to 64 columns and 2,000 rows, with 1,024-byte scalar strings and separate 480,000-byte combined-input and total-output budgets. Sheets relational tables can retain the full bounded result, but worksheet cells currently allow 512 rows including the header: split larger matrices across worksheets or use the relational table instead; `addTable` does not populate worksheet cells. Keep `provenance` alongside exports because CSV/Markdown serialization alone does not carry it.

`discoverProviderProfiles(hostFacts)` includes `data/lark-base-database` and its missing host requirements without accessing Lark. The exported profile is `agentic-gateway/connectors/profiles/lark-base-database.json`; satisfying discovery facts is not a grant to invoke. The optional client is not registered as a public MCP tool.

All validation here is offline/fixture-based unless separately recorded. Installing the CLI skill does not configure a site, authenticate this host, prove a zero-cost entitlement or publish consumer dependency pins.

## Provider Connectors & Transfer Modules

- **Open Data & Spatial**: `connectors/open-data-http`, `connectors/open-data-analytics`, `connectors/open-data-catalog`, `connectors/open-data-sg-rail`, `connectors/google-maps-mcp` ([Guide](docs/google-maps-mcp.md)).
- **Developer, Creative & Extensions**: `connectors/github-mcp` ([Guide](docs/github-mcp.md)), `connectors/blender-mcp` ([Guide](docs/blender-mcp.md)), `connectors/browser-extension` & `connectors/chrome-web-store` ([Guide](docs/chrome-web-store.md)), `connectors/hyperframes`, `connectors/openai-audio`.
- **Commerce & Market Replay**: `connectors/hitpay`, `connectors/stripe-payment-link`, `connectors/x402-{wire,qualification,facilitator}` ([Guide](docs/a2a-x402.md)), and offline `connectors/moomoo*` ([Qualification](qualification/provider-handoff.md)).
- **Commerce Protocol Interoperability**: `connectors/{commerce-interoperability,ucp-commerce,acp-commerce}` provide offline, version-pinned UCP and ACP checkout descriptors in the `commerce` MCP profile. The adapters do not fetch profiles, add credentials, dispatch requests, complete checkouts, or authorize settlement. See [the protocol boundary and source pins](docs/protocol-interoperability.md).
- **Web App / PWA & Transfer**: `connectors/web-app-{manifest,capabilities}` ([Guide](docs/web-app-pwa.md)), `transfer/{copied-page,browser-files,record-export}`.
