import assert from 'node:assert/strict';
import test from 'node:test';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { REVIEWED_API_MAX_RESPONSE_BYTES } from '../mcp/reviewed-api-tools.mjs';

const sourceDigest = 'a'.repeat(64);
const operationDigest = 'b'.repeat(64);
const operation = overrides => ({
  id: 'catalog-get-item',
  method: 'GET',
  serverUrl: 'https://api.example.test/v1',
  pathTemplate: '/items/{id}',
  inputSchema: {
    type: 'object',
    properties: { id: { type: 'string', maxLength: 64 }, active: { type: 'boolean' } },
    required: ['id'],
    additionalProperties: false,
  },
  sourceDigest,
  operationDigest,
  reviewed: true,
  bearerTokenEnv: 'EXAMPLE_API_TOKEN',
  ...overrides,
});

function serverFor({ admission, fetchImpl, overrides = {}, env = { EXAMPLE_API_TOKEN: 'host-secret' } } = {}) {
  return createGatewayMcpServer({
    enableTier2: true,
    enableReviewedApiOperations: true,
    env,
    reviewedApiOperations: [operation(overrides)],
    admitApiCall: admission,
    fetchImpl,
  });
}

const callMcp = (server, name, arguments_) => server.toolRegistry.callTool({ name, arguments: arguments_ }, { serverMeta: server.serverMeta });

test('only explicit reviewed fixed-origin GET operations are published', () => {
  assert.throws(() => createGatewayMcpServer({ reviewedApiOperations: [operation()] }), { code: 'API_REVIEWED_READS_OPT_IN_REQUIRED' });
  assert.throws(() => createGatewayMcpServer({ enableTier2: true, reviewedApiOperations: [operation()] }), { code: 'API_REVIEWED_READS_OPT_IN_REQUIRED' });
  assert.throws(() => serverFor({ overrides: { reviewed: false } }), { code: 'API_PROFILE_INVALID' });
  assert.throws(() => serverFor({ overrides: { method: 'POST' } }), { code: 'API_PROFILE_INVALID' });
  assert.throws(() => serverFor({ overrides: { serverUrl: 'http://127.0.0.1:8080' } }), { code: 'API_PROFILE_INVALID' });
  const server = createGatewayMcpServer();
  assert.equal(server.listTools().some(tool => tool.name.startsWith('gateway.api.')), false);
});

test('API call pins origin/path, uses host bearer secret, and requires exact one-call hard-$0 admission', async () => {
  const requests = [];
  let admitted;
  const server = serverFor({
    admission: async request => { admitted = request; return { freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }; },
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), init });
      return new Response(JSON.stringify({ id: 'item/7', ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.ok(server.listTools().some(tool => tool.name === 'gateway.api.catalog-get-item'));
  const result = await callMcp(server, 'gateway.api.catalog-get-item', { id: 'item/7', active: true });
  assert.equal(result.isError, false);
  assert.equal(admitted.calls, 1);
  assert.equal(admitted.providerHardCapUsd, undefined);
  assert.equal(requests[0].url, 'https://api.example.test/v1/items/item%2F7?active=true');
  assert.equal(requests[0].init.method, 'GET');
  assert.equal(requests[0].init.redirect, 'manual');
  assert.equal(requests[0].init.headers.authorization, 'Bearer host-secret');
  assert.equal(JSON.stringify(result).includes('host-secret'), false);
  assert.deepEqual(result.structuredContent.body, { id: 'item/7', ok: true });
  assert.deepEqual(result.structuredContent.cost, { actualUsd: null, reservedUsd: 0, hardCapUsd: 0 });
});

test('missing, non-zero, or incomplete admission denies before fetch', async () => {
  let fetchCount = 0;
  const denied = serverFor({ admission: async () => ({ freeTier: true, providerHardCapUsd: 1, reservedCalls: 1 }), fetchImpl: async () => { fetchCount += 1; return new Response('{}'); } });
  const failed = await callMcp(denied, 'gateway.api.catalog-get-item', { id: '7' });
  assert.equal(failed.isError, true);
  assert.equal(failed.structuredContent.code, 'API_ZERO_COST_ADMISSION_DENIED');
  assert.equal(fetchCount, 0);
  const missing = serverFor({ fetchImpl: async () => { fetchCount += 1; return new Response('{}'); } });
  assert.equal((await callMcp(missing, 'gateway.api.catalog-get-item', { id: '7' })).structuredContent.code, 'API_ZERO_COST_ADMISSION_REQUIRED');
  assert.equal(fetchCount, 0);
});

test('redirects and oversized streamed responses are rejected', async () => {
  const redirect = serverFor({ admission: async () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }), fetchImpl: async () => new Response('', { status: 302 }) });
  assert.equal((await callMcp(redirect, 'gateway.api.catalog-get-item', { id: '7' })).structuredContent.code, 'API_REDIRECT_REJECTED');
  const large = serverFor({ admission: async () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }), fetchImpl: async () => new Response('x'.repeat(REVIEWED_API_MAX_RESPONSE_BYTES + 1)) });
  assert.equal((await callMcp(large, 'gateway.api.catalog-get-item', { id: '7' })).structuredContent.code, 'API_RESPONSE_TOO_LARGE');
});

test('tool schema rejects arbitrary inputs and unsafe path values before admission', async () => {
  let admitted = 0;
  const server = serverFor({ admission: async () => { admitted += 1; return { freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }; }, fetchImpl: async () => new Response('{}') });
  assert.equal((await callMcp(server, 'gateway.api.catalog-get-item', { id: '..', extra: 'x' })).isError, true);
  assert.equal(admitted, 0);
});

test('generic GET cannot bypass provider scope or present a denied response as data', async () => {
  for (const host of ['api.cloudflare.com', 'mcp.cloudflare.com.']) {
    assert.throws(() => serverFor({ overrides: { serverUrl: 'https://' + host } }), { code: 'API_PROFILE_INVALID' });
  }
  for (const status of [200, 403, 429]) {
    const server = serverFor({ admission: async () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1 }),
      fetchImpl: async () => Response.json({ success: false, message: 'private' }, { status }) });
    const result = await callMcp(server, 'gateway.api.catalog-get-item', { id: '7' });
    assert.equal(result.structuredContent.code, 'API_UPSTREAM_FAILED');
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});
