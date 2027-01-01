import { SG_RAIL_LINES } from 'agentic-gateway/connectors/open-data-sg-rail';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect } from 'node:net';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createGatewayMcpHttpServer } from '../mcp/http.mjs';
import { PARAMETER_DESCRIPTIONS } from '../mcp/parameter-descriptions.mjs';
import { createRateLimiter, rateLimitClass } from '../mcp/rate-limit.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { createGatewayServer } from '../tools/gateway-http.mjs';
import worker from '../tools/gateway-worker.mjs';

const OPEN_DATA = Object.freeze({ GATEWAY_BURST: { limit: async () => ({ success: true }) }, AGENTIC_GATEWAY_PROFILE: 'open-data', AGENTIC_GATEWAY_ENABLE_OPEN_DATA: '1' });
const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });

function parameters(schema, prefix = '') {
  return Object.entries(schema.properties ?? {}).flatMap(([key, value]) => [
    [prefix + key, value.description],
    ...parameters(value, `${prefix + key}.`),
    ...(value.items ? parameters(value.items, `${prefix + key}[].`) : []),
  ]);
}

test('every open-data parameter has a description, and no description is stale', () => {
  const tools = createGatewayMcpServer({ env: OPEN_DATA }).listTools();
  const described = new Map(Object.entries(PARAMETER_DESCRIPTIONS).map(([tool, texts]) => [tool, new Set(Object.keys(texts))]));
  for (const tool of tools) {
    for (const [path, description] of parameters(tool.inputSchema)) {
      assert.ok(description, `${tool.name} ${path} needs a description`);
      described.get(tool.name)?.delete(path);
    }
  }
  assert.deepEqual([...described].filter(([, left]) => left.size).map(([tool, left]) => [tool, ...left]), []);
});

test('tools whose key is missing are left out only when the host asks', () => {
  const names = options => createGatewayMcpServer(options).listTools().map(tool => tool.name);
  for (const [tool, key] of [['gateway.open_data.lta_query', 'LTA_ACCOUNT_KEY'], ['gateway.open_data.onemap_query', 'ONEMAP_API_TOKEN']]) {
    assert.ok(names({ env: OPEN_DATA }).includes(tool));
    assert.ok(!names({ env: OPEN_DATA, omitUnavailableTools: true }).includes(tool));
    assert.ok(names({ env: { ...OPEN_DATA, [key]: 'k' }, omitUnavailableTools: true }).includes(tool));
  }
});

test('rate limits refill, separate clients, group shared ranges and stay bounded', () => {
  let time = 0;
  const take = createRateLimiter({ now: () => time, maxClients: 3 });
  for (let i = 0; i < 60; i += 1) assert.equal(take('198.51.100.1'), 0);
  assert.equal(take('198.51.100.1'), 1);
  assert.equal(take('198.51.100.2'), 0);
  time += 1000;
  assert.equal(take('198.51.100.1', 2), 0);
  assert.ok(take('198.51.100.1') > 0);

  for (const address of ['160.79.104.1', '160.79.111.255', '153.61.216.9', '::ffff:160.79.104.1', '2607:6bc0::1', '2607:6bc0:0:5::1']) {
    assert.equal(rateLimitClass(address).key, 'shared', address);
  }
  for (const address of ['160.79.112.0', '160.79.103.255', '2607:6bc0:1::1', '2607:6bc1::1', '999.1.1.1', '']) {
    assert.notEqual(rateLimitClass(address).key, 'shared', address);
  }
  assert.equal(rateLimitClass('2001:db8:1:2::1').key, rateLimitClass('2001:db8:1:2:9:9:9:9').key);
  assert.notEqual(rateLimitClass('2001:db8:1:2::1').key, rateLimitClass('2001:db8:1:3::1').key);

  // Filling the table with new clients evicts the oldest instead of growing.
  for (const last of [11, 12, 13, 14]) take(`198.51.100.${last}`);
  assert.equal(take('198.51.100.1', 60), 0);
  // Hosted Claude users get a much larger bucket than one direct client.
  assert.equal(take('160.79.104.1', 600), 0);
  assert.equal(take('160.79.105.9', 1), 1);
});

test('one client has one key however its address is written', () => {
  for (const spellings of [
    ['203.0.113.9', '203.0.113.9:4000', ' 203.0.113.9:4001 ', '::ffff:203.0.113.9', '::ffff:cb00:7109', '[::ffff:203.0.113.9]:80'],
    ['2001:db8:a::1', '2001:db8:a:0:1:2:3:4', '[2001:DB8:A::9]:443', '2001:0db8:000a:0000::1'],
    ['', 'unknown', 'not-an-address', '1.2.3', '1:2:3', '1::2::3', '12345::1', undefined],
  ]) assert.equal(new Set(spellings.map(value => rateLimitClass(value).key)).size, 1, spellings.join(' '));
  assert.notEqual(rateLimitClass('2001:db8::5:1:2:3:4').key, rateLimitClass('2001:db8::6:1:2:3:4').key);
  for (const address of ['160.79.104.1:9000', '::ffff:a04f:6801', '[2607:6bc0::1]:5']) assert.equal(rateLimitClass(address).key, 'shared');
});

test('HTTP limits read only the trusted proxy entry, count batches, and are off by default', async t => {
  const start = async options => {
    const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env: {}, ...options });
    t.after(() => handle.close());
    return (body, headers = {}) => fetch(handle.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
  };
  const limited = await start({ rateLimitClient: 'X-Forwarded-For' });
  const batch = JSON.stringify(Array.from({ length: 16 }, () => JSON.parse(ping)));
  const statuses = [];
  for (let i = 0; i < 5; i += 1) statuses.push((await limited(batch, { 'X-Forwarded-For': `spoofed-${i}, 203.0.113.7` })).status);
  assert.deepEqual(statuses.slice(0, 3), [200, 200, 200]);
  assert.equal(statuses[4], 429);
  const refused = await limited(batch, { 'X-Forwarded-For': '203.0.113.7' });
  assert.equal(refused.status, 429);
  assert.match(refused.headers.get('retry-after'), /^[1-9]\d*$/);
  assert.equal((await limited(ping, { 'X-Forwarded-For': '203.0.113.8' })).status, 200);

  const open = await start({});
  for (let i = 0; i < 70; i += 1) assert.equal((await open(ping)).status, 200);
  for (const value of ['bad header', '0', '1', 'true', 'false', 'off']) {
    await assert.rejects(createGatewayMcpHttpServer({ port: 0, env: { AGENTIC_GATEWAY_RATE_LIMIT_CLIENT: value } }), TypeError, value);
  }
});

test('socket limits work from the environment on both HTTP servers and come before authentication', async t => {
  const events = [];
  const env = { AGENTIC_GATEWAY_RATE_LIMIT_CLIENT: 'Socket', AGENTIC_GATEWAY_MCP_BEARER_TOKEN: 't'.repeat(40) };
  const mcp = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env, logFailure: (event, fields) => events.push({ event, ...fields }) });
  t.after(() => mcp.close());
  const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, env });
  t.after(() => gateway.close());
  for (const url of [mcp.endpoint, `${gateway.url}/mcp`]) {
    const statuses = {};
    for (let i = 0; i < 90; i += 1) {
      const { status } = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ping });
      statuses[status] = (statuses[status] ?? 0) + 1;
    }
    assert.ok(statuses[401] >= 60 && statuses[429] >= 1, `${url} ${JSON.stringify(statuses)}`);
  }
  assert.deepEqual(events, [{ event: 'mcp_rate_limited', count: 1 }]);
});

test('a header the proxy never sends is reported once, and a dropped client is not called a timeout', async t => {
  const events = [];
  const handle = await createGatewayMcpHttpServer({
    host: '127.0.0.1', port: 0, drainTimeoutMs: 300, env: { AGENTIC_GATEWAY_RATE_LIMIT_CLIENT: 'x-real-ip' },
    logFailure: (event, fields) => events.push({ event, ...fields }),
    promptStore: { listPrompts: ({ signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }) },
  });
  t.after(() => handle.close());
  const post = (method, signal) => fetch(handle.endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method }), signal,
  });
  for (let i = 0; i < 2; i += 1) await (await post('ping')).text();
  const client = new AbortController();
  setTimeout(() => client.abort(), 200);
  await assert.rejects(post('prompts/list', client.signal));
  const upload = connect(handle.port, '127.0.0.1').on('error', () => {});
  await once(upload, 'connect');
  upload.write('POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{');
  await new Promise(resolve => setTimeout(resolve, 100));
  upload.resetAndDestroy();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.deepEqual(events, [{ event: 'mcp_client_address_missing', count: 1 }]);
});

test('an upload slower than the time limit is answered and logged as a timeout', { timeout: 5000 }, async t => {
  const events = [];
  const handle = await createGatewayMcpHttpServer({
    host: '127.0.0.1', port: 0, env: {}, timeoutMs: 150, drainTimeoutMs: 100, logFailure: (event, fields) => events.push({ event, ...fields }),
  });
  t.after(() => handle.close());
  const upload = connect(handle.port, '127.0.0.1').on('error', () => {});
  await once(upload, 'connect');
  const answer = once(upload.setEncoding('utf8'), 'data');
  upload.write('POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{');
  setTimeout(() => upload.write(' '), 300);
  assert.match((await answer)[0], /^HTTP\/1\.1 504 /);
  assert.deepEqual(events, [{ event: 'mcp_timeout', timeoutMs: 150 }]);
});

test('a silent connection cannot hold up shutdown', { timeout: 5000 }, async () => {
  const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env: {}, drainTimeoutMs: 100 });
  const socket = connect(handle.port, '127.0.0.1').on('error', () => {});
  await once(socket, 'connect');
  await handle.close();
});

test('shutdown ends a kept-alive connection as soon as its last answer is sent', { timeout: 5000 }, async () => {
  let answer;
  const handle = await createGatewayMcpHttpServer({
    host: '127.0.0.1', port: 0, env: {}, promptStore: { listPrompts: () => new Promise(resolve => { answer = resolve; }) },
  });
  const pending = fetch(handle.endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'prompts/list' }),
  });
  while (!answer) await new Promise(resolve => setTimeout(resolve, 10));
  const closed = handle.close();
  answer({ prompts: [] });
  assert.equal((await pending).status, 200);
  await closed;
});

test('the command-line HTTP server logs failures to stderr', { timeout: 10_000 }, async t => {
  const child = spawn(process.execPath, ['bin/agentic-gateway-mcp.mjs', '--http', '--port=0'], {
    cwd: new URL('../', import.meta.url), env: { ...process.env, AGENTIC_GATEWAY_RATE_LIMIT_CLIENT: 'x-real-ip' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  const [line] = await once(child.stdout.setEncoding('utf8'), 'data');
  const logged = once(child.stderr.setEncoding('utf8'), 'data');
  const url = line.match(/http:\S+/)[0];
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: new URL(url).origin }, body: ping });
  assert.match(response.headers.get('access-control-expose-headers'), /Retry-After/);
  assert.deepEqual(JSON.parse((await logged)[0]), { event: 'mcp_client_address_missing', count: 1 });
});

test('examples and paging promises in the descriptions hold', async () => {
  const live = body => createGatewayMcpServer({
    env: OPEN_DATA, fetchImpl: async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
  });
  const call = (server, name, args) => server.callTool(`gateway.open_data.${name}`, args);
  const offline = createGatewayMcpServer({ env: OPEN_DATA });
  const texts = PARAMETER_DESCRIPTIONS['gateway.open_data.rail_stations'];
  const lines = texts.line.match(/\b[A-Z]{2}\b/g);
  assert.deepEqual(lines, SG_RAIL_LINES.map(line => line.code));
  for (const line of lines) assert.ok((await call(offline, 'rail_stations', { action: 'search', line })).stations.length > 0, line);
  const nearest = await call(offline, 'rail_stations', { action: 'nearest', latitude: 1.3, longitude: 103.85, maxMeters: 20_000, limit: 40 });
  assert.equal(nearest.nearest.length, 40);

  const built = await call(offline, 'build_request', {
    provider: 'data_gov_sg_ckan', operation: 'datastore_search', params: { dataset: 'acra_entities_master', query: 'ANG MO KIO' },
  });
  assert.equal(built.request.query.q, 'ANG MO KIO');
  assert.ok((await call(offline, 'build_request', { provider: 'data_gov_sg_realtime', operation: 'realtime_feed', params: { feed: 'psi' } })).request.url);

  const rows = Array.from({ length: 50 }, (_, id) => ({ id }));
  const wire = JSON.stringify({ success: true, result: { resource_id: 'd_x', total: 9999, records: rows } });
  const saved = await call(offline, 'project_wire', { provider: 'data_gov_sg_ckan', wire, offset: 48, limit: 5 });
  assert.deepEqual([saved.records.map(row => row.id), saved.hasMore], [[48, 49], false]);
  const page = await call(live(JSON.parse(wire)), 'portal_query', { dataset: 'acra_entities_master', offset: 100, limit: 50 });
  assert.deepEqual([page.records[0].id, page.returnedCount, page.hasMore], [0, 50, true]);
  const beyond = await call(live({ code: 0, data: { rows, total: 9999 } }), 'portal_query', { mode: 'rows', dataset: 'acra_entities_master', offset: 100 });
  assert.deepEqual([beyond.returnedCount, beyond.hasMore], [0, false]);

  const columns = Array.from({ length: 100 }, (_, i) => ({ key: String(1900 + i), value: '1' }));
  const singstat = live({ Data: { id: 'M1', row: Array.from({ length: 9 }, (_, i) => ({ rowNo: String(i), rowText: 's', columns })) } });
  for (const [args, series, periods] of [[{ limit: 1 }, 1, 24], [{ periods: 60 }, 9, 60], [{ limit: 5, periods: 30 }, 5, 30]]) {
    const { records } = await call(singstat, 'singstat_query', { table: 'M015631', ...args });
    assert.deepEqual([records.length, records[0].columns.length, records[0].columns.at(-1).key], [series, periods, '1999']);
  }
});

test('failures are logged by code without arguments or error text', async t => {
  const events = [];
  const handle = await createGatewayMcpHttpServer({
    host: '127.0.0.1', port: 0, env: OPEN_DATA, logFailure: (event, fields) => events.push({ event, ...fields }),
    promptStore: { listPrompts() { throw new Error('secret detail'); } },
  });
  t.after(() => handle.close());
  const post = body => fetch(handle.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'gateway.open_data.rail_stations', arguments: { action: 'detail', query: 'private-query' } } });
  const internal = await (await post({ jsonrpc: '2.0', id: 1, method: 'prompts/list' })).json();
  assert.equal(internal.error.message, 'Internal error');
  await post({ jsonrpc: '2.0', id: 1, method: 'nope' });
  assert.deepEqual(events, [
    { event: 'mcp_tool_error', tool: 'gateway.open_data.rail_stations', code: 'RAIL_STATION_NOT_FOUND' },
    { event: 'mcp_internal_error', method: 'prompts/list', code: 'Error' },
  ]);
});

test('the Worker offers only usable open-data tools and limits each client', async () => {
  const root = new URL('../', import.meta.url);
  const env = {
    ...OPEN_DATA,
    ASSETS: {
      async fetch(request) {
        const key = new URL(request.url).pathname.slice(1).replace(/^__gateway-runtime\//u, '');
        if (key.startsWith('shared/')) return new Response('/* shared */');
        return new Response(await readFile(new URL(key.startsWith('reference-view.') ? `tools/${key}` : key, root)));
      },
    },
  };
  const send = (body, ip) => worker.fetch(new Request('https://gateway.example/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body,
  }), env);
  const { result } = await (await send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), '203.0.113.1')).json();
  const names = result.tools.map(tool => tool.name);
  assert.equal(names.length, 14);
  assert.ok(!names.some(name => /whatsapp|tiktok|alibaba|hosted_mcp|lta_query|onemap_query/.test(name)));
  assert.ok(result.tools.every(tool => tool.annotations.readOnlyHint));
  let last;
  for (let i = 0; i < 70; i += 1) last = await send(ping, '203.0.113.2');
  assert.equal(last.status, 429);
  assert.equal((await send(ping, '203.0.113.3')).status, 200);

  const config = await readFile(new URL('cloudflare.config.ts', root), 'utf8');
  assert.match(config, /AGENTIC_GATEWAY_PROFILE: bindings\.text\('open-data'\)/);
  assert.match(config, /AGENTIC_GATEWAY_ENABLE_OPEN_DATA: bindings\.text\('1'\)/);
  assert.match(config, /compatibilityDate: '2026-12-22'/);
  assert.match(config, /workersDev: true,\s+previewUrls: false/);
  assert.match(config, /CF_VERSION_METADATA: bindings\.versionMetadata\(\)/);
  assert.match(config, /observability: \{ enabled: true, redactQueryString: true, traces: \{ enabled: true, headSamplingRate: 0\.1 \} \}/);
  assert.doesNotMatch(config, /bindings\.secret/);
  const health = async tag => (await (await worker.fetch(new Request('https://gateway.example/healthz'), { ...env, CF_VERSION_METADATA: { tag } })).json()).revision;
  assert.equal(await health('c'.repeat(40)), 'c'.repeat(40));
  assert.equal(await health('v1'), null);
  assert.equal(await health(undefined), null);
  // Vite's development server refuses other hosts, which stops the local Worker from starting.
  assert.match(await readFile(new URL('tools/gateway-worker.mjs', root), 'utf8'), /https:\/\/[a-z-]+\.localhost\//);
  // Some runtimes pass a new env object per request; the limit must survive that.
  const fresh = await worker.fetch(new Request('https://gateway.example/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.2' }, body: ping,
  }), { ...env });
  assert.equal(fresh.status, 429);
});

test('a tool request on a cold Worker loads no web page assets, and bad setups are still refused', async () => {
  const loaded = [];
  const cold = extra => ({ ...OPEN_DATA, ASSETS: { async fetch(request) { loaded.push(request.url); return new Response('', { status: 404 }); } }, ...extra });
  const send = (path, env, method = 'tools/list') => worker.fetch(new Request(`https://gateway.example${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.40' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method }),
  }), env);
  const env = cold();
  const response = await send('/mcp', env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.tools.length, 14);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(loaded, []);
  // The web pages still need their assets, and Tier 2 still needs caller authentication.
  assert.equal((await worker.fetch(new Request('https://gateway.example/'), env)).status, 503);
  assert.ok(loaded.length > 0);
  assert.equal((await send('/mcp', cold({ AGENTIC_GATEWAY_ENABLE_TIER2: '1' }))).status, 503);
});

test('Worker environments never share a caller token, and /mcp refuses a query', async () => {
  const send = (token, env, path = '/mcp') => worker.fetch(new Request(`https://gateway.example${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.41', Authorization: `Bearer ${token}` }, body: ping,
  }), env);
  const [first, second] = ['a', 'b'].map(letter => ({ ...OPEN_DATA, ASSETS: {}, AGENTIC_GATEWAY_MCP_BEARER_TOKEN: letter.repeat(40) }));
  assert.equal((await send('a'.repeat(40), first)).status, 200);
  assert.equal((await send('b'.repeat(40), second)).status, 200);
  assert.equal((await send('a'.repeat(40), second)).status, 401);
  // A query leaves the fast route, so these missing web assets show which route answered.
  assert.equal((await send('a'.repeat(40), first, '/mcp?a=1')).status, 503);
});

test('edge burst refusals precede MCP and use distinct opaque keys', async () => {
  const keys = [], calls = [];
  const binding = { async limit({key}) { keys.push(key); return { success: false }; } };
  const send = (ip, GATEWAY_BURST) => worker.fetch(new Request('https://gateway.example/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
      name: 'gateway.open_data.realtime_environment', arguments: { feed: 'psi' } } }),
  }), { ...OPEN_DATA, GATEWAY_BURST });
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { calls.push('unexpected'); throw Error('unexpected'); };
    for (const selected of [binding, binding, undefined, {}, { limit() { throw Error(); } }]) {
      const reply = await send('192.0.2.' + (keys.length + 1), selected);
      assert.equal(reply.status, 429);
      assert.equal(reply.headers.get('Retry-After'), '60');
    }
    assert.equal(new Set(keys).size, 2);
    for (const key of keys) assert.match(key, /^[a-f0-9]{64}$/);
    assert.deepEqual(calls, []);
  } finally { globalThis.fetch = original; }
});
