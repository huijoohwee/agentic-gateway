# Transports and Profiles Reference

## CLI & Transport Modes (`bin/agentic-gateway-mcp.mjs`)

- **Stdio (default)**: `node bin/agentic-gateway-mcp.mjs --stdio --profile=core`
  - NDJSON UTF-8 on `stdin`/`stdout`; diagnostics only on `stderr`; `256 KiB` frame cap; `8` max in-flight.
- **Stateless Streamable HTTP**: `node bin/agentic-gateway-mcp.mjs --http --host=127.0.0.1 --port=3000 --profile=open-data --enable-open-data`
  - `POST /mcp`: accepts `application/json` (`<= 262,144 B`), responds `200` JSON (or `text/event-stream` when requested) for calls and `202` empty body for notifications.
  - `GET /mcp` & `DELETE /mcp`: returns `405` with `Allow: POST, OPTIONS`.
  - `GET /healthz`: returns `200` `{ status: "ok", transport: "streamable-http", endpoint: "/mcp", profile, toolCount }`.
  - Enforces loopback `Host` and same-origin `Origin` checks (`403` on cross-origin or DNS-rebinding attempts).
- **Cloud Run / Reference Server (`server.mjs`)**: Serves `/` offline PWA, `/healthz`, `/readyz`, `/profiles`, `/presets`, and stateless `POST /mcp` on one zero-dependency HTTP server.
- **Browser WebMCP (`mcp/webmcp.mjs`)**: `registerGatewayWebMcp(document.modelContext ?? navigator.modelContext, { profile })` registers only `readOnlyHint: true, openWorldHint: false` Tier-1 tools.

## Profile Matrix (`--profile`)

| Profile | Included Surfaces |
|---|---|
| `core` | `gateway.profiles.*`, `gateway.tools.recommend`, `gateway.references.*`, `gateway.presets.list`, `gateway.transfer.serialize_records`, `gateway.github_mcp.describe`, Tier-2 hosted/audio when enabled |
| `open-data` | Core orientation tools + all `gateway.open_data.*` offline and enabled live tools |
| `environment` | Weather/PSI/PM2.5/UV real-time feeds, open-data catalog/portal, series analytics, Google Maps descriptor |
| `economy` | SingStat tables, public corporate UEN lookup, portal datasets, finance scenarios, series analytics, Moomoo/HitPay/Stripe offline specs |
| `commerce` | Offline UCP and ACP checkout descriptors and Stripe Directory route inspection |
| `mobility` | Offline MRT/LRT rail index, LTA DataMall, OneMap, COE/carpark datasets, Google Maps contracts |
| `spatial` | Offline rail coordinates, OneMap search/reverse-geocode/themes, Google Maps contracts |
| `presets` | `gateway.presets.list` and `gateway.references.*` |
| `tables` | `gateway.tables.*` read-only SQL when started with `--tables=<module>`, series analytics, record export |
| `all` | Complete registered tool inventory |
