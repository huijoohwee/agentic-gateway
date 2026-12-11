export const TIKTOK_ADLIB_PROVIDER = 'tiktok-adlib';
export const TIKTOK_ADLIB_BASE_URL = 'https://open.tiktokapis.com/v2/research/adlib/';
export const TIKTOK_ADLIB_OAUTH_SCOPE = 'research.adlib.basic';
export const tiktokAdlibTools = Object.freeze(['ad/query', 'ad/detail']);

const TOOL_CATALOG = Object.freeze({
  'ad/query': Object.freeze({ path: 'ad/query/', method: 'POST' }),
  'ad/detail': Object.freeze({ path: 'ad/detail/', method: 'POST' }),
});

const FIELD_ALLOWLIST = Object.freeze([
  'ad.id', 'ad.first_shown_date', 'ad.last_shown_date', 'ad.status', 'ad.status_statement',
  'ad.videos', 'ad.image_urls', 'ad.title', 'ad.call_to_action', 'ad.reach',
  'advertiser.business_id', 'advertiser.business_name', 'advertiser.paid_for_by',
]);

function fail(code, message = code) {
  throw Object.assign(new Error(message), { code });
}
function plain(value, code = 'TIKTOK_ADLIB_INVALID_ARGUMENTS') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(code);
  return value;
}
function cleanText(value, max, code = 'TIKTOK_ADLIB_INVALID_ARGUMENTS') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) fail(code);
  return value.trim();
}
function exactKeys(value, allowed, code = 'TIKTOK_ADLIB_INVALID_ARGUMENTS') {
  plain(value, code);
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) if (!allowedSet.has(key)) fail(code);
  return value;
}
function validateFields(fields) {
  if (!Array.isArray(fields) || fields.length < 1 || fields.length > 24) fail('TIKTOK_ADLIB_INVALID_FIELDS');
  const out = [];
  for (const item of fields) {
    const field = cleanText(item, 96, 'TIKTOK_ADLIB_INVALID_FIELDS');
    if (!FIELD_ALLOWLIST.includes(field)) fail('TIKTOK_ADLIB_INVALID_FIELDS', `Field not allowlisted: ${field}`);
    if (!out.includes(field)) out.push(field);
  }
  return out;
}

export function describeTiktokAdlibTool(tool) {
  if (!Object.hasOwn(TOOL_CATALOG, tool)) fail('TIKTOK_ADLIB_UNSUPPORTED_TOOL', `Unknown TikTok Ad Library tool: ${tool}`);
  return { tool, ...TOOL_CATALOG[tool], annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } };
}

export function buildTiktokAdlibRequest(tool, rawArgs = {}) {
  describeTiktokAdlibTool(tool);
  const args = plain(rawArgs);
  if (tool === 'ad/query') {
    exactKeys(args, ['fields', 'filters', 'search_term', 'max_count', 'search_id']);
  } else {
    exactKeys(args, ['fields', 'ad_id']);
    cleanText(String(args.ad_id ?? ''), 32, 'TIKTOK_ADLIB_AD_ID_REQUIRED');
  }
  const url = new URL(TOOL_CATALOG[tool].path, TIKTOK_ADLIB_BASE_URL);
  url.searchParams.set('fields', validateFields(args.fields).join(','));
  const body = tool === 'ad/query'
    ? Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'fields'))
    : { ad_id: String(args.ad_id) };
  return {
    provider: TIKTOK_ADLIB_PROVIDER,
    tool,
    method: 'POST',
    url: url.href,
    body,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: { env: 'TIKTOK_ADLIB_ACCESS_TOKEN', scheme: 'Bearer' },
    },
  };
}

export function projectTiktokAdlibResponse(tool, payload) {
  describeTiktokAdlibTool(tool);
  const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
  plain(parsed, 'TIKTOK_ADLIB_INVALID_RESPONSE');
  const error = plain(parsed.error ?? {}, 'TIKTOK_ADLIB_INVALID_RESPONSE');
  if (error.code && error.code !== 'ok') fail('TIKTOK_ADLIB_UPSTREAM_ERROR', error.message || error.code);
  if (tool === 'ad/detail') {
    const ad = plain(parsed.data?.ad ?? {}, 'TIKTOK_ADLIB_INVALID_RESPONSE');
    return { provider: TIKTOK_ADLIB_PROVIDER, tool, list: [ad], detail: parsed.data, requestId: error.log_id ?? null };
  }
  const ads = Array.isArray(parsed.data?.ads) ? parsed.data.ads.map(item => item.ad ?? item) : [];
  return { provider: TIKTOK_ADLIB_PROVIDER, tool, list: ads, searchId: parsed.data?.search_id ?? null, requestId: error.log_id ?? null };
}

export async function callTiktokAdlibReadonly({ tool, arguments: rawArgs = {}, bearerToken, fetchImpl = globalThis.fetch, signal } = {}) {
  if (typeof bearerToken !== 'string' || !bearerToken.trim()) fail('TIKTOK_ADLIB_BEARER_REQUIRED');
  const request = buildTiktokAdlibRequest(tool, rawArgs);
  const response = await fetchImpl(request.url, {
    method: request.method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${bearerToken}` },
    body: JSON.stringify(request.body),
    signal,
  });
  if (!response.ok) fail('TIKTOK_ADLIB_HTTP_ERROR', `TikTok Ad Library HTTP ${response.status}`);
  return projectTiktokAdlibResponse(tool, await response.text());
}
