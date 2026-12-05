export type GoogleMapsSkuTier = 'free_ids_only' | 'essentials' | 'pro';
export type GoogleMapsToolName =
  | 'search_places'
  | 'search_along_route'
  | 'compute_routes'
  | 'lookup_weather'
  | 'resolve_names'
  | 'resolve_maps_urls';

export const GOOGLE_MAPS_MCP_PROVIDER: 'google-maps';
export const GOOGLE_MAPS_MCP_ENDPOINT: 'https://mapstools.googleapis.com/mcp';
export const GOOGLE_MAPS_MCP_REST_ORIGIN: 'https://mapstools.googleapis.com';
export const GOOGLE_MAPS_MCP_SERVICE: 'mapstools.googleapis.com';
export const GOOGLE_MAPS_MCP_PROTOCOL_VERSION: '2026-07-28';
export const GOOGLE_MAPS_MCP_OAUTH_SCOPE: 'https://www.googleapis.com/auth/maps-platform.mapstools';
export const GOOGLE_MAPS_ATTRIBUTION_TEXT: 'Google Maps';
export const GOOGLE_MAPS_WALK_BETA_WARNING: string;

export const googleMapsMcpDocs: Readonly<{
  mcp: string;
  overview: string;
  demoKey: string;
  terms: string;
}>;

export interface GoogleMapsSkuSpec {
  id: GoogleMapsSkuTier;
  name: string;
  skuIds: Readonly<{ global: string; india: string }>;
  freeMonthlyCap: number | null;
  unlimitedFree: boolean;
  overageUsdPer1000: number;
  qpmPerTool: number;
}

export const googleMapsMcpSkus: Readonly<Record<GoogleMapsSkuTier, Readonly<GoogleMapsSkuSpec>>>;
export const googleMapsMcpTools: readonly GoogleMapsToolName[];

export interface GoogleMapsToolDescriptor {
  name: GoogleMapsToolName;
  restMethod: string;
  defaultSkuTier: GoogleMapsSkuTier;
  canTriggerPro: boolean;
  qpm: number;
  requiredArguments: readonly string[];
  optionalArguments: readonly string[];
  routeOneOf?: readonly string[];
  annotations: Readonly<{
    readOnlyHint: true;
    destructiveHint: false;
    idempotentHint: false;
    openWorldHint: false;
  }>;
}

export const googleMapsMcpCatalog: Readonly<Record<GoogleMapsToolName, Readonly<GoogleMapsToolDescriptor>>>;

export const googleMapsMcp: Readonly<{
  provider: 'google-maps';
  endpoint: string;
  restOrigin: string;
  service: string;
  protocolVersion: '2026-07-28';
  transport: 'streamable-http';
  authModes: readonly ['api-key', 'oauth-bearer'];
  oauthScope: string;
  tools: readonly GoogleMapsToolName[];
  attributionText: 'Google Maps';
}>;

export interface GoogleMapsLatLng {
  latitude: number;
  longitude: number;
}

export interface GoogleMapsSkuClassification {
  tool: GoogleMapsToolName;
  arguments: Record<string, unknown>;
  skuTier: GoogleMapsSkuTier;
  sku: Readonly<GoogleMapsSkuSpec>;
  proReasons: readonly string[];
}

export function validateGoogleMapsLatLng(value: GoogleMapsLatLng): GoogleMapsLatLng;
export function validateGoogleMapsProjectId(value: string, code?: string): string;
export function describeGoogleMapsMcpTool(tool: string): Readonly<GoogleMapsToolDescriptor>;

export function classifyGoogleMapsMcpSku(
  tool: string,
  rawArgs?: Record<string, unknown>,
  options?: { now?: number },
): GoogleMapsSkuClassification;

export function admitGoogleMapsMcpTool(
  tool: string,
  rawArgs?: Record<string, unknown>,
  options?: { allowProSku?: boolean; now?: number },
): GoogleMapsSkuClassification;

export function googleMapsMcpClientConfig(options?: {
  auth?: 'api-key' | 'oauth-bearer';
  serverName?: string;
  apiKeyEnv?: string;
  bearerTokenEnv?: string;
  userProject?: string;
}): {
  mcpServers: Record<string, { url: string; headers: Record<string, string>; oauthScope?: string }>;
};

export function buildGoogleMapsMcpRequest(input: {
  id?: string | number;
  tool: string;
  arguments?: Record<string, unknown>;
  credential?: 'api-key' | 'oauth-bearer';
  allowProSku?: boolean;
  userProject?: string;
  now?: number;
}): GoogleMapsSkuClassification & {
  provider: 'google-maps';
  method: 'POST';
  url: string;
  credential: 'api-key' | 'oauth-bearer';
  headers: Record<string, unknown>;
  body: string;
};

export function parseGoogleMapsPlaceResource(value: string): { id: string; place: string; resourceName: string };

export function projectGoogleMapsAttribution(
  source: { title: string; url?: string | null } | null | undefined,
  collector?: Array<{ title: string; url: string | null }> | null,
): { title: string; url: string | null } | null;

export function projectGoogleMapsMcpResponse(
  tool: string,
  responsePayload: string | Record<string, unknown>,
  requestArgs?: Record<string, unknown>,
): Record<string, unknown>;
