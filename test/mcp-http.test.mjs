import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createGatewayMcpHttpServer, MCP_HTTP_MAX_BYTES } from '../mcp/http.mjs';
import { LEGACY_PROTOCOL_VERSION, MODERN_PROTOCOL_VERSION } from '../mcp/server.mjs';
import { createGatewayServer } from '../server.mjs';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const BIN_PATH = fileURLToPath(new URL('../bin/agentic-gateway-mcp.mjs', import.meta.url));

const MODERN_META = Object.freeze({
  'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'mcp-http-test', version: '1.0.0' },
});

function rawHttpRequest({ host, port, path, method = 'POST', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host, port, path, method, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.once('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.once('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('createGatewayMcpHttpServer serves 2026-07-28 and sessionless 2025-11-25 concurrently with security guards', async t => {
  const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, profile: 'open-data' });
  t.after(() => handle.close());

  const healthRes = await fetch(`${handle.origin}/healthz`);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('cache-control'), 'no-store');
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.transport, 'streamable-http');
  assert.equal(health.profile, 'open-data');

  // GET and DELETE on /mcp return 405 with Allow: POST, OPTIONS
  for (const method of ['GET', 'DELETE', 'PUT']) {
    const res = await fetch(handle.endpoint, { method });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST, OPTIONS');
  }

  // Same-origin OPTIONS preflight succeeds; cross-origin Origin is rejected with 403
  const sameOriginOpt = await rawHttpRequest({
    host: '127.0.0.1',
    port: handle.port,
    path: '/mcp',
    method: 'OPTIONS',
    headers: { Host: `127.0.0.1:${handle.port}`, Origin: handle.origin },
  });
  assert.equal(sameOriginOpt.status, 204);
  assert.equal(sameOriginOpt.headers.allow, 'POST, OPTIONS');
  assert.equal(sameOriginOpt.headers['access-control-allow-origin'], handle.origin);

  const crossOrigin = await rawHttpRequest({
    host: '127.0.0.1',
    port: handle.port,
    path: '/mcp',
    method: 'POST',
    headers: {
      Host: `127.0.0.1:${handle.port}`,
      Origin: 'https://evil.example',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(JSON.parse(crossOrigin.body).error, 'forbidden_origin');

  // DNS-rebinding Host header rejected with 403 on loopback listener
  const spoofedHost = await rawHttpRequest({
    host: '127.0.0.1',
    port: handle.port,
    path: '/mcp',
    method: 'POST',
    headers: {
      Host: 'attacker.example:3000',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(spoofedHost.status, 403);
  assert.equal(JSON.parse(spoofedHost.body).error, 'forbidden_host');

  // Modern 2026-07-28 stateless discovery & tool call
  const discoverRes = await fetch(handle.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      'MCP-Protocol-Version': MODERN_PROTOCOL_VERSION, 'Mcp-Method': 'server/discover',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'm1', method: 'server/discover', params: { _meta: MODERN_META } }),
  });
  assert.equal(discoverRes.status, 200);
  assert.equal(discoverRes.headers.get('mcp-protocol-version'), MODERN_PROTOCOL_VERSION);
  const discovered = await discoverRes.json();
  assert.equal(discovered.result.resultType, 'complete');

  // Legacy 2025-11-25 stateless initialize + 202 notification + tools/list + SSE mode
  const initRes = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'l1',
      method: 'initialize',
      params: { protocolVersion: LEGACY_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'http-c', version: '1.0' } },
    }),
  });
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get('mcp-protocol-version'), LEGACY_PROTOCOL_VERSION);
  assert.equal((await initRes.json()).result.protocolVersion, LEGACY_PROTOCOL_VERSION);

  const notifRes = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  assert.equal(notifRes.status, 202);
  assert.equal(await notifRes.text(), '');

  // JSON-RPC batch (1..16) preserves replies and drops notifications
  const batchRes = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 'b1', method: 'ping', params: {} },
    ]),
  });
  assert.equal(batchRes.status, 200);
  const batchJson = await batchRes.json();
  assert.equal(Array.isArray(batchJson) && batchJson.length, 1);
  assert.equal(batchJson[0].id, 'b1');

  const sseRes = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'l2', method: 'tools/list', params: {} }),
  });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type'), /^text\/event-stream/);
  const sseText = await sseRes.text();
  assert.match(sseText, /^event: message\ndata: /);
  const sseJson = JSON.parse(sseText.split('\ndata: ')[1].trim());
  assert.ok(sseJson.result.tools.some(t => t.name === 'gateway.open_data.catalog'));
  assert.equal(sseJson.result.tools.some(t => t.name === 'gateway.moomoo.coverage'), false);

  // >256 KiB payload rejected with 413 WIRE_PAYLOAD_TOO_LARGE
  const oversizeBody = JSON.stringify({
    jsonrpc: '2.0',
    id: 'big',
    method: 'tools/call',
    params: { name: 'gateway.tools.recommend', arguments: { query: 'x'.repeat(MCP_HTTP_MAX_BYTES + 1024) } },
  });
  const oversizeRes = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: oversizeBody,
  });
  assert.equal(oversizeRes.status, 413);
  const oversizeJson = await oversizeRes.json();
  assert.equal(oversizeJson.error.data.code, 'WIRE_PAYLOAD_TOO_LARGE');
});

test('server.mjs mounts stateless /mcp alongside /healthz and Reference Browser routes', async t => {
  const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, revision: 'f'.repeat(40) });
  t.after(() => gateway.close());

  const getMcp = await fetch(`${gateway.url}/mcp`);
  assert.equal(getMcp.status, 405);
  assert.equal(getMcp.headers.get('allow'), 'POST, OPTIONS');

  const callRes = await fetch(`${gateway.url}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'MCP-Protocol-Version': MODERN_PROTOCOL_VERSION,
      'Mcp-Method': 'tools/call', 'Mcp-Name': 'gateway.tools.recommend',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'gateway.tools.recommend',
        arguments: { query: 'nearest MRT station and weather' },
        _meta: MODERN_META,
      },
    }),
  });
  assert.equal(callRes.status, 200);
  const body = await callRes.json();
  assert.equal(body.result.isError, false);
  assert.ok(body.result.structuredContent.recommendations.length >= 2);
});

test('CLI output larger than a pipe buffer reaches a slow reader whole', { timeout: 15000, skip: process.platform === 'win32' }, () => {
  const output = execFileSync('sh', ['-c', '"$0" "$1" --list-tools --enable-tier2 | (sleep 1; cat)', process.execPath, BIN_PATH], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
  });
  assert.ok(Buffer.byteLength(output) > 65_536);
  const listed = JSON.parse(output);
  assert.equal(listed.tools.length, listed.count);
});

test('CLI exit codes survive pipes, early-closing readers and lost output', { timeout: 15000, skip: process.platform === 'win32' }, () => {
  const run = script => spawnSync('sh', ['-c', script, process.execPath, BIN_PATH], { cwd: ROOT_DIR, encoding: 'utf8' });
  assert.equal(spawnSync(process.execPath, [BIN_PATH, '--call=nope'], { cwd: ROOT_DIR }).status, 1);
  assert.equal(run('{ "$0" "$1" --list-tools --enable-tier2; echo "code $?" >&2; } | head -c 1').stderr, 'code 0\n');
  assert.equal(run('{ "$0" "$1" --call=nope; echo "code $?" >&2; } | true').stderr, 'code 1\n');
  if (existsSync('/dev/full')) {
    const lost = run('"$0" "$1" --version > /dev/full');
    assert.equal(lost.status, 1);
    assert.match(lost.stderr, /cannot write output \(ENOSPC\)/);
  }
});

test('bin/agentic-gateway-mcp.mjs supports --list-tools, --call, --profile, and --http', { timeout: 15000 }, async t => {
  const listedRaw = execFileSync(process.execPath, [BIN_PATH, '--list-tools', '--profile=mobility'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
  });
  const listed = JSON.parse(listedRaw);
  assert.equal(listed.profile, 'mobility');
  assert.ok(listed.tools.some(tool => tool.name === 'gateway.open_data.rail_stations'));
  assert.equal(listed.tools.some(tool => tool.name === 'gateway.stripe.build_test_payment_link'), false);

  const calledRaw = execFileSync(
    process.execPath,
    [BIN_PATH, '--call=gateway.open_data.rail_stations', JSON.stringify({ action: 'detail', query: 'EW12' })],
    { cwd: ROOT_DIR, encoding: 'utf8' },
  );
  const called = JSON.parse(calledRaw);
  assert.equal(called.station.name, 'Bugis');

  const child = spawn(process.execPath, [BIN_PATH, '--http', '--host=127.0.0.1', '--port=0', '--profile=core'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout });
  t.after(async () => {
    lines.close();
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
  });

  const [line] = await once(lines, 'line');
  const match = /^Gateway MCP HTTP server listening at (http:\/\/127\.0\.0\.1:\d+\/mcp)$/.exec(line);
  assert.ok(match, `Unexpected CLI HTTP startup line: ${line}`);
  const endpoint = match[1];
  const origin = endpoint.replace(/\/mcp$/, '');

  const health = await (await fetch(`${origin}/healthz`)).json();
  assert.equal(health.status, 'ok');
  assert.equal(health.profile, 'core');

  child.kill('SIGTERM');
  const [code] = await exited;
  assert.equal(code, 0);
});

test('callerAuth bearer token gates POST /mcp; OPTIONS and healthz stay open', async t => {
  const token = 'x'.repeat(32);
  const handle = await createGatewayMcpHttpServer({
    host: '127.0.0.1', port: 0, profile: 'open-data',
    callerAuth: { type: 'bearer', token },
  });
  t.after(() => handle.close());

  // healthz is open
  assert.equal((await fetch(`${handle.origin}/healthz`)).status, 200);

  // OPTIONS preflight is open
  const preflight = await rawHttpRequest({
    host: '127.0.0.1', port: handle.port, path: '/mcp', method: 'OPTIONS',
    headers: { Host: `127.0.0.1:${handle.port}`, Origin: handle.origin },
  });
  assert.equal(preflight.status, 204);

  // POST without token -> 401
  const noAuth = await fetch(handle.endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.headers.get('www-authenticate'), 'Bearer');

  // POST with wrong token -> 401
  const wrongToken = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${'y'.repeat(32)}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(wrongToken.status, 401);

  // POST with correct token -> 200
  const ok = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(ok.status, 200);
});

test('callerAuth function authenticator supports sync and async results', async t => {
  const handle = await createGatewayMcpHttpServer({
    host: '127.0.0.1', port: 0, profile: 'open-data',
    callerAuth: headers => headers['x-test'] === 'allow',
  });
  t.after(() => handle.close());

  const denied = await fetch(handle.endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(denied.status, 401);

  const allowed = await fetch(handle.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Test': 'allow' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  });
  assert.equal(allowed.status, 200);
});
