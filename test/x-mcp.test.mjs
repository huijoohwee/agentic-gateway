import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { admitXMcpTool, buildXMcpRequest, xMcp, xMcpClientConfig, xPostIntent } from 'agentic-gateway/connectors/x-mcp';
import { createHostedMcpGateway, discoverProviderProfiles } from 'agentic-gateway/provider-profiles';
import { createGatewayToolRegistry } from '../mcp/tools.mjs';

const refuses = (work, code) => assert.throws(work, error => error.code === code);
const POST_FIELDS = ['created_at', 'public_metrics', 'lang', 'conversation_id', 'possibly_sensitive', 'text'];
const USER_FIELDS = ['username', 'name', 'verified', 'protected'];

async function offline(work) {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('no network'); };
  try { await work(); } finally { globalThis.fetch = original; }
  assert.equal(calls, 0);
}

test('a prepared post carries the exact text and waits for a person', () => offline(() => {
  const text = 'Laksa & kopi\n今日 🍜 #1';
  const intent = xPostIntent({ text, url: 'https://example.com/menu?a=1&b=2', hashtags: ['#Laksa', 'Kopi O', 'laksa'] });
  const url = new URL(intent.url);
  assert.equal(url.origin + url.pathname, 'https://x.com/intent/tweet');
  assert.equal(url.searchParams.get('text'), text);
  assert.equal(url.searchParams.get('url'), 'https://example.com/menu?a=1&b=2');
  assert.equal(url.searchParams.get('hashtags'), 'laksa,kopio');
  assert.deepEqual({ ...intent, url: null }, { url: null, requiresUserAction: true, networkDispatched: false, costUsd: 0 });
  assert.equal(xPostIntent({ text: '🍜'.repeat(280) }).url.startsWith('https://x.com/intent/tweet?text='), true);
  for (const input of [
    {}, { text: '' }, { text: '  ' }, { text: 'a'.repeat(281) }, { text: 'a\u0000b' }, { text: 'a\tb' }, { text: '\ud800' },
    { text: 'a', url: 'http://example.com' }, { text: 'a', url: 'https://u:p@example.com' }, { text: 'a', url: 'javascript:alert(1)' },
    { text: 'a', hashtags: ['a', 'b', 'c', 'd', 'e'] }, { text: 'a', hashtags: ['#'] }, { text: 'a', hashtags: 'a' },
    { text: 'a', via: 'someone' },
  ]) refuses(() => xPostIntent(input), 'X_MCP_INVALID_ARGUMENTS');
}));

test('reads use pinned arguments and report the most they could cost', () => offline(() => {
  const search = buildXMcpRequest({ tool: 'search_posts_all', arguments: { query: 'laksa -is:retweet', start_time: '2026-12-01T00:00:00Z' } });
  assert.equal(search.networkDispatched, false);
  assert.equal(search.request.url, 'https://api.x.com/mcp?read_only=true');
  assert.equal(search.request.headers['MCP-Protocol-Version'], '2025-06-18');
  assert.equal(search.request.headers.Authorization, 'Bearer <host-reserved-token>');
  assert.deepEqual(search.request.body.params, { name: 'search_posts_all', arguments: {
    query: 'laksa -is:retweet', start_time: '2026-12-01T00:00:00Z', max_results: 10,
    'post.fields': POST_FIELDS, 'user.fields': USER_FIELDS, expansions: ['author_id'],
  } });
  assert.deepEqual(search.estimate, { maxUsd: 0.15, basis: 'published-price', asOf: '2026-12-29', authority: false });
  assert.ok(Object.isFrozen(search.request.body.params.arguments['post.fields']));

  const cost = (tool, args) => buildXMcpRequest({ tool, arguments: args }).estimate.maxUsd;
  assert.equal(cost('search_posts_all', { query: 'a', max_results: 20, pagination_token: 'b26v89c19zqg8o3' }), 0.3);
  assert.equal(cost('get_posts_by_id', { id: '20' }), 0.015);
  assert.equal(cost('get_users_by_username', { username: 'jack' }), 0.01);
  assert.equal(cost('get_users_posts', { id: '12', max_results: 5 }), 0.035);
  assert.equal(cost('get_posts_counts_recent', { query: 'a', granularity: 'day' }), 0.005);
  assert.equal(cost('get_trends_by_woeid', { woeid: 23424948 }), 0.01);
  assert.deepEqual(admitXMcpTool('get_users_posts', { id: '12' }).exclude, ['retweets']);
  assert.deepEqual(admitXMcpTool('get_trends_by_woeid', { woeid: 1 }), { woeid: 1, max_trends: 20, 'trend.fields': ['trend_name', 'tweet_count'] });
}));

test('unknown tools, unknown arguments and oversized pages are refused', () => {
  for (const tool of ['create_posts', 'send_chat_message', 'search_news', '__proto__', 'toString', undefined]) {
    refuses(() => admitXMcpTool(tool, {}), 'X_MCP_UNSUPPORTED_TOOL');
  }
  for (const [tool, args] of [
    ['search_posts_all', {}], ['search_posts_all', { query: 'a'.repeat(1025) }], ['search_posts_all', { query: 'a\nb' }],
    ['search_posts_all', { query: 'a', max_results: 9 }], ['search_posts_all', { query: 'a', max_results: 21 }],
    ['search_posts_all', { query: 'a', 'tweet.fields': ['created_at'] }], ['search_posts_all', { query: 'a', expansions: ['attachments.media_keys'] }],
    ['search_posts_all', { query: 'a', start_time: '2026-02-30T00:00:00Z' }], ['search_posts_all', { query: 'a', start_time: 'yesterday' }],
    ['search_posts_all', { query: 'a', pagination_token: 'A B' }], ['get_posts_by_id', { id: 20 }], ['get_posts_by_id', { id: '1/2' }],
    ['get_users_by_username', { username: '@jack' }], ['get_users_posts', { id: '1', max_results: 100 }],
    ['get_posts_counts_recent', { query: 'a', granularity: 'week' }], ['get_trends_by_woeid', { woeid: 0 }],
    ['get_trends_by_woeid', { woeid: 1, max_trends: 50 }], ['get_posts_by_id', []],
  ]) refuses(() => admitXMcpTool(tool, args), 'X_MCP_INVALID_ARGUMENTS');
  refuses(() => buildXMcpRequest({ tool: 'get_posts_by_id', arguments: { id: '1' }, token: 'x' }), 'X_MCP_INVALID_ARGUMENTS');
});

test('the host configuration is read-only and holds no client ID', () => {
  assert.deepEqual(xMcpClientConfig(), { mcpServers: { 'x-readonly': {
    url: 'https://api.x.com/mcp?read_only=true',
    auth: { CLIENT_ID: '${env:X_MCP_CLIENT_ID}', scopes: ['tweet.read', 'users.read', 'offline.access'] },
  } } });
  refuses(() => xMcpClientConfig({ serverName: 'a b' }), 'X_MCP_INVALID_ARGUMENTS');
  assert.equal(xMcp.tools.length, 6);
});

test('the registry serves the X contract offline outside the open-data profile', () => offline(async () => {
  const registry = createGatewayToolRegistry({ env: {} });
  const call = args => registry.executeRaw('gateway.x_mcp.inspect', args);
  const described = await call({ action: 'describe' });
  assert.equal(described.networkDispatched, false);
  assert.deepEqual(described.descriptor.tools, xMcp.tools);
  assert.equal(described.clientConfig.mcpServers['x-readonly'].auth.CLIENT_ID, '${env:X_MCP_CLIENT_ID}');
  const built = await call({ action: 'build_request', tool: 'get_posts_by_id', arguments: { id: '20' } });
  assert.equal(built.estimate.maxUsd, 0.015);
  assert.equal((await call({ action: 'post_intent', text: 'Hello' })).url, 'https://x.com/intent/tweet?text=Hello');
  for (const [args, code] of [
    [{ action: 'build_request', tool: 'create_posts', arguments: { text: 'a' } }, 'X_MCP_UNSUPPORTED_TOOL'],
    [{ action: 'build_request' }, 'X_MCP_UNSUPPORTED_TOOL'],
    [{ action: 'describe', text: 'a' }, 'X_MCP_INVALID_ARGUMENTS'],
    [{ action: 'post_intent', text: 'a', tool: 'get_posts_by_id' }, 'X_MCP_INVALID_ARGUMENTS'],
  ]) {
    const reply = await registry.callTool({ name: 'gateway.x_mcp.inspect', arguments: args });
    assert.equal(reply.structuredContent.code, code);
  }
  assert.equal(createGatewayToolRegistry({ profile: 'open-data', enableOpenData: true, env: {} }).hasTool('gateway.x_mcp.inspect'), false);
  const profile = discoverProviderProfiles(['web-standard-runtime']).find(item => item.manifest.id === 'social/x-mcp');
  assert.deepEqual(profile.routes, [{ route: 'offline', available: true, missing: [] }]);
}));

const reserve = effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 5000, bearerToken: 'fixture' });
const binding = { provider: 'self-hosted-mcp', endpoint: 'https://mcp.example.com/mcp', tools: ['list_records'], readOnly: true, reserve };

test('the generic path refuses X and bindings that are not attested read-only', async () => {
  const fetchImpl = async (_url, init) => Response.json({ jsonrpc: '2.0', id: JSON.parse(init.body).id, result: { content: [] } });
  for (const endpoint of ['https://api.x.com/mcp', 'https://API.X.COM./mcp?read_only=true', 'https://api.x.com:443/mcp', 'https://%61pi.x.com/mcp']) {
    await assert.rejects(createHostedMcpGateway([{ ...binding, endpoint }], { fetchImpl }), /MCP_DEDICATED_PROVIDER_REQUIRED/);
  }
  const { readOnly, ...unattested } = binding;
  for (const item of [unattested, { ...binding, readOnly: false }, { ...binding, readOnly: 'true' }]) {
    await assert.rejects(createHostedMcpGateway([item], { fetchImpl }), /MCP_READ_ONLY_REQUIRED/);
  }
  await assert.rejects(createHostedMcpGateway([{ ...binding, endpoint: 'https://' }], { fetchImpl }), /MCP_ENDPOINT_REQUIRED/);
  const gateway = await createHostedMcpGateway([binding], { fetchImpl });
  assert.deepEqual((await gateway.callTool({ provider: 'self-hosted-mcp', tool: 'list_records' })).content, []);
});

test('upstream failures are reported by class, without their body or a retry', async () => {
  for (const [status, code, headers, message] of [
    [401, 'HOSTED_MCP_UNAUTHORIZED', {}, 'Hosted MCP answered 401'],
    [403, 'HOSTED_MCP_FORBIDDEN', {}, 'Hosted MCP answered 403'],
    [429, 'HOSTED_MCP_RATE_LIMITED', { 'x-rate-limit-reset': '1798502400' }, 'Hosted MCP answered 429; try again after 2026-12-29T00:00:00.000Z'],
    [429, 'HOSTED_MCP_RATE_LIMITED', { 'x-rate-limit-reset': 'soon' }, 'Hosted MCP answered 429'],
    [500, 'HOSTED_MCP_UNAVAILABLE', {}, 'Hosted MCP answered 500'],
    [503, 'HOSTED_MCP_UNAVAILABLE', {}, 'Hosted MCP answered 503'],
    [404, 'MCP_HTTP_ERROR', {}, 'MCP_HTTP_ERROR'],
  ]) {
    let calls = 0;
    const fetchImpl = async () => { calls += 1; return new Response('upstream secret', { status, headers }); };
    const registry = createGatewayToolRegistry({ enableTier2: true, env: {}, fetchImpl, hostedMcpBindings: [binding] });
    const reply = await registry.callTool({ name: 'gateway.hosted_mcp.call_readonly', arguments: { provider: 'self-hosted-mcp', tool: 'list_records' } });
    assert.deepEqual(reply.structuredContent, { ok: false, code, message });
    assert.equal(calls, 1);
  }
  const fetchImpl = async () => new Response('', { status: 429, headers: { 'retry-after': '60' } });
  const registry = createGatewayToolRegistry({ enableTier2: true, env: {}, fetchImpl, hostedMcpBindings: [binding] });
  const reply = await registry.callTool({ name: 'gateway.hosted_mcp.call_readonly', arguments: { provider: 'self-hosted-mcp', tool: 'list_records' } });
  assert.match(reply.structuredContent.message, /^Hosted MCP answered 429; try again after \d{4}-/);
});

test('consumer-extracted connectors keep their single import', () => {
  for (const file of ['social-posts', 'osm-businesses']) {
    const source = readFileSync(new URL(`../connectors/${file}.mjs`, import.meta.url), 'utf8');
    assert.deepEqual([...source.matchAll(/^import .* from '([^']+)'/gm)].map(match => match[1]), ['./open-data-http.mjs']);
  }
});
