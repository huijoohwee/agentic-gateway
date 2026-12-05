// Offline Google Maps Experience Agent Tools MCP profile. The host owns credentials, caps and network calls.
export const GOOGLE_MAPS_MCP_PROVIDER = 'google-maps';
export const GOOGLE_MAPS_MCP_ENDPOINT = 'https://mapstools.googleapis.com/mcp';
export const GOOGLE_MAPS_MCP_REST_ORIGIN = 'https://mapstools.googleapis.com';
export const GOOGLE_MAPS_MCP_SERVICE = 'mapstools.googleapis.com';
export const GOOGLE_MAPS_MCP_PROTOCOL_VERSION = '2026-07-28';
export const GOOGLE_MAPS_MCP_OAUTH_SCOPE = 'https://www.googleapis.com/auth/maps-platform.mapstools';
export const GOOGLE_MAPS_ATTRIBUTION_TEXT = 'Google Maps';
export const GOOGLE_MAPS_WALK_BETA_WARNING = 'Walking routes are in beta and might sometimes be missing clear sidewalks or pedestrian paths.';
const MCP_ANNOTATIONS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false });
export const googleMapsMcpDocs = Object.freeze({
  mcp: 'https://developers.google.com/maps/ai/maps-experience-agent-tools/reference/mcp',
  overview: 'https://developers.google.com/maps/ai/maps-experience-agent-tools',
  demoKey: 'https://developers.google.com/maps/demo-key', terms: 'https://cloud.google.com/maps-platform/terms',
});
const skuEntry = (id, name, global, india, freeMonthlyCap, unlimitedFree, overageUsdPer1000, qpmPerTool) => Object.freeze({
  id, name, skuIds: Object.freeze({ global, india }), freeMonthlyCap, unlimitedFree, overageUsdPer1000, qpmPerTool,
});
export const googleMapsMcpSkus = Object.freeze({
  free_ids_only: skuEntry('free_ids_only', 'Places API Text Search Essentials (IDs Only)', '635D-A9DD-C520', '9C44-5A2D-4E06', null, true, 0, 600),
  essentials: skuEntry('essentials', 'Maps Grounding Essentials', '8CD0-1602-5324', 'E1E0-C20B-1C60', 10_000, false, 7, 300),
  pro: skuEntry('pro', 'Maps Grounding Pro', '9A04-4753-07E4', 'AE33-0324-9314', 5_000, false, 14, 300),
});
export const googleMapsMcpTools = Object.freeze([
  'search_places', 'search_along_route', 'compute_routes', 'lookup_weather', 'resolve_names', 'resolve_maps_urls',
]);
const toolEntry = (name, restMethod, defaultSkuTier, canTriggerPro, qpm, requiredArguments, optionalArguments, extra = {}) =>
  Object.freeze({
    name, restMethod, defaultSkuTier, canTriggerPro, qpm,
    requiredArguments: Object.freeze(requiredArguments), optionalArguments: Object.freeze(optionalArguments),
    ...extra, annotations: MCP_ANNOTATIONS,
  });
export const googleMapsMcpCatalog = Object.freeze({
  search_places: toolEntry('search_places', 'POST /v1:searchText', 'essentials', true, 300,
    ['text_query'], ['location_bias', 'language_code', 'region_code', 'page_size', 'include_extended_details']),
  search_along_route: toolEntry('search_along_route', 'POST /v1:searchAlongRoute', 'pro', true, 300,
    ['text_query'], ['travel_mode', 'routing_preference', 'include_extended_details', 'language_code', 'region_code'],
    { routeOneOf: Object.freeze(['retrieval_token', 'route_endpoints', 'encoded_polyline']) }),
  compute_routes: toolEntry('compute_routes', 'POST /v1:computeRoutes', 'essentials', true, 300,
    ['origin', 'destination'], ['intermediate_waypoints', 'travel_mode', 'routing_preference', 'departure_time',
      'arrival_time', 'location_bias', 'compute_alternative_routes', 'include_polyline']),
  lookup_weather: toolEntry('lookup_weather', 'POST /v1:lookupWeather', 'essentials', true, 300,
    ['location', 'capabilities'], ['date', 'hour', 'language_code', 'units_system', 'weather_options', 'air_quality_options']),
  resolve_names: toolEntry('resolve_names', 'POST /v1:resolveNames', 'free_ids_only', false, 600, ['queries'], ['location_bias', 'region_code']),
  resolve_maps_urls: toolEntry('resolve_maps_urls', 'POST /v1:resolveMapsUrls', 'free_ids_only', false, 600, ['urls'], []),
});
export const googleMapsMcp = Object.freeze({
  provider: GOOGLE_MAPS_MCP_PROVIDER, endpoint: GOOGLE_MAPS_MCP_ENDPOINT, restOrigin: GOOGLE_MAPS_MCP_REST_ORIGIN,
  service: GOOGLE_MAPS_MCP_SERVICE, protocolVersion: GOOGLE_MAPS_MCP_PROTOCOL_VERSION, transport: 'streamable-http',
  authModes: Object.freeze(['api-key', 'oauth-bearer']), oauthScope: GOOGLE_MAPS_MCP_OAUTH_SCOPE,
  tools: googleMapsMcpTools, attributionText: GOOGLE_MAPS_ATTRIBUTION_TEXT,
});

const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const LANGUAGE_CODE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$/;
const REGION_CODE = /^[A-Z]{2}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const SERVER_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const PLACE_ID = /^[A-Za-z0-9_+=-]{1,512}$/;
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const ROUTE_PREFERENCES = new Set(['ROUTING_PREFERENCE_UNSPECIFIED', 'ROUTING_PREFERENCE_TRAFFIC_UNAWARE', 'ROUTING_PREFERENCE_TRAFFIC_AWARE_OPTIMAL']);
const COMPUTE_MODES = new Set(['DRIVE', 'WALK', 'BICYCLE', 'TRANSIT', 'ROUTE_TRAVEL_MODE_UNSPECIFIED']);
const ALONG_ROUTE_MODES = new Set(['DRIVE', 'WALK', 'BICYCLE', 'ROUTE_TRAVEL_MODE_UNSPECIFIED']);
const WEATHER_CAPABILITIES = new Set(['WEATHER', 'AIR_QUALITY', 'POLLEN']);
const UNITS_SYSTEMS = new Set(['UNITS_SYSTEM_UNSPECIFIED', 'METRIC', 'IMPERIAL']);
const ENCODER = new TextEncoder();

function reject(code, message = code) { throw Object.assign(new Error(message), { code }); }
function plain(value, code = 'MCP_UNEXPECTED_FIELDS') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) reject(code);
  return value;
}
function exactKeys(value, allowed, code = 'MCP_UNEXPECTED_FIELDS') {
  plain(value, code);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) reject(code);
  return value;
}
function cleanText(value, max, code = 'MCP_INVALID_ARGUMENTS') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value;
}
function bool(value, code = 'MCP_INVALID_ARGUMENTS') {
  if (typeof value !== 'boolean') reject(code);
  return value;
}
const zero = n => (Object.is(n, -0) ? 0 : n);

export function validateGoogleMapsLatLng(value) {
  exactKeys(value, ['latitude', 'longitude'], 'MCP_INVALID_LAT_LNG');
  const { latitude, longitude } = value;
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) reject('MCP_INVALID_LAT_LNG');
  return { latitude: zero(latitude), longitude: zero(longitude) };
}

function validateViewport(value) {
  exactKeys(value, ['low', 'high'], 'MCP_INVALID_VIEWPORT');
  const low = validateGoogleMapsLatLng(value.low), high = validateGoogleMapsLatLng(value.high);
  if (low.latitude > high.latitude) reject('MCP_INVALID_VIEWPORT');
  return { low, high };
}
function validateCircle(value) {
  exactKeys(value, ['center', 'radius_meters'], 'MCP_INVALID_LOCATION_BIAS');
  const out = { center: validateGoogleMapsLatLng(value.center) };
  if (Object.hasOwn(value, 'radius_meters')) {
    const r = value.radius_meters;
    if (typeof r !== 'number' || !Number.isFinite(r) || r <= 0 || r > 50_000) reject('MCP_INVALID_LOCATION_BIAS');
    out.radius_meters = zero(r);
  }
  return out;
}
function validateWaypoint(value, code = 'MCP_INVALID_WAYPOINT') {
  exactKeys(value, ['address', 'place_id', 'lat_lng'], code);
  const keys = Object.keys(value);
  if (keys.length !== 1) reject(code);
  if (keys[0] === 'address') return { address: cleanText(value.address, 512, code) };
  if (keys[0] === 'place_id') {
    if (typeof value.place_id !== 'string' || !PLACE_ID.test(value.place_id)) reject(code);
    return { place_id: value.place_id };
  }
  return { lat_lng: validateGoogleMapsLatLng(value.lat_lng) };
}

function validatePolyline5(value) {
  if (typeof value !== 'string' || value.length < 2 || value.length > 65_536) reject('MCP_INVALID_POLYLINE');
  let index = 0, points = 0, lat = 0, lng = 0;
  while (index < value.length) {
    for (let axis = 0; axis < 2; axis++) {
      let shift = 0, result = 0, byte;
      do {
        if (index >= value.length) reject('MCP_INVALID_POLYLINE');
        byte = value.charCodeAt(index++) - 63;
        if (byte < 0 || byte > 63 || shift > 30 || (shift === 30 && byte > 3)) reject('MCP_INVALID_POLYLINE');
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = (result & 1) ? ~(result >>> 1) : (result >>> 1);
      if (axis === 0) lat += delta; else lng += delta;
    }
    if (lat < -9_000_000 || lat > 9_000_000 || lng < -18_000_000 || lng > 18_000_000) reject('MCP_INVALID_POLYLINE');
    points++;
  }
  if (points < 2) reject('MCP_INVALID_POLYLINE');
  return value;
}

function daysInMonth(year, month) {
  return month === 2 ? ((year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28) : ([4, 6, 9, 11].includes(month) ? 30 : 31);
}
function validateCivilDate(value) {
  exactKeys(value, ['year', 'month', 'day'], 'MCP_INVALID_DATE');
  const { year, month, day } = value;
  if (!Number.isSafeInteger(year) || year < 1 || year > 9999 || !Number.isSafeInteger(month) || month < 1 || month > 12 ||
      !Number.isSafeInteger(day) || day < 1 || day > daysInMonth(year, month)) reject('MCP_INVALID_DATE');
  return { year, month, day };
}
function validateLanguage(value) {
  if (typeof value !== 'string' || !LANGUAGE_CODE.test(value)) reject('MCP_INVALID_LANGUAGE_CODE');
  return value;
}
function validateRegion(value) {
  if (typeof value !== 'string' || !REGION_CODE.test(value)) reject('MCP_INVALID_REGION_CODE');
  return value;
}
function validateHttpsUrl(value, code = 'INVALID_ATTRIBUTION_URL') {
  cleanText(value, 2048, code);
  let url;
  try { url = new URL(value); } catch { reject(code); }
  if (url.protocol !== 'https:' || url.username || url.password) reject(code);
  return value;
}
function validateMapsUrl(value, code = 'MCP_INVALID_MAPS_URL') {
  validateHttpsUrl(value, code);
  const url = new URL(value), host = url.hostname.toLowerCase(), hasTarget = url.pathname.length > 1 || url.search.length > 1;
  const mapsHost = (host === 'maps.app.goo.gl' && url.pathname.length > 1) ||
    (host === 'goo.gl' && url.pathname.startsWith('/maps/') && url.pathname.length > 6) ||
    (/^maps\.google\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(host) && hasTarget) ||
    (/^(?:www\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(host) && url.pathname.startsWith('/maps') && (url.pathname.length > 5 || url.search.length > 1));
  if (!mapsHost) reject(code);
  return value;
}

export function describeGoogleMapsMcpTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(googleMapsMcpCatalog, tool)) reject('MCP_UNSUPPORTED_TOOL');
  return googleMapsMcpCatalog[tool];
}
export function validateGoogleMapsProjectId(value, code = 'MCP_INVALID_PROJECT_ID') {
  if (typeof value !== 'string' || !PROJECT_ID.test(value)) reject(code);
  return value;
}
export function admitGoogleMapsMcpTool(tool, rawArgs = {}, { allowProSku = false, now = Date.now() } = {}) {
  if (typeof allowProSku !== 'boolean') reject('MCP_INVALID_PRO_POLICY');
  const classified = classifyGoogleMapsMcpSku(tool, rawArgs, { now });
  if (classified.skuTier === 'pro' && !allowProSku) reject('MCP_PRO_SKU_UNAPPROVED');
  return classified;
}

export function classifyGoogleMapsMcpSku(tool, rawArgs = {}, { now = Date.now() } = {}) {
  if (typeof now !== 'number' || !Number.isFinite(now)) reject('MCP_INVALID_TIMESTAMP');
  describeGoogleMapsMcpTool(tool);
  const args = plain(rawArgs, 'MCP_UNEXPECTED_FIELDS'), proReasons = [];
  let normalized;
  switch (tool) {
    case 'search_places': {
      exactKeys(args, ['text_query', 'location_bias', 'language_code', 'region_code', 'page_size', 'include_extended_details']);
      normalized = { text_query: cleanText(args.text_query, 2048, 'MCP_INVALID_QUERY') };
      if (Object.hasOwn(args, 'location_bias')) {
        exactKeys(args.location_bias, ['circle'], 'MCP_INVALID_LOCATION_BIAS');
        if (!Object.hasOwn(args.location_bias, 'circle')) reject('MCP_INVALID_LOCATION_BIAS');
        normalized.location_bias = { circle: validateCircle(args.location_bias.circle) };
      }
      if (Object.hasOwn(args, 'language_code')) normalized.language_code = validateLanguage(args.language_code);
      if (Object.hasOwn(args, 'region_code')) normalized.region_code = validateRegion(args.region_code);
      if (Object.hasOwn(args, 'page_size')) {
        if (!Number.isSafeInteger(args.page_size) || args.page_size < 1 || args.page_size > 10) reject('MCP_INVALID_PAGE_SIZE');
        normalized.page_size = args.page_size;
        if (args.page_size >= 6) proReasons.push('page_size>=6');
      }
      if (Object.hasOwn(args, 'include_extended_details')) {
        normalized.include_extended_details = bool(args.include_extended_details);
        if (normalized.include_extended_details) proReasons.push('include_extended_details');
      }
      break;
    }
    case 'search_along_route': {
      exactKeys(args, ['text_query', 'retrieval_token', 'route_endpoints', 'encoded_polyline',
        'travel_mode', 'routing_preference', 'include_extended_details', 'language_code', 'region_code']);
      normalized = { text_query: cleanText(args.text_query, 2048, 'MCP_INVALID_QUERY') };
      const specs = ['retrieval_token', 'route_endpoints', 'encoded_polyline'].filter(key => Object.hasOwn(args, key));
      if (specs.length !== 1) reject('MCP_INVALID_ROUTE_SPEC');
      if (specs[0] === 'retrieval_token') normalized.retrieval_token = cleanText(args.retrieval_token, 4096, 'MCP_INVALID_ROUTE_SPEC');
      else if (specs[0] === 'encoded_polyline') normalized.encoded_polyline = validatePolyline5(args.encoded_polyline);
      else {
        exactKeys(args.route_endpoints, ['origin', 'destination'], 'MCP_INVALID_ROUTE_SPEC');
        if (!Object.hasOwn(args.route_endpoints, 'origin') || !Object.hasOwn(args.route_endpoints, 'destination')) reject('MCP_INVALID_ROUTE_SPEC');
        normalized.route_endpoints = {
          origin: validateWaypoint(args.route_endpoints.origin), destination: validateWaypoint(args.route_endpoints.destination),
        };
      }
      const mode = Object.hasOwn(args, 'travel_mode') ? args.travel_mode : 'DRIVE', effectiveMode = mode === 'ROUTE_TRAVEL_MODE_UNSPECIFIED' ? 'DRIVE' : mode;
      if (!ALONG_ROUTE_MODES.has(mode)) reject('MCP_INVALID_TRAVEL_MODE');
      if (effectiveMode !== 'DRIVE' && specs[0] !== 'route_endpoints') reject('MCP_INVALID_ROUTE_SPEC');
      if (Object.hasOwn(args, 'travel_mode')) normalized.travel_mode = mode;
      if (Object.hasOwn(args, 'routing_preference')) {
        if (!ROUTE_PREFERENCES.has(args.routing_preference) ||
            (args.routing_preference === 'ROUTING_PREFERENCE_TRAFFIC_AWARE_OPTIMAL' && effectiveMode !== 'DRIVE')) reject('MCP_INVALID_ROUTING_PREFERENCE');
        normalized.routing_preference = args.routing_preference;
      }
      if (Object.hasOwn(args, 'include_extended_details')) normalized.include_extended_details = bool(args.include_extended_details);
      if (Object.hasOwn(args, 'language_code')) normalized.language_code = validateLanguage(args.language_code);
      if (Object.hasOwn(args, 'region_code')) normalized.region_code = validateRegion(args.region_code);
      proReasons.push('search_along_route');
      break;
    }
    case 'compute_routes': {
      exactKeys(args, ['origin', 'destination', 'intermediate_waypoints', 'travel_mode', 'routing_preference',
        'departure_time', 'arrival_time', 'location_bias', 'compute_alternative_routes', 'include_polyline']);
      if (!Object.hasOwn(args, 'origin') || !Object.hasOwn(args, 'destination')) reject('MCP_INVALID_WAYPOINT');
      normalized = { origin: validateWaypoint(args.origin), destination: validateWaypoint(args.destination) };
      const mode = Object.hasOwn(args, 'travel_mode') ? args.travel_mode : 'DRIVE';
      if (!COMPUTE_MODES.has(mode)) reject('MCP_INVALID_TRAVEL_MODE');
      if (Object.hasOwn(args, 'travel_mode')) normalized.travel_mode = mode;
      if (Object.hasOwn(args, 'intermediate_waypoints')) {
        if (!Array.isArray(args.intermediate_waypoints) || args.intermediate_waypoints.length > 25 ||
            (mode === 'TRANSIT' && args.intermediate_waypoints.length > 0)) reject('MCP_INVALID_WAYPOINT');
        normalized.intermediate_waypoints = args.intermediate_waypoints.map(item => validateWaypoint(item));
        if (normalized.intermediate_waypoints.length >= 11) proReasons.push('intermediate_waypoints>=11');
      }
      if (Object.hasOwn(args, 'routing_preference')) {
        if (!ROUTE_PREFERENCES.has(args.routing_preference)) reject('MCP_INVALID_ROUTING_PREFERENCE');
        if (args.routing_preference === 'ROUTING_PREFERENCE_TRAFFIC_AWARE_OPTIMAL') {
          if (mode === 'WALK' || mode === 'BICYCLE') reject('MCP_INVALID_ROUTING_PREFERENCE');
          proReasons.push('traffic_aware_optimal');
        }
        normalized.routing_preference = args.routing_preference;
      }
      if (Object.hasOwn(args, 'departure_time') && Object.hasOwn(args, 'arrival_time')) reject('MCP_INVALID_TIMESTAMP');
      for (const key of ['departure_time', 'arrival_time']) {
        if (!Object.hasOwn(args, key)) continue;
        if (typeof args[key] !== 'string' || !RFC3339.test(args[key]) || !Number.isFinite(Date.parse(args[key]))) reject('MCP_INVALID_TIMESTAMP');
        normalized[key] = args[key];
      }
      if (Object.hasOwn(args, 'location_bias')) normalized.location_bias = validateGoogleMapsLatLng(args.location_bias);
      if (Object.hasOwn(args, 'compute_alternative_routes')) normalized.compute_alternative_routes = bool(args.compute_alternative_routes);
      if (Object.hasOwn(args, 'include_polyline')) normalized.include_polyline = bool(args.include_polyline);
      break;
    }
    case 'lookup_weather': {
      exactKeys(args, ['location', 'capabilities', 'date', 'hour', 'language_code', 'units_system', 'weather_options', 'air_quality_options']);
      if (!Object.hasOwn(args, 'location')) reject('MCP_INVALID_LOCATION');
      if (!Array.isArray(args.capabilities) || args.capabilities.length < 1 || args.capabilities.length > 3) reject('MCP_INVALID_CAPABILITIES');
      const capabilities = [];
      for (const item of args.capabilities) {
        if (!WEATHER_CAPABILITIES.has(item) || capabilities.includes(item)) reject('MCP_INVALID_CAPABILITIES');
        capabilities.push(item);
      }
      normalized = { location: validateWaypoint(args.location, 'MCP_INVALID_LOCATION'), capabilities };
      if (capabilities.includes('POLLEN')) proReasons.push('pollen');
      if (Object.hasOwn(args, 'hour') && !Object.hasOwn(args, 'date')) reject('MCP_INVALID_DATE');
      if (Object.hasOwn(args, 'date')) normalized.date = validateCivilDate(args.date);
      if (Object.hasOwn(args, 'hour')) {
        if (!Number.isSafeInteger(args.hour) || args.hour < 0 || args.hour > 23) reject('MCP_INVALID_HOUR');
        normalized.hour = args.hour;
      }
      if (capabilities.includes('AIR_QUALITY') && normalized.date) {
        const ref = new Date(now + 14 * 3_600_000), todayUtc = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());
        const targetUtc = Date.UTC(normalized.date.year, normalized.date.month - 1, normalized.date.day);
        if (targetUtc < todayUtc || (targetUtc === todayUtc && normalized.hour !== undefined && normalized.hour < ref.getUTCHours())) {
          proReasons.push('historical_air_quality');
        }
      }
      if (Object.hasOwn(args, 'language_code')) normalized.language_code = validateLanguage(args.language_code);
      let topUnits;
      if (Object.hasOwn(args, 'units_system')) {
        if (!UNITS_SYSTEMS.has(args.units_system)) reject('MCP_INVALID_UNITS_SYSTEM');
        normalized.units_system = topUnits = args.units_system;
      }
      if (Object.hasOwn(args, 'weather_options')) {
        exactKeys(args.weather_options, ['units_system'], 'MCP_INVALID_WEATHER_OPTIONS');
        const opts = {};
        if (Object.hasOwn(args.weather_options, 'units_system')) {
          const optUnits = args.weather_options.units_system;
          if (!UNITS_SYSTEMS.has(optUnits) ||
              (topUnits && topUnits !== 'UNITS_SYSTEM_UNSPECIFIED' && optUnits !== 'UNITS_SYSTEM_UNSPECIFIED' && topUnits !== optUnits)) {
            reject('MCP_INVALID_UNITS_SYSTEM');
          }
          opts.units_system = optUnits;
        }
        normalized.weather_options = opts;
      }
      if (Object.hasOwn(args, 'air_quality_options')) {
        exactKeys(args.air_quality_options, ['include_pollutant_concentration', 'index_region_code'], 'MCP_INVALID_AIR_QUALITY_OPTIONS');
        const opts = {};
        if (Object.hasOwn(args.air_quality_options, 'include_pollutant_concentration')) {
          opts.include_pollutant_concentration = bool(args.air_quality_options.include_pollutant_concentration);
        }
        if (Object.hasOwn(args.air_quality_options, 'index_region_code')) opts.index_region_code = validateRegion(args.air_quality_options.index_region_code);
        normalized.air_quality_options = opts;
      }
      break;
    }
    case 'resolve_names': {
      exactKeys(args, ['queries', 'location_bias', 'region_code']);
      if (!Array.isArray(args.queries) || args.queries.length < 1 || args.queries.length > 20) reject('MCP_INVALID_QUERIES');
      normalized = {
        queries: args.queries.map(entry => (exactKeys(entry, ['text'], 'MCP_INVALID_QUERIES'), { text: cleanText(entry.text, 512, 'MCP_INVALID_QUERIES') })),
      };
      if (Object.hasOwn(args, 'location_bias')) {
        exactKeys(args.location_bias, ['viewport'], 'MCP_INVALID_LOCATION_BIAS');
        if (!Object.hasOwn(args.location_bias, 'viewport')) reject('MCP_INVALID_LOCATION_BIAS');
        normalized.location_bias = { viewport: validateViewport(args.location_bias.viewport) };
      }
      if (Object.hasOwn(args, 'region_code')) normalized.region_code = validateRegion(args.region_code);
      break;
    }
    case 'resolve_maps_urls': {
      exactKeys(args, ['urls']);
      if (!Array.isArray(args.urls) || args.urls.length < 1 || args.urls.length > 20) reject('MCP_INVALID_MAPS_URL');
      normalized = { urls: args.urls.map(url => validateMapsUrl(url)) };
      break;
    }
  }
  const skuTier = proReasons.length ? 'pro' : googleMapsMcpCatalog[tool].defaultSkuTier;
  return { tool, arguments: normalized, skuTier, sku: googleMapsMcpSkus[skuTier], proReasons: Object.freeze(proReasons) };
}

export function googleMapsMcpClientConfig(options = {}) {
  exactKeys(options, ['auth', 'serverName', 'apiKeyEnv', 'bearerTokenEnv', 'userProject'], 'INVALID_CLIENT_CONFIG');
  const auth = options.auth ?? 'api-key';
  if (auth !== 'api-key' && auth !== 'oauth-bearer') reject('INVALID_CREDENTIAL_MODE');
  const serverName = options.serverName ?? GOOGLE_MAPS_MCP_PROVIDER;
  if (typeof serverName !== 'string' || !SERVER_NAME.test(serverName)) reject('INVALID_CLIENT_CONFIG');
  const headers = {};
  if (auth === 'api-key') {
    const env = options.apiKeyEnv ?? 'GOOGLE_MAPS_API_KEY';
    if (typeof env !== 'string' || !ENV_NAME.test(env) || Object.hasOwn(options, 'bearerTokenEnv')) reject('INVALID_CLIENT_CONFIG');
    headers['X-Goog-Api-Key'] = '${' + env + '}';
  } else {
    const env = options.bearerTokenEnv ?? 'GOOGLE_MAPS_ACCESS_TOKEN';
    if (typeof env !== 'string' || !ENV_NAME.test(env) || Object.hasOwn(options, 'apiKeyEnv')) reject('INVALID_CLIENT_CONFIG');
    headers.Authorization = 'Bearer ${' + env + '}';
  }
  if (Object.hasOwn(options, 'userProject')) headers['X-Goog-User-Project'] = validateGoogleMapsProjectId(options.userProject, 'INVALID_CLIENT_CONFIG');
  return {
    mcpServers: { [serverName]: { url: GOOGLE_MAPS_MCP_ENDPOINT, headers, ...(auth === 'oauth-bearer' ? { oauthScope: GOOGLE_MAPS_MCP_OAUTH_SCOPE } : {}) } },
  };
}

export function buildGoogleMapsMcpRequest(input) {
  exactKeys(input, ['id', 'tool', 'arguments', 'credential', 'allowProSku', 'userProject', 'now'], 'INVALID_REQUEST');
  const credential = input.credential ?? 'api-key';
  if (credential !== 'api-key' && credential !== 'oauth-bearer') reject('INVALID_CREDENTIAL_MODE');
  const id = Object.hasOwn(input, 'id') ? input.id : 1;
  if ((typeof id !== 'string' || !id.trim() || id.length > 128) && (!Number.isSafeInteger(id) || id < 1)) reject('INVALID_REQUEST_ID');
  const admitted = admitGoogleMapsMcpTool(input.tool, input.arguments ?? {}, {
    allowProSku: input.allowProSku ?? false, ...(Object.hasOwn(input, 'now') ? { now: input.now } : {}),
  });
  const headers = {
    Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json',
    'MCP-Protocol-Version': GOOGLE_MAPS_MCP_PROTOCOL_VERSION, 'Mcp-Method': 'tools/call', 'Mcp-Name': admitted.tool,
  };
  if (credential === 'api-key') headers['X-Goog-Api-Key'] = { env: 'GOOGLE_MAPS_API_KEY' };
  else headers.Authorization = { env: 'GOOGLE_MAPS_ACCESS_TOKEN', scheme: 'Bearer', scope: GOOGLE_MAPS_MCP_OAUTH_SCOPE };
  if (Object.hasOwn(input, 'userProject')) headers['X-Goog-User-Project'] = validateGoogleMapsProjectId(input.userProject);
  const body = JSON.stringify({
    jsonrpc: '2.0', id, method: 'tools/call',
    params: {
      name: admitted.tool, arguments: admitted.arguments,
      _meta: {
        'io.modelcontextprotocol/protocolVersion': GOOGLE_MAPS_MCP_PROTOCOL_VERSION,
        'io.modelcontextprotocol/clientInfo': { name: 'agentic-gateway', version: '0.1.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  });
  return {
    provider: GOOGLE_MAPS_MCP_PROVIDER, method: 'POST', url: GOOGLE_MAPS_MCP_ENDPOINT, credential,
    tool: admitted.tool, arguments: admitted.arguments, skuTier: admitted.skuTier, sku: admitted.sku, proReasons: admitted.proReasons, headers, body,
  };
}

export function parseGoogleMapsPlaceResource(value) {
  if (typeof value !== 'string') reject('INVALID_PLACE_ID');
  const id = value.startsWith('places/') ? value.slice(7) : value;
  if (!PLACE_ID.test(id)) reject('INVALID_PLACE_ID');
  const place = 'places/' + id;
  return { id, place, resourceName: place };
}

export function projectGoogleMapsAttribution(source, collector = null) {
  if (source === undefined || source === null) return null;
  exactKeys(source, ['title', 'url'], 'INVALID_ATTRIBUTION');
  const title = cleanText(source.title, 256, 'INVALID_ATTRIBUTION');
  const url = Object.hasOwn(source, 'url') && source.url !== null && source.url !== undefined ? validateHttpsUrl(source.url) : null;
  const normalized = { title, url };
  if (collector && !collector.some(item => item.title === title && item.url === url)) collector.push(normalized);
  return normalized;
}

function readContentToken(payload) {
  const token = payload.contentToken ?? payload.content_token;
  if (token === undefined || token === null) return null;
  if (typeof token !== 'string' || !token.trim() || ENCODER.encode(token).byteLength > 2048 || /[\u0000-\u001f\u007f]/.test(token)) reject('INVALID_CONTENT_TOKEN');
  return token;
}

function projectLinks(raw) {
  if (raw === undefined || raw === null) return null;
  plain(raw, 'INVALID_GOOGLE_MAPS_LINKS');
  const map = [
    ['placeUrl', 'place_url'], ['directionsUrl', 'directions_url'], ['reviewsUrl', 'reviews_url'],
    ['photosUrl', 'photos_url'], ['writeAReviewUrl', 'write_a_review_url'],
  ];
  const allowed = new Set(map.flat());
  for (const key of Object.keys(raw)) if (!allowed.has(key)) reject('INVALID_GOOGLE_MAPS_LINKS');
  return Object.fromEntries(map.map(([camel, snake]) => {
    const val = raw[camel] ?? raw[snake];
    return [camel, val === undefined || val === null ? null : validateHttpsUrl(val, 'INVALID_GOOGLE_MAPS_LINKS')];
  }));
}

function projectPlaceView(raw, sources) {
  plain(raw, 'INVALID_PLACE');
  const parsed = raw.id !== undefined ? parseGoogleMapsPlaceResource(raw.id) : parseGoogleMapsPlaceResource(raw.place);
  if (raw.place !== undefined && parseGoogleMapsPlaceResource(raw.place).id !== parsed.id) reject('INVALID_PLACE');
  const location = raw.location === undefined || raw.location === null ? null : validateGoogleMapsLatLng(raw.location);
  return {
    id: parsed.id, place: parsed.place, resourceName: parsed.resourceName, location,
    pointLngLat: location ? [location.longitude, location.latitude] : null,
    googleMapsLinks: projectLinks(raw.googleMapsLinks ?? raw.google_maps_links),
    attribution: projectGoogleMapsAttribution(raw.attribution, sources),
  };
}

function unwrapPayload(raw) {
  if (typeof raw === 'string') {
    try { return plain(JSON.parse(raw), 'INVALID_RESPONSE'); } catch { reject('INVALID_RESPONSE'); }
  }
  plain(raw, 'INVALID_RESPONSE');
  if (raw.isError === true || Object.hasOwn(raw, 'error')) reject('PROVIDER_ERROR');
  if (raw.structuredContent && typeof raw.structuredContent === 'object' && !Array.isArray(raw.structuredContent)) return plain(raw.structuredContent, 'INVALID_RESPONSE');
  if (Array.isArray(raw.content)) {
    const textPart = raw.content.find(part => part?.type === 'text' && typeof part.text === 'string');
    if (!textPart) reject('INVALID_RESPONSE');
    try { return plain(JSON.parse(textPart.text), 'INVALID_RESPONSE'); } catch { reject('INVALID_RESPONSE'); }
  }
  return raw;
}

function projectFailedMap(raw, count) {
  if (raw === undefined || raw === null) return new Map();
  plain(raw, 'INVALID_FAILED_REQUESTS');
  const map = new Map();
  for (const [key, entry] of Object.entries(raw)) {
    if (!/^(?:0|[1-9]\d*)$/.test(key) || Number(key) >= count) reject('INVALID_FAILED_REQUESTS');
    plain(entry, 'INVALID_FAILED_REQUESTS');
    if (!Number.isSafeInteger(entry.code) || typeof entry.message !== 'string') reject('INVALID_FAILED_REQUESTS');
    map.set(Number(key), { code: entry.code, message: entry.message });
  }
  return map;
}

export function projectGoogleMapsMcpResponse(tool, responsePayload, requestArgs = undefined) {
  describeGoogleMapsMcpTool(tool);
  const payload = unwrapPayload(responsePayload), sources = [];
  const base = {
    provider: GOOGLE_MAPS_MCP_PROVIDER, tool,
    attribution: { text: GOOGLE_MAPS_ATTRIBUTION_TEXT, translate: 'no', noWrap: true, sources },
    policies: { placeIdCacheableIndefinitely: true, groundedOutputMaxCacheDays: 30, modelTrainingAllowed: false, nonGoogleBaseMapAllowed: false },
  };
  switch (tool) {
    case 'search_places': {
      if (typeof payload.summary !== 'string' || !Array.isArray(payload.places)) reject('INVALID_RESPONSE');
      const places = payload.places.map(place => projectPlaceView(place, sources)), contentToken = readContentToken(payload);
      return { ...base, summary: payload.summary, places, contentToken, contentTokenEphemeral: contentToken !== null };
    }
    case 'search_along_route': {
      if (typeof payload.summary !== 'string' || !Array.isArray(payload.results)) reject('INVALID_RESPONSE');
      const results = payload.results.map(item => {
        plain(item, 'INVALID_RESPONSE');
        const detourRaw = item.detourSummary ?? item.detour_summary;
        let detourSummary = null;
        if (detourRaw !== undefined && detourRaw !== null) {
          plain(detourRaw, 'INVALID_RESPONSE');
          const dur = detourRaw.detourDuration ?? detourRaw.detour_duration ?? null;
          const dist = detourRaw.localizedDetourDistance ?? detourRaw.localized_detour_distance ?? null;
          if ((dur !== null && typeof dur !== 'string') || (dist !== null && typeof dist !== 'string')) reject('INVALID_RESPONSE');
          detourSummary = { detourDuration: dur, localizedDetourDistance: dist };
        }
        return { place: projectPlaceView(item.place, sources), detourSummary };
      });
      const contentToken = readContentToken(payload);
      return { ...base, summary: payload.summary, results, contentToken, contentTokenEphemeral: contentToken !== null };
    }
    case 'compute_routes': {
      if (!Array.isArray(payload.routes)) reject('INVALID_RESPONSE');
      const routes = payload.routes.map(route => {
        plain(route, 'INVALID_RESPONSE');
        const dist = route.distanceMeters ?? route.distance_meters ?? null;
        if (dist !== null && (!Number.isSafeInteger(dist) || dist < 0)) reject('INVALID_RESPONSE');
        const dur = route.duration ?? null;
        if (dur !== null && (typeof dur !== 'string' || !/^\d+(?:\.\d+)?s$/.test(dur))) reject('INVALID_RESPONSE');
        const poly = route.encodedPolyline ?? route.encoded_polyline ?? null;
        if (poly !== null) validatePolyline5(poly);
        const token = route.retrievalToken ?? route.retrieval_token ?? null;
        if (token !== null) cleanText(token, 4096, 'INVALID_RESPONSE');
        return { distanceMeters: dist, duration: dur, encodedPolyline: poly, retrievalToken: token, attribution: projectGoogleMapsAttribution(route.attribution, sources) };
      });
      return { ...base, routes, walkingBetaWarning: requestArgs?.travel_mode === 'WALK' ? GOOGLE_MAPS_WALK_BETA_WARNING : null };
    }
    case 'lookup_weather': {
      const locRaw = payload.returnedLocation ?? payload.returned_location;
      let returnedLocation = null;
      if (locRaw !== undefined && locRaw !== null) {
        plain(locRaw, 'INVALID_RESPONSE');
        const rawLatLng = locRaw.latLng ?? locRaw.lat_lng, latLng = rawLatLng ? validateGoogleMapsLatLng(rawLatLng) : null;
        const rawPlaceId = locRaw.placeId ?? locRaw.place_id ?? null;
        if (rawPlaceId !== null && !PLACE_ID.test(rawPlaceId)) reject('INVALID_RESPONSE');
        const addr = locRaw.address ?? null;
        if (addr !== null && typeof addr !== 'string') reject('INVALID_RESPONSE');
        returnedLocation = { latLng, pointLngLat: latLng ? [latLng.longitude, latLng.latitude] : null, placeId: rawPlaceId, address: addr };
      }
      const timeZone = payload.timeZone ?? payload.time_zone ?? null;
      if (timeZone !== null && typeof timeZone !== 'string') reject('INVALID_RESPONSE');
      const weather = payload.weather ? plain(payload.weather, 'INVALID_RESPONSE') : null;
      const airRaw = payload.airQuality ?? payload.air_quality, airQuality = airRaw ? plain(airRaw, 'INVALID_RESPONSE') : null;
      const pollen = payload.pollen ? plain(payload.pollen, 'INVALID_RESPONSE') : null;
      for (const part of [weather, airQuality, pollen]) if (part?.attribution) projectGoogleMapsAttribution(part.attribution, sources);
      return { ...base, returnedLocation, timeZone, weather, airQuality, pollen };
    }
    case 'resolve_names': {
      if (!Array.isArray(payload.results) || (requestArgs?.queries && payload.results.length !== requestArgs.queries.length)) reject('INVALID_RESPONSE');
      const failed = projectFailedMap(payload.failedRequests ?? payload.failed_requests, payload.results.length);
      const saveUrlRaw = payload.saveToMapsUrl ?? payload.save_to_maps_url ?? null;
      const saveToMapsUrl = saveUrlRaw === null ? null : validateMapsUrl(saveUrlRaw, 'INVALID_SAVE_TO_MAPS_URL');
      const results = payload.results.map((item, index) => {
        plain(item, 'INVALID_RESPONSE');
        const parsed = item.entity?.place !== undefined ? parseGoogleMapsPlaceResource(item.entity.place) : null;
        const confidence = item.confidence ?? null;
        if (confidence !== null && !['HIGH', 'MEDIUM', 'CONFIDENCE_UNSPECIFIED'].includes(confidence)) reject('INVALID_RESPONSE');
        return { index, resolved: parsed !== null, id: parsed ? parsed.id : null, place: parsed ? parsed.place : null, resourceName: parsed ? parsed.resourceName : null, confidence, error: failed.get(index) ?? null };
      });
      return { ...base, results, saveToMapsUrl };
    }
    case 'resolve_maps_urls': {
      if (!Array.isArray(payload.entities) || (requestArgs?.urls && payload.entities.length !== requestArgs.urls.length)) reject('INVALID_RESPONSE');
      const failed = projectFailedMap(payload.failedRequests ?? payload.failed_requests, payload.entities.length);
      const saveUrlRaw = payload.saveToMapsUrl ?? payload.save_to_maps_url ?? null;
      const saveToMapsUrl = saveUrlRaw === null ? null : validateMapsUrl(saveUrlRaw, 'INVALID_SAVE_TO_MAPS_URL');
      const entities = payload.entities.map((item, index) => {
        plain(item, 'INVALID_RESPONSE');
        const parsed = item.place !== undefined ? parseGoogleMapsPlaceResource(item.place) : null;
        return { index, resolved: parsed !== null, id: parsed ? parsed.id : null, place: parsed ? parsed.place : null, resourceName: parsed ? parsed.resourceName : null, error: failed.get(index) ?? null };
      });
      return { ...base, entities, saveToMapsUrl };
    }
  }
}
