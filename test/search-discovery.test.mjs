import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMoomooSearchDiscoveryArguments,
  buildMoomooSearchDiscoveryRequest,
  describeMoomooSearchDiscovery,
  projectMoomooSearchDiscoveryResponse,
  searchDiscoveryRoutes,
} from 'agentic-gateway/connectors/moomoo-search-discovery';

const wire = value => JSON.stringify(value);
const page = (tool, inputs, value) => projectMoomooSearchDiscoveryResponse(tool, inputs, wire(value));
const community = 'quote_community_search';
const stocks = 'quote_search_hot_stocks';
const topics = 'quote_search_hot_topics';

test('search-discovery routes and requests preserve the documented transport boundaries', () => {
  assert.deepEqual(searchDiscoveryRoutes, {
    quote_community_search: 'GET /api/v1.0/quote/community-search',
    quote_search_hot_stocks: 'GET /api/v1.0/quote/search-hot-stocks',
    quote_search_hot_topics: 'GET /api/v1.0/quote/search-hot-topics',
  });
  assert.deepEqual(buildMoomooSearchDiscoveryRequest(community, {
    keyword: 'CPI & Fed', community_type: 'FEED', sort_type: 'HEAT', lang: 'en', page_size: 50,
  }), {
    method: 'GET',
    path: '/api/v1.0/quote/community-search?keyword=CPI+%26+Fed&community_type=FEED&sort_type=HEAT&lang=en&page_size=50',
  });
  assert.deepEqual(buildMoomooSearchDiscoveryRequest(stocks, { market: 'HK', count: 20 }), {
    method: 'GET', path: '/api/v1.0/quote/search-hot-stocks?market=HK&count=20',
  });
  assert.deepEqual(buildMoomooSearchDiscoveryRequest(topics, {}), {
    method: 'GET', path: '/api/v1.0/quote/search-hot-topics',
  });
  assert.deepEqual(buildMoomooSearchDiscoveryArguments(community, { keyword: 'AAPL', page_size: 5 }), {
    keyword: 'AAPL', page_size: 5,
  });
  assert.throws(() => buildMoomooSearchDiscoveryArguments(stocks, { market: 'US' }), /INVALID_MAPPING/);
  assert.throws(() => buildMoomooSearchDiscoveryArguments(topics, {}), /INVALID_MAPPING/);
});

test('search-discovery requests reject unknown, malformed and unbounded inputs', () => {
  for (const inputs of [
    {}, { keyword: '' }, { keyword: ' ' }, { keyword: 'x', page_size: 0 }, { keyword: 'x', page_size: 51 },
    { keyword: 'x', page_size: 1.5 }, { keyword: 'x', community_type: 'ALL ' }, { keyword: 'x', sort_type: 'HOT' },
    { keyword: 'x', lang: 'fr' }, { keyword: 'x', extra: true }, { keyword: 'x\u0000' }, { keyword: 'x'.repeat(201) },
  ]) assert.throws(() => buildMoomooSearchDiscoveryRequest(community, inputs), /INVALID_PARAMETER/);
  for (const inputs of [
    { market: '' }, { market: 'US.MARKET' }, { market: 'US', count: 0 }, { market: 'US', count: 51 },
    { count: 1.5 }, { extra: true },
  ]) assert.throws(() => buildMoomooSearchDiscoveryRequest(stocks, inputs), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooSearchDiscoveryRequest(topics, { count: 1 }), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooSearchDiscoveryRequest('toString', {}), /UNSUPPORTED/);
  assert.throws(() => describeMoomooSearchDiscovery('toString'), /UNSUPPORTED/);
});

test('community search preserves content fields, clocks and requested type filtering', () => {
  const item = { id: 'feed-1', community_type: 'FEED', title: 'CPI & Fed', publish_time: 1790000000123,
    url: 'https://example.invalid/feed-1', cover_image: 'https://example.invalid/cover.png' };
  assert.deepEqual(page(community, { keyword: 'CPI', page_size: 1 }, { ret_code: 0, data: { items: [item] } }).rows, [item]);
  assert.deepEqual(page(community, { keyword: 'none' }, { ret_code: 0, data: { items: [] } }).rows, []);
  assert.throws(() => page(community, { keyword: 'x', page_size: 1 }, { ret_code: 0, data: { items: [item, item] } }), /INVALID_PAGE/);
  assert.throws(() => page(community, { keyword: 'x', community_type: 'TOPIC' }, { ret_code: 0, data: { items: [item] } }), /INVALID_PAGE/);
  assert.throws(() => page(community, { keyword: 'x' }, { ret_code: 0, data: { items: [{ ...item, community_type: 'OTHER' }] } }), /INVALID_PAGE/);
  assert.throws(() => page(community, { keyword: 'x' }, { ret_code: 0, data: { items: [{ ...item, publish_time: 1.5 }] } }), /INVALID_PAGE/);
  assert.throws(() => page(community, { keyword: 'x' }, { ret_code: 0, data: { items: [item] }, pagination: { has_more: true } }), /INCOMPLETE_PAGE/);
});

test('trending stocks preserve names and source security type without inventing market-prefix equality', () => {
  const item = { code: 'HK.00700', market: 'HK', name: 'TENCENT', sc_name: '腾讯控股', tc_name: '騰訊控股', sec_type: 0 };
  assert.deepEqual(page(stocks, { market: 'HK', count: 1 }, { ret_code: 0, data: { items: [item] } }).rows, [item]);
  const textType = { ...item, sec_type: 'STOCK' };
  assert.deepEqual(page(stocks, { market: 'HK' }, { ret_code: 0, data: { items: [textType] } }).rows, [textType]);
  const numericSelector = { ...item, code: 'US.TSLA', market: 'US', name: 'TESLA' };
  assert.deepEqual(page(stocks, { market: '1' }, { ret_code: 0, data: { items: [numericSelector] } }).rows, [numericSelector]);
  assert.deepEqual(page(stocks, {}, { ret_code: 0, data: { items: [] } }).rows, []);
  assert.throws(() => page(stocks, { market: 'HK', count: 1 }, { ret_code: 0, data: { items: [item, item] } }), /INVALID_PAGE/);
  assert.throws(() => page(stocks, { market: 'HK' }, { ret_code: 0, data: { items: [{ ...item, code: 'hk.00700' }] } }), /INVALID_PAGE/);
  assert.throws(() => page(stocks, { market: 'HK' }, { ret_code: 0, data: { items: [{ ...item, code: '00700' }] } }), /INVALID_PAGE/);
  assert.throws(() => page(stocks, { market: 'HK' }, { ret_code: 0, data: { items: [{ ...item, sec_type: -1 }] } }), /INVALID_PAGE/);
});

test('trending topics preserve exact heat text and enforce a local row bound', () => {
  const item = { item_id: 'topic-1', text: 'AI chips', hot_value: '1,234.5万', url_scheme: 'moomoo://topics/1' };
  assert.deepEqual(page(topics, {}, { ret_code: 0, data: { items: [item] } }).rows, [item]);
  assert.deepEqual(page(topics, {}, { ret_code: 0, data: { items: [] } }).rows, []);
  assert.throws(() => page(topics, {}, { ret_code: 0, data: { items: [{ ...item, hot_value: 123.5 }] } }), /INVALID_PAGE/);
  assert.throws(() => page(topics, {}, { ret_code: 0, data: { items: Array.from({ length: 101 }, () => item) } }), /INVALID_PAGE/);
});

test('search-discovery provider errors map to typed refusals', () => {
  const cases = new Map([
    [-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-2, 'PROVIDER_ERROR'],
  ]);
  for (const [ret_code, code] of cases) {
    assert.throws(() => page(community, { keyword: 'x' }, { ret_code }), error => error.code === code);
    assert.throws(() => page(stocks, {}, { ret_code }), error => error.code === code);
    assert.throws(() => page(topics, {}, { ret_code }), error => error.code === code);
  }
  assert.throws(() => projectMoomooSearchDiscoveryResponse(community, { keyword: 'x' }, '{'), /INVALID_WIRE/);
  assert.throws(() => page(community, { keyword: 'x' }, { ret_code: '0' }), /INVALID_PAGE/);
});

test('search-discovery descriptors expose exact saved-result contracts', () => {
  const communityShape = describeMoomooSearchDiscovery(community);
  assert.deepEqual(communityShape.rows_path, ['items']);
  assert.deepEqual(communityShape.integers, ['publish_time']);
  assert.deepEqual(communityShape.params.page_size.integer, [1, 50]);
  assert.deepEqual(communityShape.params.community_type.enum, ['ALL', 'FEED', 'TOPIC', 'LIVE']);
  const stocksShape = describeMoomooSearchDiscovery(stocks);
  assert.deepEqual(stocksShape.params.count.integer, [1, 50]);
  assert.deepEqual(stocksShape.row_limit, { input: 'count', fallback: 10 });
  const topicsShape = describeMoomooSearchDiscovery(topics);
  assert.deepEqual(topicsShape.text, ['item_id', 'text', 'hot_value', 'url_scheme']);
  assert.equal(topicsShape.series_limit, 100);
  for (const tool of [community, stocks, topics]) {
    const shape = describeMoomooSearchDiscovery(tool);
    shape.fields[Object.keys(shape.fields)[0]].path.push('caller_mutation');
    assert.deepEqual(describeMoomooSearchDiscovery(tool).fields[Object.keys(shape.fields)[0]].path,
      [Object.keys(shape.fields)[0]]);
  }
});
