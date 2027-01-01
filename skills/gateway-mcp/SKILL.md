---
name: gateway-mcp
description: Configure, subset, and invoke agentic-gateway over MCP stdio, stateless Streamable HTTP (/mcp), or browser WebMCP with $0 cost and strict tool profile bounds; not for app UI authoring or paid cloud deployment.
---

# Gateway MCP Operations & Profile Subsetting

Use this skill when wiring, querying, or troubleshooting `agentic-gateway` across local `stdio`,
stateless Streamable HTTP (`POST /mcp`), in-process CLI calls, or browser WebMCP (`authority: false`).

Load [Transports and profiles](references/transports-and-profiles.md) when selecting CLI flags,
environment variables, or Streamable HTTP headers.

## Operational Workflow

1. **Select the narrowest profile first**: Pass `--profile=<id>` (or `AGENTIC_GATEWAY_PROFILE`) to
   keep tool schemas compact: `core`, `open-data`, `environment`, `economy`, `mobility`, `spatial`,
   `presets`, `tables`, or `all`.
2. **Orient deterministically before broad calls**: Run `gateway.profiles.list` and
   `gateway.tools.recommend` (`query`) to rank matching read-only tools without LLM or network calls.
   When it returns `matched: false`, say that Gateway does not cover the question. Do not pick a tool from
   `discoveryTools` as the answer; those only browse what Gateway holds.
3. **Keep offline vs. live tiers explicit**:
   - **Tier 0 (`resources/*`) & Tier 1 (`openWorldHint: false`)**: Default-on, `$0`, pure offline
     discovery, pinned SHA-256 references, wire builders/projectors, rail lookup, and local math.
   - **Tier 2 (`openWorldHint: true`)**: Opt in with `--enable-open-data` (public `$0` portals) or
     `--enable-tier2` (offers read-only hosted MCP and loopback `/v1` audio).
     Tier 2 supplies no provider binding. Discover `cloud/cloudflare-mcp` offline, then select
     `cloudflare` explicitly. `whoami` reads identity, `docs` finds documentation and `search`
     inspects the API schema. None proves a deployment. Require a host-bound account, fresh
     single-call reservation, hard $0 cap, quota denial and known headroom. If any is missing,
     explain the gap and use offline discovery. Never forward `execute` or credentials.
4. **Never pass secrets or URLs in tool arguments**: All tool schemas enforce
   `additionalProperties: false` and forbid API keys, tokens, salts, `baseUrl`, or `port` fields.
   Bind optional server keys (`DATA_GOV_SG_API_KEY`, `LTA_ACCOUNT_KEY`, `ONEMAP_API_TOKEN`,
   `HITPAY_WEBHOOK_SALT`) strictly via host environment variables.
5. **Respect dual-era protocol bounds**:
   - Modern stateless `2026-07-28`: supply `params._meta['io.modelcontextprotocol/protocolVersion']`
     and `params._meta['io.modelcontextprotocol/clientCapabilities']`; use `server/discover`. Over HTTP, also send
     matching `MCP-Protocol-Version`, `Mcp-Method` and, for named calls, `Mcp-Name` headers.
   - Legacy `2025-11-25`: run `initialize` -> `notifications/initialized` on `stdio`, or stateless
     JSON-RPC `POST /mcp` over HTTP (`<= 262,144` bytes per payload).
6. **Verify via CLI before host registration**: Use `agentic-gateway-mcp --list-tools` and
   `agentic-gateway-mcp --call=<tool> '<json>'` to validate schemas and responses locally.

## Reviewed API reads

The optional `gateway.api.<id>` surface is for host-embedded MCP servers. Register operations with
`createGatewayMcpServer({ enableTier2: true, enableReviewedApiOperations: true,
reviewedApiOperations, admitApiCall, env })`. The CLI does not load imported operation profiles.

- Each host descriptor must mark a fixed HTTPS `serverUrl`, a `GET` `pathTemplate`, a closed
  scalar path/query `inputSchema`, source and operation digests, and `reviewed: true`. Optional
  bearer credentials are referenced by environment-variable name; the secret never enters tool input.
- The Graph OpenAPI importer returns review drafts only. Copying one into host configuration and
  explicitly reviewing it is required before Gateway advertises it; a draft is never executable.
- Before every request, `admitApiCall` must reserve exactly one call and return
  `freeTier: true`, `providerHardCapUsd: 0`, and `reservedCalls: 1`. Missing or incomplete proof
  blocks dispatch. Unknown provider spend or headroom must stay denied.
- Requests are `GET` only, use the configured origin and path, do not follow redirects or retry,
  time out after 10 seconds, and read at most 32 KiB of response data. Website documentation stays
  in read-only knowledge retrieval and cannot create API permissions.

These tools are not enabled by the default CLI or browser WebMCP registry. Keep the reviewed API
opt-in separate from generic MCP access and from website Import URL.
