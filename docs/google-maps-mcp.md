# Google Maps Experience Agent Tools MCP

`agentic-gateway` connects to Google Maps Experience Agent Tools MCP (`https://mapstools.googleapis.com/mcp`) through
two zero-dependency surfaces:

1. `agentic-gateway/provider-profiles` (`discoverProviderProfiles`, `createHostedMcpGateway` with
   `provider: 'google-maps'`, offline manifest `geo/google-maps-mcp`).
2. `agentic-gateway/connectors/google-maps-mcp` (pure offline catalog, SKU classifier, client config builder, wire
   request builder, and response/attribution projector).

## Hosted MCP routing (`provider: 'google-maps'`)

```js
import { createHostedMcpGateway } from 'agentic-gateway/provider-profiles';

const gateway = await createHostedMcpGateway([
  { provider: 'google-maps', projectId: 'maps-dev-project', reserve: reserveGoogleMapsCall },
]);
const resolved = await gateway.callTool({
  provider: 'google-maps',
  tool: 'resolve_names',
  arguments: { queries: [{ text: 'Singapore Botanic Gardens' }], region_code: 'SG' },
});
```

- **Endpoint & protocol**: Streamable HTTP `POST https://mapstools.googleapis.com/mcp` using MCP `2026-07-28`, refusing
  redirects, capping responses at `480,000` UTF-8 bytes, and bounding transport deadlines at `min(grant expiry, 30s)`.
- **Host credentials (never stored in Gateway)**: `reserve(effect)` returns either `apiKey` (sent as `X-Goog-Api-Key`)
  or `bearerToken` (sent as `Authorization: Bearer <token>` for scope
  `https://www.googleapis.com/auth/maps-platform.mapstools`), plus optional `userProject` (`X-Goog-User-Project`).
  Missing or ambiguous dual credentials fail closed before any network call.
- **`$0` hard-cap & SKU governance**: Every call validates tool arguments and classifies `effect.skuTier` into
  `free_ids_only` (`resolve_names`, `resolve_maps_urls` — `$0` unlimited), `essentials` (`search_places`,
  `compute_routes`, `lookup_weather` within Essentials bounds), or `pro`. `pro` calls are refused with
  `MCP_PRO_SKU_UNAPPROVED` before `reserve(effect)` unless the binding explicitly sets `allowProSku: true` under a
  host-verified `$0` hard cap (such as a no-billing Maps Demo Key or hard Cloud Quota ceiling). `reserve(effect)` must
  return `{ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt }`.

## Offline connector (`agentic-gateway/connectors/google-maps-mcp`)

- `googleMapsMcp`, `googleMapsMcpTools`, `googleMapsMcpCatalog`, `googleMapsMcpSkus`, `googleMapsMcpDocs`
- `googleMapsMcpClientConfig({ auth, serverName, apiKeyEnv, bearerTokenEnv, userProject })`
- `classifyGoogleMapsMcpSku(tool, args, { now })` and `admitGoogleMapsMcpTool(tool, args, { allowProSku, now })`
- `buildGoogleMapsMcpRequest({ id, tool, arguments, credential, allowProSku, userProject, now })`
- `projectGoogleMapsMcpResponse(tool, responsePayload, requestArgs)`, `parseGoogleMapsPlaceResource(value)`, and
  `projectGoogleMapsAttribution(source)`

Projections preserve literal `Google Maps` attribution (`translate: 'no'`, `noWrap: true`), source `{ title, url }`
links, `places/{id}` identifiers, `[longitude, latitude]` `pointLngLat` tuples alongside `{ latitude, longitude }`,
verbatim `saveToMapsUrl`, and the required `WALK` route beta warning.
