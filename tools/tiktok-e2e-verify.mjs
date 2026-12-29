// Live E2E verification harness for TikTok for Business integration.
// REUSES the real agentic-gateway UI (reference browser at /) and the real
// /mcp MCP transport, injecting TikTok credentials and a mock Marketing API
// via mcpOptions. Verification drives the real /mcp JSON-RPC endpoint.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { SELECTION_TARGET_ATTRIBUTE } from 'agentic-design-system/annotation-targets';
import { previewRevisionHeaders } from 'agentic-os/dev-release';
import { createGatewayHandler, parseListenPort } from './gateway-http.mjs';
import { TIKTOK_ADS_TOKEN_URL } from '../connectors/tiktok-ads.mjs';
import { createLarkBaseClient } from '../connectors/lark-base.mjs';

function parseEnvText(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u);
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.replace(/^['"]|['"]$/g, '');
    values[key] = value;
  }
  return values;
}

async function loadLiveEnv() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const explicit = process.env.TIKTOK_LIVE_ENV_FILE;
  const candidates = explicit ? [explicit] : [resolve(root, '.env.tiktok.local')];
  for (const path of candidates) {
    try {
      return { path, values: parseEnvText(await readFile(path, 'utf8')) };
    } catch {
      // Missing or unreadable env file falls through to plain process.env.
    }
  }
  return { path: null, values: {} };
}

const liveEnv = await loadLiveEnv();
const mergedEnv = { ...liveEnv.values, ...process.env };

const ADVERTISER_ID = mergedEnv.TIKTOK_ADS_ADVERTISER_ID ?? '1234567890123456';
const APP_ID = mergedEnv.TIKTOK_ADS_APP_ID ?? 'test_app_id';
const APP_SECRET = mergedEnv.TIKTOK_ADS_APP_SECRET ?? 'test_app_secret';
const ACCESS_TOKEN = 'test_access_token';
const ADLIB_BEARER = mergedEnv.TIKTOK_ADLIB_ACCESS_TOKEN ?? 'test_adlib_bearer';
const ASSET_BEARER = mergedEnv.TIKTOK_ASSET_ACCESS_TOKEN ?? 'test_asset_bearer';
const SUPABASE_PROJECT_REF = 'abcdefghijklmnopqrst';
const SUPABASE_MCP_ENDPOINT = new URL('https://mcp.supabase.com/mcp');
SUPABASE_MCP_ENDPOINT.search = new URLSearchParams({project_ref: SUPABASE_PROJECT_REF, read_only: 'true', features: 'database'});
const LARK_BASE_TOKEN = 'test_base_token';
const LARK_TABLE_ID = 'test_table_id';
const LARK_VIEW_ID = 'test_view_id';
const LARK_BEARER = 'test_lark_bearer';
const LARK_SOURCE_ID = 'tiktok_feed_sink';
const LIVE_TIKTOK = Boolean(
  mergedEnv.TIKTOK_ADS_APP_ID &&
  mergedEnv.TIKTOK_ADS_APP_SECRET &&
  mergedEnv.TIKTOK_ADS_ADVERTISER_ID &&
  mergedEnv.TIKTOK_ADLIB_ACCESS_TOKEN &&
  mergedEnv.TIKTOK_ASSET_ACCESS_TOKEN
);

const MOCK = {
  'campaign/get': [
    { campaign_id: '1001', campaign_name: 'Holiday Sale 2026', status: 'STATUS_ACTIVE', objective_type: 'VIDEO_VIEWS', budget: 5000, budget_mode: 'BUDGET_MODE_DAY' },
    { campaign_id: '1002', campaign_name: 'Winter Retargeting', status: 'STATUS_ACTIVE', objective_type: 'CONVERSIONS', budget: 2500, budget_mode: 'BUDGET_MODE_TOTAL' },
  ],
  'adgroup/get': [
    { adgroup_id: '2001', adgroup_name: 'Video Viewers 18-24', campaign_id: '1001', status: 'STATUS_ACTIVE', optimize_goal: 'VIDEO_VIEW' },
    { adgroup_id: '2002', adgroup_name: 'Purchasers 25-34', campaign_id: '1002', status: 'STATUS_ACTIVE', optimize_goal: 'PURCHASE' },
  ],
  'ad/get': [
    { ad_id: '3001', ad_name: 'Product Demo Video', adgroup_id: '2001', campaign_id: '1001', status: 'STATUS_ACTIVE', video_id: '5001' },
    { ad_id: '3002', ad_name: 'Customer Testimonial', adgroup_id: '2002', campaign_id: '1002', status: 'STATUS_ACTIVE', video_id: '5002' },
  ],
  'audience/get': [
    { audience_id: '4001', audience_name: 'Website Visitors 30d', audience_type: 'CUSTOM', status: 'STATUS_ACTIVE' },
    { audience_id: '4002', audience_name: 'Lookalike 1%', audience_type: 'LOOKALIKE', status: 'STATUS_ACTIVE' },
  ],
  'report/integrated/get': [
    { campaign_id: '1001', spend: '1250.50', impressions: '125000', clicks: '3750', ctr: '3.00', cpc: '0.33', conversions: '42' },
    { campaign_id: '1002', spend: '840.00', impressions: '88000', clicks: '2200', ctr: '2.50', cpc: '0.38', conversions: '28' },
  ],
};

function mockFetch(url, options) {
  const parsed = new URL(url);
  const host = parsed.hostname;

  if (LIVE_TIKTOK && (host === 'open.tiktokapis.com' || host === 'business-api.tiktok.com')) {
    return fetch(url, options);
  }

  // --- Supabase MCP endpoint
  if (host === 'mcp.supabase.com') {
    const body = JSON.parse(options?.body ?? '{}');
    const tool = body.params?.name;
    let content;
    if (tool === 'list_tables') {
      content = [{ type: 'text', text: JSON.stringify({ tables: [{ schema: 'public', name: 'tiktok_campaigns', columns: [{ name: 'campaign_id', type: 'text' }, { name: 'campaign_name', type: 'text' }, { name: 'status', type: 'text' }, { name: 'budget', type: 'numeric' }] }, { schema: 'public', name: 'tiktok_ads', columns: [] }] }) }];
    } else if (tool === 'list_extensions') {
      content = [{ type: 'text', text: JSON.stringify({ extensions: [{ name: 'pgcrypto', version: '1.1' }] }) }];
    } else {
      content = [{ type: 'text', text: JSON.stringify({ migrations: [] }) }];
    }
    return Promise.resolve(new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content } }),
      { status: 200, headers: { 'content-type': 'application/json' } }));
  }

  // --- Lark Base API
  if (host === 'open.larksuite.com') {
    if (options?.headers?.Authorization !== `Bearer ${LARK_BEARER}`) {
      return Promise.resolve(new Response(JSON.stringify({ code: 99991663, msg: 'Invalid access token' }),
        { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    const path = parsed.pathname;
    if (path.endsWith('/fields')) {
      return Promise.resolve(new Response(JSON.stringify({
        code: 0, msg: 'success', data: { items: [
          { field_id: 'fld_campaign', field_name: 'campaign_id', type: 1 },
          { field_id: 'fld_name', field_name: 'campaign_name', type: 1 },
          { field_id: 'fld_status', field_name: 'status', type: 1 },
        ], has_more: false, page_token: '' },
      }), { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    if (path.endsWith('/records/search')) {
      return Promise.resolve(new Response(JSON.stringify({
        code: 0, msg: 'success', data: { items: [
          { record_id: 'rec1', fields: { campaign_id: [{ type: 'text', text: '1001' }], campaign_name: [{ type: 'text', text: 'Holiday Sale 2026' }], status: [{ type: 'text', text: 'STATUS_ACTIVE' }] } },
          { record_id: 'rec2', fields: { campaign_id: [{ type: 'text', text: '1002' }], campaign_name: [{ type: 'text', text: 'Winter Retargeting' }], status: [{ type: 'text', text: 'STATUS_ACTIVE' }] } },
        ], has_more: false, total: 2 },
      }), { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    return Promise.resolve(new Response(JSON.stringify({ code: 0, msg: 'success', data: {} }),
      { status: 200, headers: { 'content-type': 'application/json' } }));
  }

  // --- TikTok Commercial Content API (Ad Library)
  if (host === 'open.tiktokapis.com') {
    if (options?.headers?.Authorization !== `Bearer ${ADLIB_BEARER}`) {
      return Promise.resolve(new Response(JSON.stringify({ error: { code: 'access_token_invalid', message: 'Invalid bearer token', http_status_code: 401 } }),
        { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    const body = JSON.parse(options?.body ?? '{}');
    const adId = String(body.ad_id ?? '0');
    const media = {
      '3001': { url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', cover: 'https://placehold.co/720x1280/312e81/ffffff.png?text=Product+Demo+Video', title: 'Product Demo Video' },
      '3002': { url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', cover: 'https://placehold.co/720x1280/9d174d/ffffff.png?text=Customer+Testimonial', title: 'Customer Testimonial' },
    }[adId] ?? null;
    return Promise.resolve(new Response(JSON.stringify({
      data: { ad: media ? { id: Number(adId), title: media.title, videos: [{ url: media.url }], image_urls: [media.cover] } : { id: Number(adId) } },
      error: { code: 'ok', http_status_code: 200, log_id: `adlib-${adId}`, message: '' },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }

  // --- TikTok Marketing API
  if (url === TIKTOK_ADS_TOKEN_URL) {
    return Promise.resolve(new Response(JSON.stringify({
      code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  const advertiserId = parsed.searchParams.get('advertiser_id');
  if (advertiserId !== ADVERTISER_ID) {
    return Promise.resolve(new Response(JSON.stringify({
      code: 40003, message: 'advertiser_id mismatch', request_id: 'err-scope',
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  if (options?.headers?.Authorization !== `Bearer ${ACCESS_TOKEN}`) {
    return Promise.resolve(new Response(JSON.stringify({
      code: 40001, message: 'Invalid access token', request_id: 'err-auth',
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  const path = parsed.pathname;
  if (path.endsWith('/file/video/ad/info/')) {
    if (options?.headers?.['Access-Token'] !== ASSET_BEARER) {
      return Promise.resolve(new Response(JSON.stringify({ code: 40001, message: 'Invalid access token' }),
        { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    const ids = JSON.parse(parsed.searchParams.get('video_ids') ?? '[]');
    const list = ids.map(id => ({
      video_id: String(id),
      preview_url: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
      video_cover_url: `https://placehold.co/720x1280/0f172a/ffffff.png?text=Asset+${id}`,
    }));
    return Promise.resolve(new Response(JSON.stringify({
      code: 0, message: 'OK', data: { list, page_info: { page: 1, page_size: list.length, total_number: list.length } },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
  }
  let list = [];
  if (path.endsWith('/campaign/get/')) list = MOCK['campaign/get'];
  else if (path.endsWith('/adgroup/get/')) list = MOCK['adgroup/get'];
  else if (path.endsWith('/ad/get/')) list = MOCK['ad/get'];
  else if (path.endsWith('/dmp/custom_audience/get/')) list = MOCK['audience/get'];
  else if (path.endsWith('/report/integrated/get/')) list = MOCK['report/integrated/get'];
  const body = path.endsWith('/report/integrated/get/')
    ? { list, page: 1, page_size: 20, total_count: list.length }
    : { list, page_info: { page: 1, page_size: 20, total_number: list.length } };
  return Promise.resolve(new Response(JSON.stringify({
    code: 0, message: 'OK', request_id: `live-${Date.now()}`, data: body,
  }), { status: 200, headers: { 'content-type': 'application/json' } }));
}

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const revisionHeaders = previewRevisionHeaders(rootDir);

const { handler: gatewayHandler } = await createGatewayHandler({
  dev: true,
  anonymousLoopback: true,
  designCatalogUrl: 'http://127.0.0.1:4180/',
  selectionTargetAttribute: SELECTION_TARGET_ATTRIBUTE,
  extraHeaders: revisionHeaders,
  revision: revisionHeaders['X-Agentic-Dev-Revision'] ?? null,
  mcpOptions: {
    enableTier2: true,
    env: {
      TIKTOK_ADS_APP_ID: APP_ID,
      TIKTOK_ADS_APP_SECRET: APP_SECRET,
      TIKTOK_ADS_ADVERTISER_ID: ADVERTISER_ID,
    },
    hostedMcpBindings: [
      {
        provider: 'tiktok-ads',
        advertiserId: ADVERTISER_ID,
        reserve: async (effect) => ({
          effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
          expiresAt: Date.now() + 30_000, appId: APP_ID, appSecret: APP_SECRET,
        }),
      },
      {
        provider: 'tiktok-adlib',
        reserve: async (effect) => ({
          effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
          expiresAt: Date.now() + 30_000, bearerToken: ADLIB_BEARER,
        }),
      },
      {
        provider: 'tiktok-asset',
        advertiserId: ADVERTISER_ID,
        reserve: async (effect) => ({
          effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
          expiresAt: Date.now() + 30_000, bearerToken: ASSET_BEARER,
        }),
      },
      {
        provider: 'self-hosted-mcp',
        endpoint: SUPABASE_MCP_ENDPOINT.href,
        tools: ['list_tables'],
        readOnly: true,
        reserve: async (effect) => ({
          effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
          expiresAt: Date.now() + 30_000, bearerToken: 'supabase_test_bearer_token',
        }),
      },
    ],
    fetchImpl: mockFetch,
  },
});

// Lark Base client (not exposed as MCP tool; invoked directly as downstream sink)
const larkClient = createLarkBaseClient({
  sourceId: LARK_SOURCE_ID,
  baseToken: LARK_BASE_TOKEN,
  tableId: LARK_TABLE_ID,
  viewId: LARK_VIEW_ID,
  identity: 'user',
  principalId: 'tiktok-feed-sync',
  fieldIds: ['fld_campaign', 'fld_name', 'fld_status'],
  reserve: async (effect) => ({
    effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
    expiresAt: Date.now() + 30_000, bearerToken: LARK_BEARER,
  }),
}, { fetchImpl: mockFetch });

const port = parseListenPort(process.env.PORT || '4178');
const host = '127.0.0.1';
const server = createServer(async (req, res) => {
  // Pipeline verification: TikTok feed → Lark Base → Supabase
  if (req.url === '/api/pipeline' && req.method === 'GET') {
    const callMcp = async (name, args) => {
      const r = await fetch(`http://${host}:${port}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const txt = await r.text();
      const m = txt.match(/\{.*\}/s);
      const j = JSON.parse(m ? m[0] : txt);
      return j.result?.content?.[0]?.text ? JSON.parse(j.result.content[0].text) : (j.error || j);
    };
    try {
      const tiktok = await callMcp('gateway.tiktok_ads.call_readonly',
        { tool: 'campaign/get', arguments: {} });
      const lark = await larkClient.read();
      const supabase = await callMcp('gateway.hosted_mcp.call_readonly',
        { provider: 'self-hosted-mcp', tool: 'list_tables', arguments: {} });
      const supabaseReply = JSON.parse(supabase.reply?.content?.[0]?.text ?? '{}');
      const result = {
        tiktok: { code: tiktok.code, count: tiktok.list?.length, firstCampaign: tiktok.list?.[0]?.campaign_name },
        larkBase: { rowCount: lark.rowCount, source: lark.source, firstRow: lark.rows?.[0]?.id },
        supabase: { tableCount: supabaseReply.tables?.length, firstTable: supabaseReply.tables?.[0]?.name },
        compatibility: {
          tiktokHasCampaignId: tiktok.list?.[0] && 'campaign_id' in tiktok.list[0],
          larkHasCampaignField: lark.rows?.[0] && Object.keys(lark.rows[0]).some(k => k.includes('campaign')),
          supabaseHasCampaignsTable: supabaseReply.tables?.some(t => t.name === 'tiktok_campaigns'),
        },
      };
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(result, null, 2));
    } catch (e) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  return gatewayHandler(req, res);
});
server.listen(port, host, () => {
  console.log(`TikTok → Lark Base → Supabase E2E verify via real gateway UI: http://${host}:${port}/`);
  console.log(`  Pipeline: http://${host}:${port}/api/pipeline`);
  console.log(`  MCP endpoint: http://${host}:${port}/mcp`);
  console.log(`  TikTok mode: ${LIVE_TIKTOK ? 'live credentials' : 'mock credentials'}`);
  if (liveEnv.path) console.log(`  TikTok env file: ${liveEnv.path}`);
});
