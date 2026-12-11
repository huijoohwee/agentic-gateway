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
   `presets`, or `all`.
2. **Orient deterministically before broad calls**: Run `gateway.profiles.list` and
   `gateway.tools.recommend` (`query`) to rank matching read-only tools without LLM or network calls.
3. **Keep offline vs. live tiers explicit**:
   - **Tier 0 (`resources/*`) & Tier 1 (`openWorldHint: false`)**: Default-on, `$0`, pure offline
     discovery, pinned SHA-256 references, wire builders/projectors, rail lookup, and local math.
   - **Tier 2 (`openWorldHint: true`)**: Opt in with `--enable-open-data` (public `$0` portals) or
     `--enable-tier2` (adds host-reserved Cloudflare/BytePlus Supabase read-only MCP and loopback `/v1` audio).
4. **Never pass secrets or URLs in tool arguments**: All tool schemas enforce
   `additionalProperties: false` and forbid API keys, tokens, salts, `baseUrl`, or `port` fields.
   Bind optional server keys (`DATA_GOV_SG_API_KEY`, `LTA_ACCOUNT_KEY`, `ONEMAP_API_TOKEN`,
   `HITPAY_WEBHOOK_SALT`) strictly via host environment variables.
5. **Respect dual-era protocol bounds**:
   - Modern stateless `2026-07-28`: supply `params._meta['io.modelcontextprotocol/protocolVersion']`
     and `params._meta['io.modelcontextprotocol/clientCapabilities']`; use `server/discover`.
   - Legacy `2025-11-25`: run `initialize` -> `notifications/initialized` on `stdio`, or stateless
     JSON-RPC `POST /mcp` over HTTP (`<= 262,144` bytes per payload).
6. **Verify via CLI before host registration**: Use `agentic-gateway-mcp --list-tools` and
   `agentic-gateway-mcp --call=<tool> '<json>'` to validate schemas and responses locally.
