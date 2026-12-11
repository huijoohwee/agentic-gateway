import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIKTOK_ADLIB_PROVIDER, TIKTOK_ADLIB_BASE_URL, tiktokAdlibTools,
  describeTiktokAdlibTool, buildTiktokAdlibRequest, projectTiktokAdlibResponse, callTiktokAdlibReadonly,
} from 'agentic-gateway/connectors/tiktok-adlib';
import {
  TIKTOK_ASSET_PROVIDER, TIKTOK_ASSET_BASE_URL, tiktokAssetTools,
  describeTiktokAssetTool, buildTiktokAssetRequest, projectTiktokAssetResponse, callTiktokAssetReadonly,
} from 'agentic-gateway/connectors/tiktok-asset';
import { createHostedMcpGateway } from 'agentic-gateway/provider-profiles';

const ADVERTISER_ID = '1234567890123456';
const BEARER = 'test_bearer';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

test('tiktok ad library connector builds offline requests and projects media URLs', async () => {
  assert.deepEqual(tiktokAdlibTools, ['ad/query', 'ad/detail']);
  assert.equal(describeTiktokAdlibTool('ad/query').path, 'ad/query/');
  const query = buildTiktokAdlibRequest('ad/query', {
    fields: ['ad.id', 'ad.videos', 'ad.image_urls'],
    filters: { ad_type: 'VIDEO' },
  });
  assert.equal(query.provider, TIKTOK_ADLIB_PROVIDER);
  assert.equal(query.method, 'POST');
  assert.equal(new URL(query.url).origin + new URL(query.url).pathname, `${new URL(TIKTOK_ADLIB_BASE_URL).origin}/v2/research/adlib/ad/query/`);
  assert.match(new URL(query.url).searchParams.get('fields'), /ad\.videos/);

  const detail = projectTiktokAdlibResponse('ad/detail', {
    data: { ad: { id: 1, videos: [{ url: 'https://cdn.example/reel.mp4' }], image_urls: ['https://cdn.example/poster.jpg'] } },
    error: { code: 'ok', http_status_code: 200, log_id: 'log-1', message: '' },
  });
  assert.equal(detail.list[0].videos[0].url, 'https://cdn.example/reel.mp4');

  const result = await callTiktokAdlibReadonly({
    tool: 'ad/query',
    arguments: { fields: ['ad.id', 'ad.videos'], filters: { ad_type: 'VIDEO' } },
    bearerToken: BEARER,
    fetchImpl: async (url, options) => {
      assert.equal(options.headers.Authorization, `Bearer ${BEARER}`);
      assert.equal(url.includes('/ad/query/'), true);
      return jsonResponse({
        data: { ads: [{ ad: { id: 1, videos: [{ url: 'https://cdn.example/reel.mp4' }] } }], search_id: 's1' },
        error: { code: 'ok', http_status_code: 200, log_id: 'log-2', message: '' },
      });
    },
  });
  assert.equal(result.list[0].videos[0].url, 'https://cdn.example/reel.mp4');
});

test('tiktok asset connector builds advertiser-scoped requests and projects preview URLs', async () => {
  assert.deepEqual(tiktokAssetTools, ['video/search', 'video/info']);
  assert.equal(describeTiktokAssetTool('video/search').path, 'file/video/ad/search/');
  const search = buildTiktokAssetRequest('video/search', {
    video_ids: ['100', '200'],
    page: 1,
    page_size: 20,
  }, { advertiserId: ADVERTISER_ID });
  assert.equal(search.provider, TIKTOK_ASSET_PROVIDER);
  assert.equal(search.advertiserId, ADVERTISER_ID);
  assert.equal(search.method, 'GET');
  const url = new URL(search.url);
  assert.equal(url.origin + url.pathname, `${new URL(TIKTOK_ASSET_BASE_URL).origin}/open_api/v1.3/file/video/ad/search/`);
  assert.equal(url.searchParams.get('advertiser_id'), ADVERTISER_ID);

  const projected = projectTiktokAssetResponse('video/search', {
    code: 0,
    message: 'OK',
    data: {
      page_info: { total_number: 1, page: 1, page_size: 20, total_page: 1 },
      list: [{ video_id: '100', preview_url: 'https://cdn.example/preview.mp4', video_cover_url: 'https://cdn.example/cover.jpg' }],
    },
  });
  assert.equal(projected.list[0].preview_url, 'https://cdn.example/preview.mp4');

  const result = await callTiktokAssetReadonly({
    tool: 'video/info',
    arguments: { video_ids: ['100'] },
    advertiserId: ADVERTISER_ID,
    bearerToken: BEARER,
    fetchImpl: async (requestUrl, options) => {
      assert.equal(options.headers['Access-Token'], BEARER);
      assert.equal(requestUrl.includes('/file/video/ad/info/'), true);
      return jsonResponse({
        code: 0,
        message: 'OK',
        data: { list: [{ video_id: '100', preview_url: 'https://cdn.example/preview.mp4' }] },
      });
    },
  });
  assert.equal(result.list[0].preview_url, 'https://cdn.example/preview.mp4');
});

test('hosted MCP gateway routes tiktok media providers through $0 reservations', async () => {
  const effects = [];
  const gateway = await createHostedMcpGateway([
    {
      provider: TIKTOK_ADLIB_PROVIDER,
      reserve: async effect => {
        effects.push(effect);
        return { effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 30_000, bearerToken: BEARER };
      },
    },
    {
      provider: TIKTOK_ASSET_PROVIDER,
      advertiserId: ADVERTISER_ID,
      reserve: async effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 30_000, bearerToken: BEARER }),
    },
  ], {
    fetchImpl: async (requestUrl) => {
      if (requestUrl.includes('/ad/detail/')) {
        return jsonResponse({ data: { ad: { id: 1, videos: [{ url: 'https://cdn.example/reel.mp4' }] } }, error: { code: 'ok', http_status_code: 200, log_id: 'log-x', message: '' } });
      }
      return jsonResponse({ code: 0, message: 'OK', data: { list: [{ preview_url: 'https://cdn.example/preview.mp4' }] } });
    },
  });

  const publicResult = await gateway.callTool({ provider: TIKTOK_ADLIB_PROVIDER, tool: 'ad/detail', arguments: { fields: ['ad.id', 'ad.videos'], ad_id: '123' } });
  assert.equal(publicResult.list[0].videos[0].url, 'https://cdn.example/reel.mp4');
  const assetResult = await gateway.callTool({ provider: TIKTOK_ASSET_PROVIDER, tool: 'video/info', arguments: { video_ids: ['100'] } });
  assert.equal(assetResult.list[0].preview_url, 'https://cdn.example/preview.mp4');
  assert.equal(effects[0].provider, TIKTOK_ADLIB_PROVIDER);
});
