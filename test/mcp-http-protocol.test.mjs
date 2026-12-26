import assert from 'node:assert/strict';
import test from 'node:test';
import { createGatewayMcpHttpServer } from '../mcp/http.mjs';
import { LEGACY_PROTOCOL_VERSION, MODERN_PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS } from '../mcp/server.mjs';

const META = Object.freeze({
  'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
});
const TOOL = 'gateway.profiles.list';
const base64 = text => `=?base64?${Buffer.from(text, 'utf8').toString('base64')}?=`;

async function start(t) {
  const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env: {} });
  t.after(() => handle.close());
  const post = async (body, headers = {}) => {
    const response = await fetch(handle.endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const modern = (method, params = {}, headers = {}) => {
    const sent = { 'MCP-Protocol-Version': MODERN_PROTOCOL_VERSION, 'Mcp-Method': method, ...headers };
    for (const [key, value] of Object.entries(sent)) if (value === null) delete sent[key];
    return post({ jsonrpc: '2.0', id: 5, method, params: { _meta: META, ...params } }, sent);
  };
  return { post, modern };
}

test('2026-07-28 requests need headers that match the body', async t => {
  const { modern } = await start(t);
  const call = { name: TOOL, arguments: {} };
  for (const headers of [{ 'Mcp-Name': TOOL }, { 'Mcp-Name': base64(TOOL) }]) {
    const ok = await modern('tools/call', call, headers);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.result.isError, false);
  }
  const uri = 'gateway://profiles';
  assert.equal((await modern('resources/read', { uri }, { 'Mcp-Name': uri })).status, 200);

  for (const headers of [
    { 'Mcp-Name': TOOL, 'Mcp-Method': 'tools/list' },
    { 'Mcp-Name': TOOL, 'Mcp-Method': null },
    { 'Mcp-Name': 'gateway.tools.recommend' },
    { 'Mcp-Name': base64('gateway.tools.recommend') },
    {},
    { 'Mcp-Name': TOOL, 'MCP-Protocol-Version': null },
    { 'Mcp-Name': TOOL, 'MCP-Protocol-Version': LEGACY_PROTOCOL_VERSION },
  ]) {
    const refused = await modern('tools/call', call, headers);
    assert.equal(refused.status, 400, JSON.stringify(headers));
    assert.equal(refused.body.error.code, -32020);
    assert.equal(refused.body.id, 5);
  }
});

test('2026-07-28 errors use their HTTP statuses', async t => {
  const { post, modern } = await start(t);
  const unknown = await modern('no/such-method');
  assert.deepEqual([unknown.status, unknown.body.error.code], [404, -32601]);

  const noMeta = await modern('tools/list', { _meta: {} });
  assert.deepEqual([noMeta.status, noMeta.body.error.code], [400, -32602]);

  // Invalid tool arguments are not a malformed request.
  const badArgs = await modern('tools/call', { name: 'gateway.tools.recommend', arguments: {} }, { 'Mcp-Name': 'gateway.tools.recommend' });
  assert.deepEqual([badArgs.status, badArgs.body.error.code], [200, -32602]);

  const batch = await post([{ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } }], {
    'MCP-Protocol-Version': MODERN_PROTOCOL_VERSION, 'Mcp-Method': 'tools/list',
  });
  assert.deepEqual([batch.status, batch.body.error.code], [400, -32600]);
});

test('malformed modern requests are refused without a server error or a legacy fallback', async t => {
  const { post, modern } = await start(t);
  const headers = { 'MCP-Protocol-Version': MODERN_PROTOCOL_VERSION, 'Mcp-Method': 'tools/call' };
  for (const method of [{ toString: null, valueOf: null }, ['tools/call'], 7, null]) {
    const reply = await post({ jsonrpc: '2.0', id: 5, method, params: { _meta: META } }, headers);
    assert.deepEqual([reply.status, reply.body.error.code], [400, -32600]);
  }
  const clientInfo = { 'io.modelcontextprotocol/clientInfo': { name: 'c', version: '1' } };
  const partial = await post({ jsonrpc: '2.0', id: 5, method: 'tools/list', params: { _meta: clientInfo } });
  assert.deepEqual([partial.status, partial.body.error.code], [400, -32020]);
  assert.deepEqual((({ status, body }) => [status, body.error.code])(await modern('tools/list', { _meta: clientInfo })), [400, -32602]);

  const version = '1900-01-01';
  const init = await modern('initialize', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': version } }, { 'MCP-Protocol-Version': version });
  assert.deepEqual([init.status, init.body.error.code], [400, -32022]);
});

test('2026-07-28 list and read results carry cache hints, and prompts/get checks its name', async t => {
  const { modern } = await start(t);
  for (const method of ['tools/list', 'resources/list', 'resources/templates/list', 'prompts/list']) {
    const { result } = (await modern(method)).body;
    assert.deepEqual([result.ttlMs, result.cacheScope], [300_000, 'public'], method);
  }
  const uri = 'gateway://profiles';
  const read = (await modern('resources/read', { uri }, { 'Mcp-Name': uri })).body.result;
  assert.deepEqual([read.ttlMs, read.cacheScope], [300_000, 'private']);

  const [prompt] = (await modern('prompts/list')).body.result.prompts;
  const wrong = await modern('prompts/get', { name: prompt.name }, { 'Mcp-Name': 'other' });
  assert.deepEqual([wrong.status, wrong.body.error.code], [400, -32020]);
  // A non-ASCII name reaches the dispatcher when it is encoded, and is then unknown rather than mismatched.
  const encoded = await modern('tools/call', { name: 'outil-é' }, { 'Mcp-Name': base64('outil-é') });
  assert.deepEqual([encoded.status, encoded.body.error.code], [200, -32602]);
});

test('authentication is checked before the protocol', async t => {
  const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env: {}, callerAuth: () => false });
  t.after(() => handle.close());
  const response = await fetch(handle.endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'MCP-Protocol-Version': '1900-01-01' }, body: '{}',
  });
  assert.equal(response.status, 401);
});

test('an unsupported version header is refused with the supported versions', async t => {
  const { post, modern } = await start(t);
  const version = '1900-01-01';
  const replies = [
    await post({ jsonrpc: '2.0', id: 5, method: 'tools/list' }, { 'MCP-Protocol-Version': version }),
    await modern('tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': version } }, { 'MCP-Protocol-Version': version }),
  ];
  for (const { status, body } of replies) {
    assert.deepEqual([status, body.id, body.error.code], [400, 5, -32022]);
    assert.deepEqual(body.error.data, { supported: [...SUPPORTED_PROTOCOL_VERSIONS], requested: version });
  }
});

test('legacy requests accept _meta, omit the header, and negotiate older versions in initialize', async t => {
  const { post } = await start(t);
  const _meta = { progressToken: 1 };
  for (const method of ['ping', 'tools/list', 'resources/list', 'resources/templates/list', 'prompts/list']) {
    for (const headers of [{}, { 'MCP-Protocol-Version': LEGACY_PROTOCOL_VERSION }]) {
      const reply = await post({ jsonrpc: '2.0', id: 1, method, params: { _meta } }, headers);
      assert.equal(reply.status, 200);
      assert.ok(reply.body.result, `${method}: ${JSON.stringify(reply.body.error)}`);
    }
  }
  assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'ping', params: { _meta: 'x' } })).body.error.code, -32602);
  const init = await post({
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'older', version: '1' } },
  }, { 'MCP-Protocol-Version': '2025-06-18' });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, LEGACY_PROTOCOL_VERSION);
});
