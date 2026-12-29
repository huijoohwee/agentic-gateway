<!-- readiness-proof kind=contract evidence=test/mcp-server.test.mjs -->

# MCP server

`agentic-gateway` provides a zero-dependency, dual-era Model Context Protocol (`MCP`) server over newline-delimited
UTF-8 `stdio` (`bin/agentic-gateway-mcp.mjs`), stateless Streamable HTTP (`mcp/http.mjs`, `POST /mcp`), a reusable
JSON-RPC 2.0 handler (`mcp/server.mjs`), and a browser WebMCP registrar (`mcp/webmcp.mjs`). Runtime modules require
Node `>=22.23.0` and zero external npm packages.

## Host configuration (`mcpServers`) & Streamable HTTP

The npm package is not published yet, so run from a local checkout and do not `npx` the name.
Configure Claude Desktop, Cursor, Antigravity, or `agentic-os` with:

```json
{
  "mcpServers": {
    "agentic-gateway": {
      "command": "node",
      "args": [
        "/path/to/agentic-gateway/bin/agentic-gateway-mcp.mjs",
        "--stdio", "--profile=open-data", "--enable-open-data"
      ],
      "env": {
        "AGENTIC_GATEWAY_OWNERS_DIR": "/path/to/local/workspace"
      }
    }
  }
}
```

For stateless Streamable HTTP (`POST /mcp` + `GET /healthz`), start
`node bin/agentic-gateway-mcp.mjs --http --host=127.0.0.1 --port=3000` (or `node server.mjs`)
and point HTTP MCP clients at `http://127.0.0.1:3000/mcp`.

CLI flags supported by `bin/agentic-gateway-mcp.mjs`:

- `--stdio` (default): run NDJSON JSON-RPC 2.0 on `process.stdin` / `process.stdout`
- `--http`, `--host=<host>`, `--port=<port>`: run stateless Streamable HTTP MCP on `/mcp` and `/healthz`
- `--profile=<id>`: subset tools (`all`, `core`, `open-data`, `environment`, `economy`, `commerce`, `mobility`,
  `spatial`, `presets`)
- `--enable-open-data`: enable `$0` read-only live public open-data tools (`data.gov.sg`, SingStat, LTA, OneMap)
- `--enable-tier2`: enable `$0`-reserved read-only live Tier 2 tools (includes `--enable-open-data`)
- `--owners=<dir>`: resolve verified reference document bodies from `<dir>/<owner>/<path>`
- `--allow-dev-presets`: opt in to exposing Dev-only prompt presets (`prompts/list`, `prompts/get`)
- `--list-tools`, `--call=<tool> [json]`: inspect or invoke tools in-process via CLI
- `--help`, `--version`: print CLI usage or version and exit `0`

## Dual-era protocol, `stdio` & Streamable HTTP bounds

`createGatewayMcpServer(options)` in `mcp/server.mjs` negotiates both MCP protocol eras without session drift:

1. **Modern stateless `2026-07-28`**: selected when `params._meta` holds `io.modelcontextprotocol/protocolVersion`,
   `clientCapabilities` or `clientInfo`. Supports `server/discover` (returning
   `resultType: 'complete'`, `supportedVersions`, `capabilities`, `_meta['io.modelcontextprotocol/serverInfo']`,
   `instructions`, `ttlMs`, and `cacheScope: 'public'`), `ping`, `tools/list`, `tools/call`, `resources/list`,
   `resources/templates/list`, `resources/read`, `prompts/list`, and `prompts/get`. Rejects `initialize` (`-32601`) and
   unsupported versions (`-32022`).
2. **Legacy `2025-11-25`**: selected on `initialize` (`notifications/initialized` required on stateful `stdio`, while
   `mcp/http.mjs` handles sessionless `POST /mcp` calls concurrently without cross-client session lock-in).

Wire and HTTP transport bounds (`mcp/stdio.mjs` & `mcp/http.mjs`):

- `MAX_LINE_BYTES = 262_144` (`256 KiB` inbound/outbound payload cap), `MAX_IN_FLIGHT = 8`, `DEFAULT_TIMEOUT_MS =
  30_000`, and `notifications/cancelled` -> `AbortController`.
- `POST /mcp` enforces `<= 262,144` bytes (`413` on overflow), loopback `Host` & same-origin `Origin` DNS-rebinding
  guards (`403` on cross-origin/untrusted hosts), `202` empty body for notifications, `405` (`Allow: POST, OPTIONS`) on
  `GET`/`DELETE /mcp`, and `Cache-Control: no-store` + strict CSP security headers.

### Protocol checks over HTTP

- `2026-07-28` requests are single messages. `MCP-Protocol-Version` and `Mcp-Method`, plus `Mcp-Name` for `tools/call`,
  `prompts/get` and `resources/read`, must match the body; otherwise the answer is `400` with `-32020`. `Mcp-Name`
  accepts the `=?base64?...?=` form. Missing `_meta` fields return `400`, and an unknown method returns `404`.
- An unsupported `MCP-Protocol-Version` returns `400` with `-32022` and the supported versions. `initialize` is exempt
  because it negotiates in the body. Legacy requests may omit the header, send `_meta` and use batches.

### Caller authentication over HTTP

Set `AGENTIC_GATEWAY_MCP_BEARER_TOKEN` (32 to 512 bearer-token characters) in the server environment, or pass
`callerAuth` from an embedding host, to require `Authorization: Bearer <token>` on `POST /mcp`. Callers without it get
`401`. This applies to `agentic-gateway-mcp --http`, `server.mjs` and the Cloudflare Worker.

Tier 2 tools act with host credentials, so every HTTP surface refuses to start (`MCP_AUTH_REQUIRED`) when Tier 2 is
on without caller authentication, loopback included: a local proxy or tunnel can forward remote callers with a local
`Host` header. The Worker answers `503` on every route in that state. A token that is too short or malformed is refused
(`MCP_BEARER_TOKEN_INVALID`) instead of ignored. An embedding host can pass `anonymousLoopback: true` for development,
only on a loopback socket that nothing forwards to. `stdio` is unaffected.

Tier 1 and `--enable-open-data` stay available without authentication. When `LTA_ACCOUNT_KEY`, `ONEMAP_API_TOKEN` or
`DATA_GOV_SG_API_KEY` is set, anonymous open-data calls use that key and its quota.

The token is one shared credential: it does not identify the calling user and is not OAuth.

### Public deployment

The Cloudflare Worker serves the `open-data` profile only, so its tools use no private account. It leaves out
`lta_query` until `LTA_ACCOUNT_KEY` is set. Every parameter in this profile has a description.

- **Limits.** Each client gets 60 requests, refilled at 2 a second; hosted Claude users share 600, refilled at 100.
  Over the limit is `429` with `Retry-After`. The Worker always limits. Other hosts opt in with
  `AGENTIC_GATEWAY_RATE_LIMIT_CLIENT`: `socket`, or the header in which a trusted proxy puts the client address.
  Limits apply to one process or isolate, so they slow bursts but are not a global quota. They run before
  authentication, so callers behind one address share a limit. If the header is missing, all callers share one.
- **Logs.** HTTP servers write one JSON line for each timeout, server error and failed tool call, with the tool name and
  an error code only. Refused and unidentified clients are counted in at most one line a minute each.
  Embedding hosts pass `logFailure`; the library writes nothing itself.

## Programmatic server & browser WebMCP

```js
import { createGatewayMcpServer } from 'agentic-gateway/mcp/server';
import { createGatewayMcpHttpServer } from 'agentic-gateway/mcp/http';
import { registerGatewayWebMcp } from 'agentic-gateway/mcp/webmcp';

const server = createGatewayMcpServer({ profile: 'open-data', enableOpenData: true });
const httpHandle = await createGatewayMcpHttpServer({ mcpServer: server, port: 0 });
const webRegistration = await registerGatewayWebMcp(document.modelContext ?? navigator.modelContext);
```

## Security tiers & ADLC `$0.00` hard-cap policy

Every surface enforces ADLC `$0.00` cost rules, FOSS boundaries, and strict secret isolation (`additionalProperties:
false` on all schemas; zero API keys, tokens, salts, brokerage `acc_id`s, or TCP `port`s in tool arguments). Commerce
tools accept only bounded protocol-native profile/endpoint input for offline descriptor construction; they never fetch
or dispatch to those targets, and consumers must bind them to a merchant before use:

- **Tier 0 (Default-On Read-Only Resources)**: `gateway://profiles`, `gateway://presets/{index,pin}`,
  `gateway://references/{index,pin,browse}`, template `gateway://references/entry/{id}`,
  `gateway://open-data/{sources,profiles}`, `gateway://moomoo/{catalog,fields}` (`authority: false`), and
  `gateway://examples/hyperframes/{cards,open-studio}`.
- **Tier 1 (Default-On Pure Offline Tools — `readOnlyHint: true, destructiveHint: false, idempotentHint: true,
  openWorldHint: false`)**: capability/profile discovery (`gateway.profiles.discover`, `gateway.profiles.list`,
  `gateway.tools.recommend`, which returns `matched: false` and no tools when no rule covers the question),
  references/presets/CSV-JSON-Markdown serialization, offline open-data catalog/request
  builders/wire projectors, bundled Singapore MRT/LRT rail lookup, local series stats/alignment/correlation, local
  amortisation/stress-test/headroom math, offline Moomoo request builders and response projectors, UCP/ACP
  checkout descriptors and handoff projections, sandbox/test HitPay & Stripe builders,
  server-env `gateway.hitpay.verify_webhook`, token-free GitHub / Google Maps MCP descriptors,
  the offline X contract (`gateway.x_mcp.inspect`, [Guide](x-mcp.md)),
  `gateway.whatsapp_business_tools.setup`,
  and offline hosted-MCP request builders (`gateway.self_hosted_mcp.build_request`,
  `gateway.tiktok_ads.build_request`, `gateway.tiktok_ads.describe_tool`).
- **Tier 2 (Explicit Opt-In via `--enable-open-data` / `--enable-tier2` — `readOnlyHint: true, destructiveHint: false,
  idempotentHint: true, openWorldHint: true`)**: `$0` public open-data readers (`portal_query`, `corporate_lookup` with
  non-solvency caveat, `realtime_environment`, `singstat_query`, plus `lta_query` and `onemap_query` returning clean
  `missing_credential` errors when `LTA_ACCOUNT_KEY` / `ONEMAP_API_TOKEN` are unset), `gateway.hosted_mcp.call_readonly`
  (`cloudflare` `whoami`/`docs`/`search`; `byteplus-supabase` `list_*`; `google-maps`
  text-search; `tiktok-ads` campaign/adgroup/ad/audience/report get; `tiktok-adlib` public ad detail/query media URLs;
  `tiktok-asset` owned Asset Library video info/search preview URLs; `self-hosted-mcp` host-pinned tool
  allowlist with `readOnly: true` and a 10s cap, refusing `api.x.com` and `mcp.facebook.com`),
  `gateway.whatsapp_cloud.read` (phone numbers, templates by `name`), and loopback audio tools
  (`AGENTIC_GATEWAY_AUDIO_BASE_URL` + `AGENTIC_GATEWAY_AUDIO_ZERO_COST=1`).
  Upstream 401, 403, 429 and 5xx answers from `gateway.hosted_mcp.call_readonly` return `HOSTED_MCP_UNAUTHORIZED`,
  `HOSTED_MCP_FORBIDDEN`, `HOSTED_MCP_RATE_LIMITED` and `HOSTED_MCP_UNAVAILABLE`.
- **Tier 2 WhatsApp sends (`readOnlyHint: false, destructiveHint: true`)**: `gateway.whatsapp_cloud.send` takes
  `{ turnId, draft, confirmSend: true }` and answers one handed-off turn through the host `messageChannel`
  (24-hour window, monthly cap). With no channel it returns `WHATSAPP_CHANNEL_REQUIRED`.
- **Tier 3 (Hard-Blocked on MCP Server)**: Cloudflare `'execute'`, live payment dispatch, `moomoo-opend.py`
  subprocesses, browser-DOM-only functions, and all `11` mutating trading/watchlist routes.

## Prompts, Skills & Registry Manifests

- **Analytical Prompts & Dev-Preset Gate**: `prompts/list` and `prompts/get` serve 4 parameterized `$0` analytical
  prompts (`open-data-{research,neighbourhood,entity,macro}-brief`) by default, while `catalog/PROMPT-PRESETS.md` stays
  gated behind `--allow-dev-presets` / `AGENTIC_GATEWAY_ALLOW_DEV_PRESETS=1`.
- **Portable Skills & Bundles**: Gateway-owned `skills/gateway-mcp/SKILL.md` and
  `skills/open-data-research/SKILL.md` remain local. The shared `code-review` procedure is indexed from
  `agentic-skills` at an exact revision and is read on demand through
  `gateway://references/entry/skill%2Fcode-review` when `--owners` points to a local workspace containing the
  pinned checkout. Gateway verifies the returned bytes against the index digest and performs no fetch. The
  `io.github.huijoohwee/agentic-gateway` manifest remains in `server.json` (add a remote once one is public),
  `plugins/agentic-gateway`, `.claude-plugin`, `.cursor-plugin`, and `.mcp.json`. `server.json` names no npm package:
  the release workflow adds it from `tools/npm-package-entry.json` after `npm publish` succeeds.
