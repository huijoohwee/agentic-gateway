export const TIKTOK_ASSET_PROVIDER = 'tiktok-asset';
export const TIKTOK_ASSET_API_VERSION = 'v1.3';
export const TIKTOK_ASSET_BASE_URL = `https://business-api.tiktok.com/open_api/${TIKTOK_ASSET_API_VERSION}/`;
export const TIKTOK_ASSET_OAUTH_SCOPE = 'tiktok-ads:read';
export const tiktokAssetTools = Object.freeze(['video/search', 'video/info']);

const TOOL_CATALOG = Object.freeze({
  'video/search': Object.freeze({ path: 'file/video/ad/search/', method: 'GET' }),
  'video/info': Object.freeze({ path: 'file/video/ad/info/', method: 'GET' }),
});

function fail(code, message = code) {
  throw Object.assign(new Error(message), { code });
}
function plain(value, code = 'TIKTOK_ASSET_INVALID_ARGUMENTS') {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(code);
  return value;
}
function exactKeys(value, allowed, code = 'TIKTOK_ASSET_INVALID_ARGUMENTS') {
  plain(value, code);
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) if (!allowedSet.has(key)) fail(code);
  return value;
}
function cleanId(value, code) {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string' || !/^\d{1,32}$/.test(value)) fail(code);
  return value;
}
function cleanIds(values, code) {
  if (!Array.isArray(values) || values.length < 1 || values.length > 60) fail(code);
  return values.map(value => cleanId(value, code));
}
function page(value, code, fallback) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000) fail(code);
  return value;
}

export function describeTiktokAssetTool(tool) {
  if (!Object.hasOwn(TOOL_CATALOG, tool)) fail('TIKTOK_ASSET_UNSUPPORTED_TOOL', `Unknown TikTok Asset tool: ${tool}`);
  return { tool, ...TOOL_CATALOG[tool], annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } };
}

export function buildTiktokAssetRequest(tool, rawArgs = {}, { advertiserId = '' } = {}) {
  describeTiktokAssetTool(tool);
  const scope = cleanId(advertiserId || rawArgs.advertiser_id, 'TIKTOK_ASSET_ADVERTISER_REQUIRED');
  const args = plain(rawArgs);
  const url = new URL(TOOL_CATALOG[tool].path, TIKTOK_ASSET_BASE_URL);
  url.searchParams.set('advertiser_id', scope);
  if (tool === 'video/search') {
    exactKeys(args, ['advertiser_id', 'video_ids', 'page', 'page_size']);
    if (args.video_ids !== undefined) url.searchParams.set('filtering', JSON.stringify({ video_ids: cleanIds(args.video_ids, 'TIKTOK_ASSET_INVALID_VIDEO_IDS') }));
    url.searchParams.set('page', String(page(args.page, 'TIKTOK_ASSET_INVALID_PAGE', 1)));
    url.searchParams.set('page_size', String(page(args.page_size, 'TIKTOK_ASSET_INVALID_PAGE_SIZE', 20)));
  } else {
    exactKeys(args, ['advertiser_id', 'video_ids']);
    url.searchParams.set('video_ids', JSON.stringify(cleanIds(args.video_ids, 'TIKTOK_ASSET_INVALID_VIDEO_IDS')));
  }
  return {
    provider: TIKTOK_ASSET_PROVIDER,
    tool,
    method: 'GET',
    advertiserId: scope,
    url: url.href,
    headers: { Accept: 'application/json', 'Access-Token': { env: 'TIKTOK_ASSET_ACCESS_TOKEN' } },
  };
}

export function projectTiktokAssetResponse(tool, payload) {
  describeTiktokAssetTool(tool);
  const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
  plain(parsed, 'TIKTOK_ASSET_INVALID_RESPONSE');
  if (parsed.code !== 0) fail('TIKTOK_ASSET_UPSTREAM_ERROR', parsed.message || `TikTok Asset error ${parsed.code}`);
  const data = plain(parsed.data ?? {}, 'TIKTOK_ASSET_INVALID_RESPONSE');
  const list = Array.isArray(data.list) ? data.list : [];
  const pageInfo = plain(data.page_info ?? { page: 1, page_size: list.length, total_number: list.length }, 'TIKTOK_ASSET_INVALID_RESPONSE');
  return { provider: TIKTOK_ASSET_PROVIDER, tool, list, page: pageInfo.page ?? 1, pageSize: pageInfo.page_size ?? list.length, totalCount: pageInfo.total_number ?? list.length };
}

export async function callTiktokAssetReadonly({ tool, arguments: rawArgs = {}, advertiserId, bearerToken, fetchImpl = globalThis.fetch, signal } = {}) {
  if (typeof bearerToken !== 'string' || !bearerToken.trim()) fail('TIKTOK_ASSET_BEARER_REQUIRED');
  const request = buildTiktokAssetRequest(tool, rawArgs, { advertiserId });
  const response = await fetchImpl(request.url, { method: request.method, headers: { Accept: 'application/json', 'Access-Token': bearerToken }, signal });
  if (!response.ok) fail('TIKTOK_ASSET_HTTP_ERROR', `TikTok Asset HTTP ${response.status}`);
  return projectTiktokAssetResponse(tool, await response.text());
}
