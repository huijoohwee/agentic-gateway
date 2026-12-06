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

## Provider Connectors & Transfer Modules

- **Open Data & Spatial**: `connectors/open-data-http`, `connectors/open-data-analytics`, `connectors/open-data-catalog`, `connectors/open-data-sg-rail`, `connectors/google-maps-mcp` ([Guide](docs/google-maps-mcp.md)).
- **Developer, Creative & Extensions**: `connectors/github-mcp` ([Guide](docs/github-mcp.md)), `connectors/blender-mcp` ([Guide](docs/blender-mcp.md)), `connectors/browser-extension` & `connectors/chrome-web-store` ([Guide](docs/chrome-web-store.md)), `connectors/hyperframes`, `connectors/openai-audio`.
- **Commerce & Market Replay**: `connectors/hitpay`, `connectors/stripe-payment-link`, `connectors/x402-{wire,qualification,facilitator}` ([Guide](docs/a2a-x402.md)), and offline `connectors/moomoo*` ([Qualification](qualification/provider-handoff.md)).
- **Commerce Protocol Interoperability**: `connectors/{commerce-interoperability,ucp-commerce,acp-commerce}` provide offline, version-pinned UCP and ACP checkout descriptors in the `commerce` MCP profile. The adapters do not fetch profiles, add credentials, dispatch requests, complete checkouts, or authorize settlement. See [the protocol boundary and source pins](docs/protocol-interoperability.md).
- **Web App / PWA & Transfer**: `connectors/web-app-{manifest,capabilities}` ([Guide](docs/web-app-pwa.md)), `transfer/{copied-page,browser-files,record-export}`.
