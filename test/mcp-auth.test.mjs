import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createGatewayMcpHttpHandler, createGatewayMcpHttpServer, resolveMcpHttpAccess } from '../mcp/http.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { createGatewayServer } from '../server.mjs';
import worker from '../tools/gateway-worker.mjs';

const TOKEN = 't'.repeat(40);
const TIER2 = Object.freeze({
  AGENTIC_GATEWAY_ENABLE_TIER2: '1',
  WHATSAPP_CLOUD_ACCESS_TOKEN: 'throwaway',
  WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID: '9988776655',
});
const WITH_TOKEN = Object.freeze({ ...TIER2, AGENTIC_GATEWAY_MCP_BEARER_TOKEN: TOKEN });
const readCall = JSON.stringify({
  jsonrpc: '2.0', id: 1, method: 'tools/call',
  params: { name: 'gateway.whatsapp_cloud.read', arguments: { tool: 'phone_numbers/get', arguments: {} } },
});

function post(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1', port, path: '/mcp', method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(body) }));
    });
    req.once('error', reject);
    req.end(readCall);
  });
}

function countingFetch() {
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, fetchImpl };
}

test('every Node HTTP entry point refuses anonymous Tier 2 beyond loopback', async () => {
  const refused = { code: 'MCP_AUTH_REQUIRED' };
  await assert.rejects(createGatewayMcpHttpServer({ host: '0.0.0.0', port: 0, env: TIER2 }), refused);
  await assert.rejects(createGatewayServer({ host: '0.0.0.0', port: 0, revision: null, env: TIER2 }), refused);
  // An unknown bind, or a Host check alone, proves nothing about who can connect.
  const mcpServer = createGatewayMcpServer({ env: TIER2 });
  assert.throws(() => createGatewayMcpHttpHandler(mcpServer, { env: TIER2 }), refused);
  assert.throws(() => createGatewayMcpHttpHandler(mcpServer, { env: TIER2, loopbackOnly: true }), refused);

  const cli = spawnSync(process.execPath, [
    fileURLToPath(new URL('../bin/agentic-gateway-mcp.mjs', import.meta.url)),
    '--http', '--host=0.0.0.0', '--port=0', '--enable-tier2',
  ], { encoding: 'utf8', timeout: 15_000, env: { PATH: process.env.PATH } });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /AGENTIC_GATEWAY_MCP_BEARER_TOKEN/);
});

test('a configured token gates Tier 2 before any provider call', async t => {
  const { calls, fetchImpl } = countingFetch();
  const gateway = await createGatewayServer({
    host: '0.0.0.0', port: 0, revision: null, env: WITH_TOKEN, mcpOptions: { fetchImpl },
  });
  t.after(() => gateway.close());

  assert.equal((await post(gateway.port)).status, 401);
  assert.equal((await post(gateway.port, { Authorization: `Bearer ${'u'.repeat(40)}` })).status, 401);
  assert.equal(calls.length, 0);

  const allowed = await post(gateway.port, { Authorization: `Bearer ${TOKEN}` });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.result.isError, false);
  assert.equal(calls.length, 1);
});

test('anonymous Tier 2 on loopback accepts only a local Host header', async t => {
  const { calls, fetchImpl } = countingFetch();
  const gateway = await createGatewayServer({
    host: '127.0.0.1', port: 0, revision: null, env: TIER2, mcpOptions: { fetchImpl },
  });
  t.after(() => gateway.close());
  assert.equal((await post(gateway.port, { Host: 'tunnel.example' })).status, 403);
  assert.equal(calls.length, 0);
  assert.equal((await post(gateway.port)).status, 200);
});

test('tokens are validated, optional for public tools, and overridden by an explicit callerAuth', () => {
  const tier1 = createGatewayMcpServer({ env: {} });
  const openData = createGatewayMcpServer({ env: {}, enableOpenData: true });
  for (const server of [tier1, openData]) {
    assert.deepEqual(resolveMcpHttpAccess(server, { env: {} }), { callerAuth: null, requireLoopbackHost: false });
  }
  assert.equal(resolveMcpHttpAccess(tier1, { env: { AGENTIC_GATEWAY_MCP_BEARER_TOKEN: '' } }).callerAuth, null);
  for (const bad of ['short', ' '.repeat(40), `${'x'.repeat(40)}\n`, 'x'.repeat(513)]) {
    assert.throws(() => resolveMcpHttpAccess(tier1, { env: { AGENTIC_GATEWAY_MCP_BEARER_TOKEN: bad } }), error => {
      assert.equal(error.code, 'MCP_BEARER_TOKEN_INVALID');
      assert.ok(!error.message.includes(bad));
      return true;
    });
  }
  const callerAuth = () => true;
  assert.equal(resolveMcpHttpAccess(tier1, { env: WITH_TOKEN, callerAuth }).callerAuth, callerAuth);
});

test('the Worker answers 503 for anonymous Tier 2 and enforces the token otherwise', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const root = new URL('../', import.meta.url);
  const ASSETS = {
    async fetch(request) {
      const key = new URL(request.url).pathname.slice(1);
      if (key.startsWith('shared/')) return new Response('/* shared */');
      const runtime = key.replace(/^__gateway-runtime\//u, '');
      const path = runtime.startsWith('reference-view.') ? `tools/${runtime}` : runtime;
      return new Response(await readFile(new URL(path, root)));
    },
  };
  const send = (env, headers = {}) => worker.fetch(new Request('https://gateway.example/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Host: 'gateway.example', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  }), env);

  const refused = await send({ ...TIER2, ASSETS });
  assert.equal(refused.status, 503);
  assert.deepEqual(await refused.json(), { error: 'gateway_unavailable' });
  assert.match(logged.mock.calls[0].arguments[0], /MCP_AUTH_REQUIRED/);

  const health = await worker.fetch(new Request('https://gateway.example/healthz'), { ASSETS });
  assert.equal(health.status, 200);
  const env = { ...WITH_TOKEN, ASSETS };
  assert.equal((await send(env)).status, 401);
  assert.equal((await send(env, { Authorization: `Bearer ${TOKEN}` })).status, 200);
  assert.equal((await send({ ASSETS })).status, 200);
});
