<!-- readiness-proof kind=contract evidence=test/mcp-server.test.mjs -->

# MCP server

`agentic-gateway` provides a zero-dependency, dual-era Model Context Protocol (`MCP`) server over newline-delimited
UTF-8 `stdio` (`bin/agentic-gateway-mcp.mjs`), a reusable JSON-RPC 2.0 handler (`mcp/server.mjs`), and a browser WebMCP
registrar (`mcp/webmcp.mjs`). Runtime modules require Node `>=22.4.0` and zero external npm packages.

## Host configuration (`mcpServers`)

Use `npx -y agentic-gateway` once published to npm (or `node /path/to/agentic-gateway/bin/agentic-gateway-mcp.mjs` from
a local checkout). Configure Claude Desktop (`claude_desktop_config.json`), Cursor (`.cursor/mcp.json`), Antigravity
(`mcp_config.json`), or `agentic-os` with:

```json
{
  "mcpServers": {
    "agentic-gateway": {
      "command": "npx",
      "args": ["-y", "agentic-gateway", "--stdio"],
      "env": {
        "AGENTIC_GATEWAY_OWNERS_DIR": "/path/to/local/workspace"
      }
    }
  }
}
```

For VS Code (`.vscode/mcp.json`), use the `servers` key with `"type": "stdio"`:

```json
{
  "servers": {
    "agentic-gateway": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "agentic-gateway", "--stdio"]
    }
  }
}
```

CLI flags supported by `bin/agentic-gateway-mcp.mjs`:

- `--stdio` (default): run NDJSON JSON-RPC 2.0 on `process.stdin` / `process.stdout`
- `--owners=<dir>`: resolve verified reference document bodies from `<dir>/<owner>/<path>`
- `--allow-dev-presets`: opt in to exposing Dev-only prompt presets (`prompts/list`, `prompts/get`)
- `--enable-tier2`: opt in to `$0`-reserved read-only live Tier 2 tools
- `--help`, `--version`: print CLI usage or version and exit `0`

## Dual-era protocol & `stdio` transport bounds

`createGatewayMcpServer(options)` in `mcp/server.mjs` negotiates both MCP protocol eras without session drift:

1. **Modern stateless `2026-07-28`**: selected when `params._meta['io.modelcontextprotocol/protocolVersion']` or
   `params._meta['io.modelcontextprotocol/clientCapabilities']` is supplied. Supports `server/discover` (returning
   `resultType: 'complete'`, `supportedVersions`, `capabilities`, `_meta['io.modelcontextprotocol/serverInfo']`,
   `instructions`, `ttlMs`, and `cacheScope: 'public'`), `ping`, `tools/list`, `tools/call`, `resources/list`,
   `resources/templates/list`, `resources/read`, `prompts/list`, and `prompts/get`. Rejects `initialize` (`-32601`) and
   unsupported versions (`-32022`).
2. **Legacy stateful `2025-11-25`**: selected on `initialize`. Requires `notifications/initialized` before operational
   requests (`-32600` beforehand) and rejects interleaving modern `_meta` fields inside a legacy session (`-32600`).

`runGatewayMcpStdio(server, options)` in `mcp/stdio.mjs` enforces deterministic wire bounds:

- `MAX_LINE_BYTES = 262_144` (`256 KiB` inbound NDJSON line ceiling) and `MAX_WIRE_BYTES = 262_144` outbound payload cap
- `MAX_IN_FLIGHT = 8` concurrent requests and `DEFAULT_TIMEOUT_MS = 30_000` per request
- `notifications/cancelled` aborts the matching in-flight `AbortController` and suppresses stale replies
- `stdin` EOF drains/aborts remaining work cleanly; diagnostics write exclusively to `process.stderr` (never `stdout`)
- Protocol/schema violations return JSON-RPC errors (`-32700`, `-32600`, `-32601`, `-32602`, `-32022`); domain or
  admission refusals return `{ content, structuredContent, isError: true }`

## Programmatic server & browser WebMCP

Embed the JSON-RPC handler in Streamable HTTP (`POST`) or in-process hosts without importing `tools/dev.mjs`:

```js
import { createGatewayMcpServer } from 'agentic-gateway/mcp/server';
import { runGatewayMcpStdio } from 'agentic-gateway/mcp/stdio';

const server = await createGatewayMcpServer({
  ownersDir: process.env.AGENTIC_GATEWAY_OWNERS_DIR,
  allowDevPresets: false,
  enableTier2: false,
});
await runGatewayMcpStdio(server);
```

In browser contexts exposing `document.modelContext` or `navigator.modelContext`, register Tier 1 read-only tools with
automatic `AbortSignal` / teardown cleanup:

```js
import { registerGatewayWebMcp } from 'agentic-gateway/mcp/webmcp';

const registration = await registerGatewayWebMcp(document.modelContext ?? navigator.modelContext);
// Call registration.dispose() on navigation or unmount.
```

## Security tiers & ADLC `$0.00` hard-cap policy

Every surface enforces ADLC `$0.00` cost rules, FOSS boundaries, and strict secret isolation (`additionalProperties:
false` on all schemas; zero API keys, tokens, salts, brokerage `acc_id`s, caller `baseUrl`s, or TCP `port`s in tool
arguments):

- **Tier 0 (Default-On Read-Only Resources)**: `gateway://profiles`, `gateway://presets/index`, `gateway://presets/pin`,
  `gateway://references/index`, `gateway://references/pin`, `gateway://references/browse`, template
  `gateway://references/entry/{id}`, `gateway://moomoo/catalog`, `gateway://moomoo/fields` (`authority: false`), and
  `gateway://examples/hyperframes/{cards,open-studio}`.
- **Tier 1 (Default-On Pure Offline Tools — `readOnlyHint: true, destructiveHint: false, idempotentHint: true,
  openWorldHint: false`)**: capability/profile discovery (`gateway.profiles.discover`), reference and preset inspection
  (`gateway.references.list`, `gateway.references.get`, `gateway.presets.list`), record serialization
  (`gateway.transfer.serialize_records`), Moomoo offline coverage/descriptors/builders/wire projectors (`<= 256 KiB`
  paginated slices), `gateway.hitpay.build_sandbox_request` (`sandbox` only), `gateway.hitpay.verify_webhook` (reads
  `HITPAY_WEBHOOK_SALT` or `HITPAY_SALT` strictly from server `env`), `gateway.stripe.build_test_payment_link` (`test`
  mode only), and token-free GitHub / Google Maps MCP config and request builders.
- **Tier 2 (Explicit Opt-In via `--enable-tier2` — `readOnlyHint: true, destructiveHint: false, openWorldHint: true`)**:
  `gateway.hosted_mcp.call_readonly` (allowlisting only `cloudflare` `whoami`/`docs`/`search` and `supabase`
  `list_tables`/`list_extensions`/`list_migrations` under a verified `$0` host reservation) and local loopback audio
  tools (`gateway.audio.transcribe_local`, `gateway.audio.speech_local`) locked to `AGENTIC_GATEWAY_AUDIO_BASE_URL` +
  `AGENTIC_GATEWAY_AUDIO_ZERO_COST=1` (`<= 256 KiB`, no caller `baseUrl`, `port`, or `filePath`).
- **Tier 3 (Hard-Blocked on MCP Server)**: Cloudflare `'execute'`, live HitPay/Stripe payment dispatch,
  `moomoo-opend.py` subprocesses, browser-DOM-only functions (`importHyperframesHtml`, `browser-files`,
  `readCopiedPage`, `downloadRecordView`), and all `11` mutating trading/watchlist routes in
  `connectors/moomoo-catalog.json`.

## Verified reference bodies (`--owners`) & Dev-preset gate

1. **Reference body verification**: `references/index.json` ships `49` pinned metadata entries and SHA-256 digests
   without bundling external repository blobs. By default, `gateway://references/entry/{id}` and
   `gateway.references.get` return verified metadata and digest pins. When `--owners=<dir>` or
   `AGENTIC_GATEWAY_OWNERS_DIR` points to local owner checkouts, `openReferenceIndex` hashes `<dir>/<owner>/<path>`
   against the pinned SHA-256 before returning UTF-8 `text` or base64 `blob` (`<= 256 KiB`).
2. **Prompt preset policy gate**: `catalog/PROMPT-PRESETS.md` declares `publish_policy: "Dev-only until explicit
   operator approval"`. `prompts/list` returns `[]` and `prompts/get` refuses with `preset_publish_policy_gated` unless
   the operator passes `--allow-dev-presets` or sets `AGENTIC_GATEWAY_ALLOW_DEV_PRESETS=1`.

## Wave 2 `package.json` publication checklist

Once sibling lane locks on `package.json` and `README.md` clear via `agentic-os start --readmit`:

1. Set `"private": false`, `"mcpName": "io.github.huijoohwee/agentic-gateway"`, and `"engines": { "node": ">=22.4.0" }`.
2. Add `"bin": { "agentic-gateway": "./bin/agentic-gateway-mcp.mjs", "agentic-gateway-mcp":
   "./bin/agentic-gateway-mcp.mjs" }`.
3. Add `"./mcp/server"`, `"./mcp/stdio"`, `"./mcp/webmcp"`, `"./mcp/schemas"`, `"./mcp/tools"`, `"./mcp/resources"`,
   `"./mcp/prompts"`, and `.d.mts` `"types"` conditions to `"exports"`.
4. Include `"bin"`, `"mcp"`, `"server.json"`, `"docs/MCP.md"`, `"references/browse.json"`, and `"*.d.mts"` in `"files"`
   (excluding build-input `catalog/PROMPT-PRESETS.md`), then tag `v0.1.0` to trigger `.github/workflows/release-mcp.yml`
   (`npm publish --provenance --access public` + `mcp-publisher publish`).
