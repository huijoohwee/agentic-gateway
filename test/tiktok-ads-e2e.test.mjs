// E2E full integration tests for the TikTok for Business connector.
//
// Exercises every public surface through the gateway MCP server (default transport):
//   Tier 1 (offline):  gateway.tiktok_ads.describe_tool, gateway.tiktok_ads.build_request
//   Tier 2 (network):  gateway.tiktok_ads.call_readonly (env credentials)
//   Tier 2 (hosted):   gateway.hosted_mcp.call_readonly provider=tiktok-ads ($0 reservation)
//   Security:          no credential leakage in schemas, missing creds rejected,
//                      mutating tools absent, advertiser scope is host-pinned.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIKTOK_ADS_TOKEN_URL, clearTiktokAdsTokenCache,
} from 'agentic-gateway/connectors/tiktok-ads';
import { createGatewayMcpServer } from '../mcp/server.mjs';

const ADVERTISER_ID = '1234567890123456';
const APP_ID = 'test_app_id';
const APP_SECRET = 'test_app_secret';
const ACCESS_TOKEN = 'test_access_token';

const TIKTOK_TOOL_NAMES = Object.freeze([
  'gateway.tiktok_ads.describe_tool',
  'gateway.tiktok_ads.build_request',
  'gateway.tiktok_ads.call_readonly',
]);

function mockFetch(responses) {
  let index = 0;
  return async (url, options) => {
    const entry = responses[index++] ?? responses[responses.length - 1];
    return typeof entry === 'function' ? entry(url, options) : entry;
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('E2E: TikTok Ads tools are registered in the MCP server with read-only annotations', () => {
  const server = createGatewayMcpServer({ enableTier2: true });
  const tools = server.listTools();
  const byName = new Map(tools.map(t => [t.name, t]));
  for (const name of TIKTOK_TOOL_NAMES) {
    assert.ok(byName.has(name), `missing tool ${name}`);
    const t = byName.get(name);
    assert.equal(t.annotations.readOnlyHint, true, `${name} must be read-only`);
    assert.equal(t.annotations.destructiveHint, false, `${name} must not be destructive`);
    assert.equal(t.inputSchema.additionalProperties, false, `${name} must forbid extra args`);
  }
  assert.equal(byName.has('gateway.tiktok_ads.call_mutating'), false);
});

test('E2E: TikTok Ads tool schemas never expose credential or secret argument names', () => {
  const server = createGatewayMcpServer({ enableTier2: true });
  const tools = server.listTools().filter(t => t.name.startsWith('gateway.tiktok_ads'));
  const forbidden = [
    'apiKey', 'api_key', 'appSecret', 'app_secret', 'secret', 'secretKey', 'secret_key',
    'bearerToken', 'bearer_token', 'accessToken', 'access_token', 'baseUrl', 'base_url',
    'endpoint', 'token', 'password', 'credential',
  ];
  for (const tool of tools) {
    const props = Object.keys(tool.inputSchema.properties ?? {});
    for (const f of forbidden) {
      assert.equal(props.includes(f), false, `${tool.name} leaked forbidden arg "${f}"`);
    }
  }
});

test('E2E: gateway.tiktok_ads.describe_tool returns the read-only catalog', async () => {
  const server = createGatewayMcpServer();
  const all = await server.callTool('gateway.tiktok_ads.describe_tool', {});
  assert.equal(all.provider, 'tiktok-ads');
  assert.equal(all.tools.length, 5);
  for (const entry of all.tools) {
    assert.equal(entry.annotations.readOnlyHint, true);
    assert.equal(entry.method, 'GET');
  }
  const one = await server.callTool('gateway.tiktok_ads.describe_tool', { tool: 'campaign/get' });
  assert.equal(one.tool.tool, 'campaign/get');
  assert.equal(one.tool.path, 'campaign/get/');
});

test('E2E: gateway.tiktok_ads.build_request builds offline spec with symbolic credentials', async () => {
  const server = createGatewayMcpServer();
  const result = await server.callTool('gateway.tiktok_ads.build_request', {
    tool: 'campaign/get',
    arguments: { advertiser_id: ADVERTISER_ID, page: 1, page_size: 20 },
  });
  assert.equal(result.networkDispatched, false);
  const req = result.request;
  assert.equal(req.provider, 'tiktok-ads');
  assert.equal(req.method, 'GET');
  assert.equal(req.advertiserId, ADVERTISER_ID);
  assert.equal(req.credential, 'oauth-bearer');
  assert.equal(req.headers.Authorization.env, 'TIKTOK_ADS_ACCESS_TOKEN');
  assert.equal(req.headers.Authorization.scheme, 'Bearer');
  const url = new URL(req.url);
  assert.equal(url.origin, 'https://business-api.tiktok.com');
  assert.equal(url.searchParams.get('advertiser_id'), ADVERTISER_ID);
});

test('E2E: gateway.tiktok_ads.build_request requires advertiser_id', async () => {
  const server = createGatewayMcpServer();
  await assert.rejects(server.callTool('gateway.tiktok_ads.build_request', {
    tool: 'campaign/get', arguments: {},
  }), { code: 'TIKTOK_ADVERTISER_ID_REQUIRED' });
});

test('E2E: gateway.tiktok_ads.call_readonly acquires token, calls API, projects response', async () => {
  clearTiktokAdsTokenCache();
  let tokenFetches = 0;
  let apiFetches = 0;
  const fetchImpl = mockFetch([
    (url) => {
      tokenFetches++;
      assert.equal(url, TIKTOK_ADS_TOKEN_URL);
      return jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } });
    },
    (url, options) => {
      apiFetches++;
      assert.equal(options.headers.Authorization, `Bearer ${ACCESS_TOKEN}`);
      const parsed = new URL(url);
      assert.equal(parsed.searchParams.get('advertiser_id'), ADVERTISER_ID);
      assert.equal(parsed.pathname, '/open_api/v1.3/report/integrated/get/');
      return jsonResponse({
        code: 0, message: 'OK', request_id: 'e2e-req-1',
        data: {
          list: [{ campaign_id: '1', spend: '125.50', impressions: '5000' }],
          page: 1, page_size: 20, total_count: 1,
        },
      });
    },
  ]);

  const server = createGatewayMcpServer({
    enableTier2: true,
    env: { TIKTOK_ADS_APP_ID: APP_ID, TIKTOK_ADS_APP_SECRET: APP_SECRET, TIKTOK_ADS_ADVERTISER_ID: ADVERTISER_ID },
    fetchImpl,
  });

  const result = await server.callTool('gateway.tiktok_ads.call_readonly', {
    tool: 'report/integrated/get',
    arguments: { metrics: ['spend', 'impressions'], data_level: 'AUCTION_CAMPAIGN' },
  });
  assert.equal(result.provider, 'tiktok-ads');
  assert.equal(result.tool, 'report/integrated/get');
  assert.equal(result.requestId, 'e2e-req-1');
  assert.equal(result.totalCount, 1);
  assert.equal(result.list[0].spend, '125.50');
  assert.equal(tokenFetches, 1);
  assert.equal(apiFetches, 1);
});

test('E2E: gateway.tiktok_ads.call_readonly rejects when env credentials are absent', async () => {
  clearTiktokAdsTokenCache();
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {},
    fetchImpl: async () => { throw new Error('must not fetch'); },
  });
  await assert.rejects(server.callTool('gateway.tiktok_ads.call_readonly', {
    tool: 'campaign/get', arguments: {},
  }), { code: 'TIKTOK_ADS_CREDENTIALS_REQUIRED' });
});

test('E2E: gateway.tiktok_ads.call_readonly pins host advertiser_id and rejects caller conflicts', async () => {
  clearTiktokAdsTokenCache();
  let seenAdvertiser = null;
  const fetchImpl = mockFetch([
    () => jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } }),
    (url) => {
      seenAdvertiser = new URL(url).searchParams.get('advertiser_id');
      return jsonResponse({
        code: 0, message: 'OK', request_id: 'e2e-scope',
        data: { list: [], page_info: { page: 1, page_size: 20, total_number: 0 } },
      });
    },
  ]);

  const server = createGatewayMcpServer({
    enableTier2: true,
    env: { TIKTOK_ADS_APP_ID: APP_ID, TIKTOK_ADS_APP_SECRET: APP_SECRET, TIKTOK_ADS_ADVERTISER_ID: ADVERTISER_ID },
    fetchImpl,
  });

  // Host-pinned advertiser_id is used when caller supplies none.
  await server.callTool('gateway.tiktok_ads.call_readonly', { tool: 'campaign/get', arguments: {} });
  assert.equal(seenAdvertiser, ADVERTISER_ID);

  // Caller-supplied advertiser_id matching the host pin is accepted.
  seenAdvertiser = null;
  await server.callTool('gateway.tiktok_ads.call_readonly', {
    tool: 'campaign/get', arguments: { advertiser_id: ADVERTISER_ID },
  });
  assert.equal(seenAdvertiser, ADVERTISER_ID);

  // A conflicting caller-supplied advertiser_id is rejected, not silently overridden.
  await assert.rejects(server.callTool('gateway.tiktok_ads.call_readonly', {
    tool: 'campaign/get', arguments: { advertiser_id: '9999999999999999' },
  }), { code: 'TIKTOK_ADVERTISER_SCOPE_CONFLICT' });
});

test('E2E: gateway.hosted_mcp.call_readonly routes tiktok-ads through the $0-reserved gateway', async () => {
  clearTiktokAdsTokenCache();
  let reservationEffect = null;
  const fetchImpl = mockFetch([
    () => jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } }),
    () => jsonResponse({
      code: 0, message: 'OK', request_id: 'e2e-hosted',
      data: { list: [{ audience_id: 'a1', audience_name: 'Lookalike' }], page_info: { page: 1, page_size: 20, total_number: 1 } },
    }),
  ]);

  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {},
    hostedMcpBindings: [{
      provider: 'tiktok-ads',
      advertiserId: ADVERTISER_ID,
      reserve: async (effect) => {
        reservationEffect = effect;
        return {
          effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
          expiresAt: Date.now() + 30_000, appId: APP_ID, appSecret: APP_SECRET,
        };
      },
    }],
    fetchImpl,
  });

  const result = await server.callTool('gateway.hosted_mcp.call_readonly', {
    provider: 'tiktok-ads', tool: 'audience/get', arguments: { page: 1, page_size: 20 },
  });
  assert.equal(result.provider, 'tiktok-ads');
  assert.equal(result.tool, 'audience/get');
  assert.equal(result.reply.list[0].audience_name, 'Lookalike');
  assert.equal(reservationEffect.provider, 'tiktok-ads');
  assert.equal(reservationEffect.scope, ADVERTISER_ID);
});

test('E2E: gateway.hosted_mcp.call_readonly enforces $0 reservation for tiktok-ads', async () => {
  clearTiktokAdsTokenCache();
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {},
    hostedMcpBindings: [{
      provider: 'tiktok-ads',
      advertiserId: ADVERTISER_ID,
      reserve: async (effect) => ({
        effect, freeTier: false, providerHardCapUsd: 0, reservedCalls: 1,
        expiresAt: Date.now() + 30_000, appId: APP_ID, appSecret: APP_SECRET,
      }),
    }],
    fetchImpl: async () => { throw new Error('must not fetch'); },
  });

  await assert.rejects(server.callTool('gateway.hosted_mcp.call_readonly', {
    provider: 'tiktok-ads', tool: 'campaign/get', arguments: {},
  }), { message: /MCP_ZERO_COST_RESERVATION_REQUIRED/ });
});

test('E2E: mutating TikTok tools are absent from the hosted allowlist and tool enum', async () => {
  clearTiktokAdsTokenCache();
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {},
    hostedMcpBindings: [{
      provider: 'tiktok-ads',
      advertiserId: ADVERTISER_ID,
      reserve: async () => { throw new Error('must not reserve'); },
    }],
    fetchImpl: async () => { throw new Error('must not fetch'); },
  });

  await assert.rejects(server.callTool('gateway.hosted_mcp.call_readonly', {
    provider: 'tiktok-ads', tool: 'campaign/create', arguments: {},
  }));
});

test('E2E: full lifecycle — token cache avoids re-fetch across multiple Tier 2 calls', async () => {
  clearTiktokAdsTokenCache();
  let tokenFetches = 0;
  const fetchImpl = mockFetch([
    () => { tokenFetches++; return jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } }); },
    () => jsonResponse({
      code: 0, message: 'OK', request_id: 'call-1',
      data: { list: [], page_info: { page: 1, page_size: 20, total_number: 0 } },
    }),
    () => jsonResponse({
      code: 0, message: 'OK', request_id: 'call-2',
      data: { list: [], page_info: { page: 1, page_size: 20, total_number: 0 } },
    }),
  ]);

  const server = createGatewayMcpServer({
    enableTier2: true,
    env: { TIKTOK_ADS_APP_ID: APP_ID, TIKTOK_ADS_APP_SECRET: APP_SECRET, TIKTOK_ADS_ADVERTISER_ID: ADVERTISER_ID },
    fetchImpl,
  });

  await server.callTool('gateway.tiktok_ads.call_readonly', { tool: 'campaign/get', arguments: {} });
  await server.callTool('gateway.tiktok_ads.call_readonly', { tool: 'adgroup/get', arguments: {} });
  assert.equal(tokenFetches, 1);
});
