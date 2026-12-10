import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIKTOK_ADS_PROVIDER, TIKTOK_ADS_API_VERSION, TIKTOK_ADS_BASE_URL, TIKTOK_ADS_TOKEN_URL,
  tiktokAdsTools, describeTiktokAdsTool, admitTiktokAdsTool, buildTiktokAdsRequest,
  projectTiktokAdsResponse, acquireTiktokAdsToken, callTiktokAdsReadonly,
  clearTiktokAdsTokenCache, tiktokAdsMcpDescriptor,
} from 'agentic-gateway/connectors/tiktok-ads';
import { createHostedMcpGateway } from 'agentic-gateway/provider-profiles';

const ADVERTISER_ID = '1234567890123456';
const APP_ID = 'test_app_id';
const APP_SECRET = 'test_app_secret';
const ACCESS_TOKEN = 'test_access_token';

function mockFetch(responses) {
  let index = 0;
  return async (url, options) => {
    const entry = responses[index++] ?? responses[responses.length - 1];
    if (typeof entry === 'function') return entry(url, options);
    return entry;
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('tool catalog, constants and MCP descriptor are frozen and read-only', () => {
  assert.equal(TIKTOK_ADS_PROVIDER, 'tiktok-ads');
  assert.equal(TIKTOK_ADS_API_VERSION, 'v1.3');
  assert.equal(TIKTOK_ADS_BASE_URL, 'https://business-api.tiktok.com/open_api/v1.3/');
  assert.equal(TIKTOK_ADS_TOKEN_URL, 'https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/');
  assert.deepEqual(tiktokAdsTools, [
    'campaign/get', 'adgroup/get', 'ad/get', 'audience/get', 'report/integrated/get',
  ]);
  for (const name of tiktokAdsTools) {
    const entry = describeTiktokAdsTool(name);
    assert.equal(entry.annotations.readOnlyHint, true);
    assert.equal(entry.annotations.destructiveHint, false);
    assert.equal(entry.annotations.idempotentHint, true);
  }
  assert.throws(() => describeTiktokAdsTool('campaign/create'), { code: 'TIKTOK_UNSUPPORTED_TOOL' });
  assert.equal(Object.isFrozen(tiktokAdsMcpDescriptor), true);
  assert.equal(tiktokAdsMcpDescriptor.transport, 'mcp-server');
  assert.deepEqual(tiktokAdsMcpDescriptor.authModes, ['oauth-client-credentials']);
});

test('admitTiktokAdsTool injects host-pinned advertiser_id and rejects conflicts', () => {
  // Host-pinned advertiser_id is authoritative.
  const admitted = admitTiktokAdsTool('campaign/get', { filtering: [{ field: 'status', operator: 'EQUALS', value: 'STATUS_ACTIVE' }] }, { advertiserId: ADVERTISER_ID });
  assert.equal(admitted.advertiserId, ADVERTISER_ID);
  assert.equal(admitted.tool, 'campaign/get');

  // Caller-supplied advertiser_id matching host is accepted.
  const matching = admitTiktokAdsTool('campaign/get', { advertiser_id: ADVERTISER_ID }, { advertiserId: ADVERTISER_ID });
  assert.equal(matching.advertiserId, ADVERTISER_ID);

  // Caller-supplied advertiser_id without host pin is accepted.
  const callerOnly = admitTiktokAdsTool('campaign/get', { advertiser_id: ADVERTISER_ID });
  assert.equal(callerOnly.advertiserId, ADVERTISER_ID);

  // Conflict between host-pinned and caller-supplied is rejected.
  assert.throws(() => admitTiktokAdsTool('campaign/get', { advertiser_id: '999' }, { advertiserId: ADVERTISER_ID }), {
    code: 'TIKTOK_ADVERTISER_SCOPE_CONFLICT',
  });

  // Missing advertiser_id entirely is rejected.
  assert.throws(() => admitTiktokAdsTool('campaign/get', {}), { code: 'TIKTOK_ADVERTISER_ID_REQUIRED' });
});

test('admitTiktokAdsTool validates tool-specific arguments', () => {
  // campaign/get accepts filtering, fields, page, page_size.
  const campaign = admitTiktokAdsTool('campaign/get', {
    advertiser_id: ADVERTISER_ID,
    filtering: [{ field: 'campaign_ids', operator: 'IN', value: ['1', '2'] }],
    fields: ['campaign_id', 'campaign_name', 'status'],
    page: 2,
    page_size: 50,
  });
  assert.equal(campaign.arguments.page, 2);
  assert.equal(campaign.arguments.page_size, 50);
  assert.match(campaign.arguments.filtering, /campaign_ids/);
  assert.match(campaign.arguments.fields, /campaign_name/);

  // Disallowed field is rejected.
  assert.throws(() => admitTiktokAdsTool('campaign/get', {
    advertiser_id: ADVERTISER_ID,
    fields: ['secret_internal_field'],
  }), { code: 'TIKTOK_INVALID_FIELDS' });

  // Disallowed filter key is rejected.
  assert.throws(() => admitTiktokAdsTool('campaign/get', {
    advertiser_id: ADVERTISER_ID,
    filtering: [{ field: 'hack', operator: 'EQUALS', value: 'x' }],
  }), { code: 'TIKTOK_INVALID_FILTER' });

  // report/integrated/get requires metrics.
  assert.throws(() => admitTiktokAdsTool('report/integrated/get', { advertiser_id: ADVERTISER_ID }), {
    code: 'TIKTOK_METRICS_REQUIRED',
  });

  // report/integrated/get with valid metrics.
  const report = admitTiktokAdsTool('report/integrated/get', {
    advertiser_id: ADVERTISER_ID,
    metrics: ['spend', 'impressions', 'clicks'],
    data_level: 'AUCTION_CAMPAIGN',
    start_date: '2026-12-01',
    end_date: '2026-12-10',
  });
  assert.match(report.arguments.metrics, /spend/);
  assert.equal(report.arguments.data_level, 'AUCTION_CAMPAIGN');

  // Disallowed metric is rejected.
  assert.throws(() => admitTiktokAdsTool('report/integrated/get', {
    advertiser_id: ADVERTISER_ID,
    metrics: ['bogus_metric'],
  }), { code: 'TIKTOK_INVALID_METRICS' });

  // start_date without end_date is rejected.
  assert.throws(() => admitTiktokAdsTool('report/integrated/get', {
    advertiser_id: ADVERTISER_ID,
    metrics: ['spend'],
    start_date: '2026-12-01',
  }), { code: 'TIKTOK_INVALID_DATE' });
});

test('buildTiktokAdsRequest produces offline spec with symbolic credentials and advertiser scope', () => {
  const req = buildTiktokAdsRequest('campaign/get', {
    filtering: [{ field: 'status', operator: 'EQUALS', value: 'STATUS_ACTIVE' }],
    page: 1,
    page_size: 20,
  }, { advertiserId: ADVERTISER_ID });
  assert.equal(req.provider, 'tiktok-ads');
  assert.equal(req.method, 'GET');
  assert.equal(req.advertiserId, ADVERTISER_ID);
  assert.equal(req.credential, 'oauth-bearer');
  const url = new URL(req.url);
  assert.equal(url.origin, 'https://business-api.tiktok.com');
  assert.equal(url.pathname, '/open_api/v1.3/campaign/get/');
  assert.equal(url.searchParams.get('advertiser_id'), ADVERTISER_ID);
  assert.equal(url.searchParams.get('page'), '1');
  assert.equal(url.searchParams.get('page_size'), '20');
  // Credential is symbolic, never embedded.
  assert.equal(req.headers.Authorization.env, 'TIKTOK_ADS_ACCESS_TOKEN');
  assert.equal(req.headers.Authorization.scheme, 'Bearer');
});

test('projectTiktokAdsResponse projects envelope, pagination and report list', () => {
  // campaign/get envelope with page_info.
  const campaign = projectTiktokAdsResponse('campaign/get', {
    code: 0,
    message: 'OK',
    request_id: 'req-123',
    data: {
      list: [{ campaign_id: '1', campaign_name: 'Test' }],
      page_info: { page: 1, page_size: 20, total_number: 1 },
    },
  });
  assert.equal(campaign.code, 0);
  assert.equal(campaign.requestId, 'req-123');
  assert.equal(campaign.totalCount, 1);
  assert.equal(campaign.list.length, 1);

  // report/integrated/get envelope.
  const report = projectTiktokAdsResponse('report/integrated/get', {
    code: 0,
    message: 'OK',
    data: {
      list: [{ campaign_id: '1', spend: '100.00', impressions: '1000' }],
      page: 1,
      page_size: 20,
      total_count: 1,
    },
  });
  assert.equal(report.totalCount, 1);
  assert.equal(report.list[0].spend, '100.00');

  // Non-zero code surfaces as upstream error.
  assert.throws(() => projectTiktokAdsResponse('campaign/get', {
    code: 40001,
    message: 'Invalid access token',
  }), { code: 'TIKTOK_UPSTREAM_ERROR' });

  // String payload is parsed.
  const fromString = projectTiktokAdsResponse('campaign/get', JSON.stringify({
    code: 0, message: 'OK', data: { list: [], page_info: { page: 1, page_size: 20, total_number: 0 } },
  }));
  assert.equal(fromString.totalCount, 0);
});

test('acquireTiktokAdsToken exchanges client credentials and caches in memory', async () => {
  clearTiktokAdsTokenCache();
  let tokenCalls = 0;
  const fetchImpl = mockFetch([
    (url) => {
      tokenCalls++;
      assert.equal(url, TIKTOK_ADS_TOKEN_URL);
      return jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } });
    },
  ]);

  const token1 = await acquireTiktokAdsToken({ appId: APP_ID, appSecret: APP_SECRET, fetchImpl });
  assert.equal(token1, ACCESS_TOKEN);
  assert.equal(tokenCalls, 1);

  // Second call hits the cache; no network.
  const token2 = await acquireTiktokAdsToken({ appId: APP_ID, appSecret: APP_SECRET, fetchImpl });
  assert.equal(token2, ACCESS_TOKEN);
  assert.equal(tokenCalls, 1);

  // Missing credentials are rejected.
  await assert.rejects(acquireTiktokAdsToken({ fetchImpl }), { code: 'TIKTOK_APP_ID_REQUIRED' });

  // Non-zero token code surfaces.
  clearTiktokAdsTokenCache();
  const badFetch = mockFetch([jsonResponse({ code: 40001, message: 'invalid' })]);
  await assert.rejects(acquireTiktokAdsToken({ appId: APP_ID, appSecret: APP_SECRET, fetchImpl: badFetch }), {
    code: 'TIKTOK_TOKEN_UPSTREAM_ERROR',
  });
});

test('callTiktokAdsReadonly acquires token, injects advertiser scope and projects response', async () => {
  clearTiktokAdsTokenCache();
  let apiCalls = 0;
  const fetchImpl = mockFetch([
    // Token call.
    () => jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } }),
    // Business API call.
    (url, options) => {
      apiCalls++;
      assert.equal(options.headers.Authorization, `Bearer ${ACCESS_TOKEN}`);
      const parsed = new URL(url);
      assert.equal(parsed.searchParams.get('advertiser_id'), ADVERTISER_ID);
      return jsonResponse({
        code: 0,
        message: 'OK',
        request_id: 'req-abc',
        data: {
          list: [{ campaign_id: '100', campaign_name: 'Holiday Sale', status: 'STATUS_ACTIVE' }],
          page_info: { page: 1, page_size: 20, total_number: 1 },
        },
      });
    },
  ]);

  const result = await callTiktokAdsReadonly({
    tool: 'campaign/get',
    arguments: { page: 1, page_size: 20 },
    advertiserId: ADVERTISER_ID,
    appId: APP_ID,
    appSecret: APP_SECRET,
    fetchImpl,
  });
  assert.equal(result.provider, 'tiktok-ads');
  assert.equal(result.tool, 'campaign/get');
  assert.equal(result.requestId, 'req-abc');
  assert.equal(result.totalCount, 1);
  assert.equal(result.list[0].campaign_name, 'Holiday Sale');
  assert.equal(apiCalls, 1);
});

test('callTiktokAdsReadonly rejects non-2xx HTTP and propagates cancellation', async () => {
  clearTiktokAdsTokenCache();
  const fetchImpl = mockFetch([
    () => jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } }),
    () => new Response('{}', { status: 403 }),
  ]);
  await assert.rejects(callTiktokAdsReadonly({
    tool: 'campaign/get',
    arguments: {},
    advertiserId: ADVERTISER_ID,
    appId: APP_ID,
    appSecret: APP_SECRET,
    fetchImpl,
  }), { code: 'TIKTOK_UPSTREAM_HTTP_ERROR' });

  // Aborted signal is honored before the network call.
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(callTiktokAdsReadonly({
    tool: 'campaign/get',
    arguments: {},
    advertiserId: ADVERTISER_ID,
    appId: APP_ID,
    appSecret: APP_SECRET,
    fetchImpl: async () => { throw new Error('should not fetch'); },
    signal: controller.signal,
  }));
});

test('hosted MCP gateway binds tiktok-ads and routes through the REST connector', async () => {
  clearTiktokAdsTokenCache();
  const fetchImpl = mockFetch([
    () => jsonResponse({ code: 0, message: 'OK', data: { access_token: ACCESS_TOKEN } }),
    () => jsonResponse({
      code: 0, message: 'OK', request_id: 'req-hosted',
      data: { list: [{ ad_id: '200', ad_name: 'Video Ad' }], page_info: { page: 1, page_size: 20, total_number: 1 } },
    }),
  ]);

  const gateway = await createHostedMcpGateway([{
    provider: 'tiktok-ads',
    advertiserId: ADVERTISER_ID,
    reserve: async (effect) => {
      assert.equal(effect.provider, 'tiktok-ads');
      assert.equal(effect.scope, ADVERTISER_ID);
      return {
        effect,
        freeTier: true,
        providerHardCapUsd: 0,
        reservedCalls: 1,
        expiresAt: Date.now() + 30_000,
        appId: APP_ID,
        appSecret: APP_SECRET,
      };
    },
  }], { fetchImpl });

  const result = await gateway.callTool({
    provider: 'tiktok-ads',
    tool: 'ad/get',
    arguments: { page: 1, page_size: 20 },
  });
  assert.equal(result.provider, 'tiktok-ads');
  assert.equal(result.tool, 'ad/get');
  assert.equal(result.list[0].ad_name, 'Video Ad');
});

test('hosted MCP gateway enforces $0 reservation for tiktok-ads', async () => {
  clearTiktokAdsTokenCache();
  const gateway = await createHostedMcpGateway([{
    provider: 'tiktok-ads',
    advertiserId: ADVERTISER_ID,
    reserve: async (effect) => ({
      effect,
      freeTier: false, // violates $0 cap
      providerHardCapUsd: 0,
      reservedCalls: 1,
      expiresAt: Date.now() + 30_000,
      appId: APP_ID,
      appSecret: APP_SECRET,
    }),
  }], { fetchImpl: async () => { throw new Error('should not fetch'); } });

  await assert.rejects(gateway.callTool({
    provider: 'tiktok-ads',
    tool: 'campaign/get',
    arguments: {},
  }), { message: /MCP_ZERO_COST_RESERVATION_REQUIRED/ });
});

test('hosted MCP gateway rejects mutating tiktok-ads tools', async () => {
  clearTiktokAdsTokenCache();
  const gateway = await createHostedMcpGateway([{
    provider: 'tiktok-ads',
    advertiserId: ADVERTISER_ID,
    reserve: async () => { throw new Error('must not reserve'); },
  }], { fetchImpl: async () => { throw new Error('must not fetch'); } });

  await assert.rejects(gateway.callTool({
    provider: 'tiktok-ads',
    tool: 'campaign/create',
    arguments: {},
  }), { message: /MCP_UNSUPPORTED_TOOL/ });
});
