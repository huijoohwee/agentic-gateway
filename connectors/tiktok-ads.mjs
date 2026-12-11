// TikTok for Business (TikTok Marketing API) read-only connector.
//
// The host owns app_id, app_secret, advertiser_id and the network call. This module
// validates tool arguments, injects advertiser scope, builds request specifications
// (offline), projects responses, and provides a $0-reserved read-only call path.
// Mutating tools (campaign/create, ad/update, budget edits) are intentionally NOT
// implemented here; they require a separate budget-authorized reservation path.

export const TIKTOK_ADS_PROVIDER = 'tiktok-ads';
export const TIKTOK_ADS_API_VERSION = 'v1.3';
export const TIKTOK_ADS_BASE_URL = `https://business-api.tiktok.com/open_api/${TIKTOK_ADS_API_VERSION}/`;
export const TIKTOK_ADS_TOKEN_URL = `${TIKTOK_ADS_BASE_URL}oauth2/access_token/`;
export const TIKTOK_ADS_OAUTH_SCOPE = 'tiktok-ads:read';

const ENCODER = new TextEncoder();

// Read-only tool catalog. Each entry maps a gateway tool name to the Marketing API path.
const TOOL_CATALOG = Object.freeze({
  'campaign/get': Object.freeze({ path: 'campaign/get/', method: 'GET', qpm: 60 }),
  'adgroup/get': Object.freeze({ path: 'adgroup/get/', method: 'GET', qpm: 60 }),
  'ad/get': Object.freeze({ path: 'ad/get/', method: 'GET', qpm: 60 }),
  'audience/get': Object.freeze({ path: 'dmp/custom_audience/get/', method: 'GET', qpm: 30 }),
  'report/integrated/get': Object.freeze({ path: 'report/integrated/get/', method: 'GET', qpm: 30 }),
});
export const tiktokAdsTools = Object.freeze(Object.keys(TOOL_CATALOG));

const READ_ANNOTATIONS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });

// Field allowlists per tool (TikTok Marketing API filter/field parameters).
const FIELDS_ALLOWLIST = Object.freeze({
  'campaign/get': ['campaign_id', 'campaign_name', 'advertiser_id', 'status', 'objective_type', 'budget', 'budget_mode', 'create_time', 'modify_time'],
  'adgroup/get': ['adgroup_id', 'adgroup_name', 'campaign_id', 'advertiser_id', 'status', 'budget', 'optimize_goal', 'create_time', 'modify_time'],
  'ad/get': ['ad_id', 'ad_name', 'adgroup_id', 'campaign_id', 'advertiser_id', 'status', 'create_time', 'modify_time'],
  'audience/get': ['audience_id', 'audience_name', 'advertiser_id', 'status', 'audience_type', 'create_time'],
  'report/integrated/get': ['advertiser_id', 'campaign_id', 'adgroup_id', 'ad_id', 'metrics', 'data_level', 'start_date', 'end_date', 'page', 'page_size'],
});

const FILTER_ALLOWED_KEYS = Object.freeze([
  'campaign_ids', 'adgroup_ids', 'ad_ids', 'status', 'objective_type', 'audience_type',
]);

const METRICS_ALLOWED = Object.freeze([
  'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'conversions', 'cost_per_conversion',
  'conversion_rate', 'reach', 'frequency', 'video_views', 'likes', 'comments', 'shares', 'follows',
]);

function reject(code, message = code) {
  throw Object.assign(new Error(message), { code });
}
function plain(value, code = 'TIKTOK_INVALID_ARGUMENTS') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    reject(code);
  }
  return value;
}
function exactKeys(value, allowed, code = 'TIKTOK_INVALID_ARGUMENTS') {
  plain(value, code);
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) if (!allowedSet.has(key)) reject(code);
  return value;
}
function cleanText(value, max, code = 'TIKTOK_INVALID_ARGUMENTS') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value.trim();
}
function cleanId(value, code = 'TIKTOK_INVALID_ID') {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) reject(code);
    return String(value);
  }
  if (typeof value !== 'string' || !/^\d{1,32}$/.test(value)) reject(code);
  return value;
}
function cleanIds(value, code = 'TIKTOK_INVALID_ID') {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100) reject(code);
  return value.map(item => cleanId(item, code));
}

export function describeTiktokAdsTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(TOOL_CATALOG, tool)) reject('TIKTOK_UNSUPPORTED_TOOL', `Unknown TikTok Ads tool: ${tool}`);
  return { tool, ...TOOL_CATALOG[tool], annotations: READ_ANNOTATIONS };
}

function validateAdvertiserId(value) {
  if (value === undefined || value === null || value === '') return '';
  return cleanId(value, 'TIKTOK_INVALID_ADVERTISER_ID');
}

function validateFiltering(filtering) {
  if (filtering === undefined || filtering === null) return null;
  if (!Array.isArray(filtering) || filtering.length > 32) reject('TIKTOK_INVALID_FILTER');
  return filtering.map(entry => {
    exactKeys(entry, ['field', 'operator', 'value'], 'TIKTOK_INVALID_FILTER');
    const field = cleanText(entry.field, 64, 'TIKTOK_INVALID_FILTER');
    if (!FILTER_ALLOWED_KEYS.includes(field)) reject('TIKTOK_INVALID_FILTER', `Filter field not allowlisted: ${field}`);
    const operator = cleanText(entry.operator, 16, 'TIKTOK_INVALID_FILTER');
    if (!['EQUALS', 'IN', 'CONTAINS', 'GREATER_THAN', 'LESS_THAN'].includes(operator)) {
      reject('TIKTOK_INVALID_FILTER', `Filter operator not allowed: ${operator}`);
    }
    const value = Array.isArray(entry.value) ? cleanIds(entry.value, 'TIKTOK_INVALID_FILTER') : cleanText(String(entry.value), 128, 'TIKTOK_INVALID_FILTER');
    return { field, operator, value };
  });
}

function validateFields(fields, tool) {
  if (fields === undefined || fields === null) return null;
  if (!Array.isArray(fields) || fields.length > 64) reject('TIKTOK_INVALID_FIELDS');
  const allowed = FIELDS_ALLOWLIST[tool] ?? [];
  const out = [];
  for (const f of fields) {
    const field = cleanText(f, 64, 'TIKTOK_INVALID_FIELDS');
    if (!allowed.includes(field)) reject('TIKTOK_INVALID_FIELDS', `Field not allowlisted for ${tool}: ${field}`);
    if (!out.includes(field)) out.push(field);
  }
  return out;
}

function validateMetrics(metrics) {
  if (metrics === undefined || metrics === null) return null;
  if (!Array.isArray(metrics) || metrics.length > 32) reject('TIKTOK_INVALID_METRICS');
  const out = [];
  for (const m of metrics) {
    const metric = cleanText(m, 64, 'TIKTOK_INVALID_METRICS');
    if (!METRICS_ALLOWED.includes(metric)) reject('TIKTOK_INVALID_METRICS', `Metric not allowlisted: ${metric}`);
    if (!out.includes(metric)) out.push(metric);
  }
  return out;
}

function validateDate(value, code) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) reject(code);
  return value;
}

function validatePage(value) {
  if (value === undefined || value === null) return 1;
  if (!Number.isSafeInteger(value) || value < 1 || value > 10000) reject('TIKTOK_INVALID_PAGE');
  return value;
}
function validatePageSize(value) {
  if (value === undefined || value === null) return 20;
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000) reject('TIKTOK_INVALID_PAGE_SIZE');
  return value;
}

// Admit a tool call: validate arguments against the tool catalog, inject advertiser_id.
// The advertiserId supplied by the host is authoritative; caller-supplied advertiser_id
// that conflicts is rejected.
export function admitTiktokAdsTool(tool, rawArgs = {}, { advertiserId = '' } = {}) {
  describeTiktokAdsTool(tool);
  const args = plain(rawArgs, 'TIKTOK_INVALID_ARGUMENTS');
  const hostAdvertiser = validateAdvertiserId(advertiserId);
  const callerAdvertiser = Object.hasOwn(args, 'advertiser_id') ? validateAdvertiserId(args.advertiser_id) : '';
  if (hostAdvertiser && callerAdvertiser && hostAdvertiser !== callerAdvertiser) {
    reject('TIKTOK_ADVERTISER_SCOPE_CONFLICT', 'Caller advertiser_id conflicts with host-pinned advertiser_id');
  }
  const effectiveAdvertiser = hostAdvertiser || callerAdvertiser;
  if (!effectiveAdvertiser) reject('TIKTOK_ADVERTISER_ID_REQUIRED', 'advertiser_id is required for every TikTok Ads call');

  const normalized = {};
  switch (tool) {
    case 'campaign/get':
    case 'adgroup/get':
    case 'ad/get': {
      exactKeys(args, ['advertiser_id', 'filtering', 'fields', 'page', 'page_size']);
      const filtering = validateFiltering(args.filtering);
      const fields = validateFields(args.fields, tool);
      normalized.filtering = filtering ? JSON.stringify(filtering) : null;
      normalized.fields = fields ? fields.join(',') : null;
      normalized.page = validatePage(args.page);
      normalized.page_size = validatePageSize(args.page_size);
      break;
    }
    case 'audience/get': {
      exactKeys(args, ['advertiser_id', 'filtering', 'fields', 'page', 'page_size']);
      const filtering = validateFiltering(args.filtering);
      const fields = validateFields(args.fields, tool);
      normalized.filtering = filtering ? JSON.stringify(filtering) : null;
      normalized.fields = fields ? fields.join(',') : null;
      normalized.page = validatePage(args.page);
      normalized.page_size = validatePageSize(args.page_size);
      break;
    }
    case 'report/integrated/get': {
      exactKeys(args, ['advertiser_id', 'metrics', 'data_level', 'start_date', 'end_date', 'page', 'page_size']);
      const metrics = validateMetrics(args.metrics);
      if (!metrics) reject('TIKTOK_METRICS_REQUIRED', 'metrics are required for report/integrated/get');
      normalized.metrics = JSON.stringify(metrics);
      if (Object.hasOwn(args, 'data_level')) {
        const level = cleanText(args.data_level, 32, 'TIKTOK_INVALID_DATA_LEVEL');
        if (!['AUCTION_ADVERTISER', 'AUCTION_CAMPAIGN', 'AUCTION_ADGROUP', 'AUCTION_AD'].includes(level)) {
          reject('TIKTOK_INVALID_DATA_LEVEL');
        }
        normalized.data_level = level;
      }
      normalized.start_date = validateDate(args.start_date, 'TIKTOK_INVALID_DATE');
      normalized.end_date = validateDate(args.end_date, 'TIKTOK_INVALID_DATE');
      if ((normalized.start_date && !normalized.end_date) || (!normalized.start_date && normalized.end_date)) {
        reject('TIKTOK_INVALID_DATE', 'start_date and end_date must be provided together');
      }
      normalized.page = validatePage(args.page);
      normalized.page_size = validatePageSize(args.page_size);
      break;
    }
    default:
      reject('TIKTOK_UNSUPPORTED_TOOL', `Unknown TikTok Ads tool: ${tool}`);
  }
  return { tool, advertiserId: effectiveAdvertiser, arguments: normalized };
}

// Build an offline request specification with symbolic credential headers.
// No network I/O; credentials are referenced by env-var name, not embedded.
export function buildTiktokAdsRequest(tool, rawArgs = {}, options = {}) {
  const admitted = admitTiktokAdsTool(tool, rawArgs, options);
  const catalog = TOOL_CATALOG[tool];
  const url = new URL(catalog.path, TIKTOK_ADS_BASE_URL);
  url.searchParams.set('advertiser_id', admitted.advertiserId);
  for (const [key, value] of Object.entries(admitted.arguments)) {
    if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
  }
  const headers = {
    Accept: 'application/json',
    Authorization: { env: 'TIKTOK_ADS_ACCESS_TOKEN', scheme: 'Bearer' },
  };
  return {
    provider: TIKTOK_ADS_PROVIDER,
    method: catalog.method,
    url: url.href,
    tool,
    advertiserId: admitted.advertiserId,
    arguments: admitted.arguments,
    headers,
    credential: 'oauth-bearer',
  };
}

// Project a TikTok Marketing API response envelope into a normalized projection.
// Envelope: { code: 0, message: "OK", data: {...}, request_id }
export function projectTiktokAdsResponse(tool, responsePayload) {
  describeTiktokAdsTool(tool);
  let payload;
  if (typeof responsePayload === 'string') {
    try { payload = JSON.parse(responsePayload); } catch { reject('TIKTOK_INVALID_RESPONSE', 'Response is not valid JSON'); }
  } else {
    payload = responsePayload;
  }
  plain(payload, 'TIKTOK_INVALID_RESPONSE');
  if (typeof payload.code !== 'number') reject('TIKTOK_INVALID_RESPONSE', 'Response missing numeric code');
  if (payload.code !== 0) {
    const msg = typeof payload.message === 'string' ? payload.message : `TikTok API error code ${payload.code}`;
    reject('TIKTOK_UPSTREAM_ERROR', msg, { upstreamCode: payload.code });
  }
  const data = payload.data ?? {};
  plain(data, 'TIKTOK_INVALID_RESPONSE');
  const requestId = typeof payload.request_id === 'string' ? payload.request_id : null;
  const base = { provider: TIKTOK_ADS_PROVIDER, tool, requestId, code: 0 };

  if (tool === 'report/integrated/get') {
    const list = Array.isArray(data.list) ? data.list : [];
    const page = Number.isSafeInteger(data.page) ? data.page : 1;
    const pageSize = Number.isSafeInteger(data.page_size) ? data.page_size : list.length;
    const totalCount = Number.isSafeInteger(data.total_count) ? data.total_count : list.length;
    return { ...base, page, pageSize, totalCount, list };
  }

  // campaign/adgroup/ad/audience get all share the { list, page_info } shape.
  const list = Array.isArray(data.list) ? data.list : [];
  const pageInfo = data.page_info && typeof data.page_info === 'object' ? data.page_info : {};
  const page = Number.isSafeInteger(pageInfo.page) ? pageInfo.page : 1;
  const pageSize = Number.isSafeInteger(pageInfo.page_size) ? pageInfo.page_size : list.length;
  const totalCount = Number.isSafeInteger(pageInfo.total_number) ? pageInfo.total_number : list.length;
  return { ...base, page, pageSize, totalCount, list };
}

// ---------------------------------------------------------------------------
// OAuth client-credentials token lifecycle with in-memory cache.
// Tokens are acquired server-side from app_id + app_secret; the access_token
// is never exposed to callers. Callers only receive projected responses.
// ---------------------------------------------------------------------------

const TOKEN_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour safety margin below TikTok's ~365-day tokens
const tokenStore = new Map();

function cacheKey(appId) {
  return `tiktok-ads:${appId}`;
}

export function clearTiktokAdsTokenCache(appId) {
  if (appId) tokenStore.delete(cacheKey(appId));
  else tokenStore.clear();
}

// Acquire an OAuth access token via client credentials. Cached in memory.
// appId and appSecret come from the host environment, never from caller input.
export async function acquireTiktokAdsToken({ appId, appSecret, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  if (typeof appId !== 'string' || !appId.trim()) reject('TIKTOK_APP_ID_REQUIRED');
  if (typeof appSecret !== 'string' || !appSecret.trim()) reject('TIKTOK_APP_SECRET_REQUIRED');
  if (typeof fetchImpl !== 'function') reject('TIKTOK_FETCH_REQUIRED');

  const key = cacheKey(appId.trim());
  const cached = tokenStore.get(key);
  if (cached && cached.expiresAt > now()) return cached.accessToken;

  const body = JSON.stringify({ app_id: appId.trim(), secret: appSecret.trim() });
  const response = await fetchImpl(TIKTOK_ADS_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok) {
    reject('TIKTOK_TOKEN_HTTP_ERROR', `TikTok token endpoint returned HTTP ${response.status}`);
  }
  const text = await response.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch { reject('TIKTOK_TOKEN_INVALID_JSON', 'Token endpoint returned non-JSON response'); }
  if (parsed.code !== 0) {
    reject('TIKTOK_TOKEN_UPSTREAM_ERROR', typeof parsed.message === 'string' ? parsed.message : `Token error code ${parsed.code}`);
  }
  const accessToken = parsed?.data?.access_token;
  if (typeof accessToken !== 'string' || !accessToken.trim()) {
    reject('TIKTOK_TOKEN_MISSING', 'Token response missing access_token');
  }
  tokenStore.set(key, { accessToken, expiresAt: now() + TOKEN_CACHE_TTL_MS });
  return accessToken;
}

// ---------------------------------------------------------------------------
// Read-only network call. Uses the host-provided fetch and bearer token.
// Enforces: $0 reservation semantics, advertiser scoping, bounded response.
// ---------------------------------------------------------------------------

const MAX_RESPONSE_BYTES = 262_144;

async function readBoundedJson(response, maxBytes = MAX_RESPONSE_BYTES) {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (ENCODER.encode(text).byteLength > maxBytes) reject('TIKTOK_RESPONSE_TOO_LARGE', `Response exceeded ${maxBytes} bytes`);
    return text;
  }
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) reject('TIKTOK_RESPONSE_TOO_LARGE', `Response exceeded ${maxBytes} bytes`);
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) { merged.set(part, offset); offset += part.byteLength; }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

// Execute a read-only TikTok Ads call.
// credentials: { appId, appSecret } from host env; advertiserId from host binding.
export async function callTiktokAdsReadonly({ tool, arguments: rawArgs, advertiserId, appId, appSecret, fetchImpl = globalThis.fetch, signal } = {}) {
  const admitted = admitTiktokAdsTool(tool, rawArgs, { advertiserId });
  const accessToken = await acquireTiktokAdsToken({ appId, appSecret, fetchImpl });
  const built = buildTiktokAdsRequest(tool, rawArgs, { advertiserId });

  signal?.throwIfAborted?.();
  const response = await fetchImpl(built.url, {
    method: built.method,
    headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  if (!response.ok) {
    reject('TIKTOK_UPSTREAM_HTTP_ERROR', `TikTok Ads API returned HTTP ${response.status}`, { status: response.status });
  }
  const bodyText = await readBoundedJson(response);
  return projectTiktokAdsResponse(tool, bodyText);
}

// MCP server descriptor for the TikTok Ads read-only surface.
// Allows the gateway to expose these tools as an MCP server (default transport)
// while internally dispatching to the REST Marketing API.
export const tiktokAdsMcpDescriptor = Object.freeze({
  provider: TIKTOK_ADS_PROVIDER,
  transport: 'mcp-server',
  restOrigin: 'https://business-api.tiktok.com',
  apiVersion: TIKTOK_ADS_API_VERSION,
  authModes: Object.freeze(['oauth-client-credentials']),
  oauthScope: TIKTOK_ADS_OAUTH_SCOPE,
  tools: tiktokAdsTools,
  annotations: READ_ANNOTATIONS,
});
