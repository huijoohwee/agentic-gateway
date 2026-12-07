import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';

const originalFetch = globalThis.fetch;
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw Error('Inject a mock transport'); };
after(() => { globalThis.fetch = originalFetch; assert.equal(unexpectedFetches, 0); });
const { createReadonlyMcpSession, READONLY_MCP_LIMITS } = await import('../connectors/readonly-mcp.mjs');
const id = prefix => `${prefix}_${randomUUID()}`;
const token = id('synthetic_bearer');
const tool = id('read');
const grant = effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 60_000, bearerToken: token });
const result = () => ({ content: [{ type: 'text', text: id('record') }], structuredContent: { records: [] } });
const envelope = (rpc, value = result()) => ({ jsonrpc: '2.0', id: rpc.id, result: value });
const json = (body, headers = {}) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', ...headers } });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function redacted(error, code) {
  assert.match(error.message, /^READONLY_MCP_[A-Z_]+$/u);
  if (code) assert.equal(error.message, `READONLY_MCP_${code}`);
  assert.equal(error.code, error.message);
  assert.equal(error.cause, undefined);
  assert.ok(!String(error).includes(token));
  assert.ok(!JSON.stringify(error).includes(token));
  return true;
}
function host({ version = '2026-07-28', provider = 'notion', reserve = grant, respond, timeoutMs = 30_000, patch = {} } = {}) {
  const calls = [], effects = [];
  const binding = { provider, endpoint: `https://mcp.${provider}.com/mcp`, protocolVersion: version,
    sourceId: id('source'), principalId: id('principal'), tools: [tool], ...patch,
    reserve(effect) { assert.equal(this, binding); effects.push(effect); return reserve.call(this, effect); } };
  const session = createReadonlyMcpSession(binding, { timeoutMs, fetchImpl: async (url, options) => {
    const call = { url, options, rpc: JSON.parse(options.body), index: calls.length };
    calls.push(call);
    if (respond) return respond(call);
    if (call.rpc.method === 'initialize') return json(envelope(call.rpc, { protocolVersion: version, capabilities: {}, serverInfo: { name: id('server'), version: '1' } }), { 'Mcp-Session-Id': id('session') });
    if (call.rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    return json(envelope(call.rpc));
  } });
  return { binding, session, calls, effects };
}
const read = h => h.session.run(callTool => callTool(tool, {}));
function stream(chunks, type = 'text/event-stream') {
  return new Response(new ReadableStream({ start(controller) {
    for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
    controller.close();
  } }), { headers: { 'content-type': type } });
}
function stalled() {
  let canceled = 0, released = 0;
  const entered = deferred();
  const reader = { read() { entered.resolve(); return new Promise(() => {}); },
    cancel() { canceled++; return new Promise(() => {}); }, releaseLock() { released++; } };
  return { entered, counts: () => ({ canceled, released }), response: {
    ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }),
    body: { getReader: () => reader, cancel() { canceled++; return new Promise(() => {}); } },
  } };
}
async function within(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test deadline exceeded')), 1_000); })]); }
  finally { clearTimeout(timer); }
}

test('construction is lazy, frozen and endpoint/version pairs cannot be overridden', () => {
  assert.deepEqual(READONLY_MCP_LIMITS, { maxBytes: 480000, maxRequestBytes: 16000, maxRequests: 24, timeoutMs: 30000 });
  assert.ok(Object.isFrozen(READONLY_MCP_LIMITS));
  const h = host();
  assert.ok(Object.isFrozen(h.session));
  assert.deepEqual(h.calls, []); assert.deepEqual(h.effects, []);
  for (const patch of [
    { endpoint: 'https://example.invalid/mcp' }, { provider: 'other' },
    { endpoint: 'https://mcp.airtable.com/mcp' }, { endpoint: 'https://mcp.notion.com/mcp/' },
    { protocolVersion: '2025-03-26' }, { protocolVersion: undefined }, { tools: ['bad\r\nheader'] },
  ]) assert.throws(() => host({ patch }), error => redacted(error));
  for (const timeoutMs of [null, 0, -1, Infinity, 30_001, 1.5]) assert.throws(() => host({ timeoutMs }), error => redacted(error));
  assert.throws(() => createReadonlyMcpSession(h.binding, { fetchImpl: null }), error => redacted(error, 'INVALID_HOST'));
});

test('July protocol uses exact frozen effects and self-contained metadata for both providers', async () => {
  for (const provider of ['notion', 'airtable']) {
    const h = host({ provider });
    await read(h);
    assert.equal(h.calls.length, 1); assert.equal(h.effects.length, 1);
    const [{ options, rpc, url }] = h.calls, [effect] = h.effects;
    assert.deepEqual(effect, { provider, sourceId: h.binding.sourceId, principalId: h.binding.principalId,
      endpoint: h.binding.endpoint, method: 'POST', protocolVersion: '2026-07-28', rpcMethod: 'tools/call', tool, bodyJson: options.body });
    assert.ok(Object.isFrozen(effect)); assert.equal(url, effect.endpoint);
    assert.equal(rpc.method, 'tools/call'); assert.equal(typeof rpc.id, 'string');
    assert.deepEqual(rpc.params, { name: tool, arguments: {}, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'agentic-gateway', version: '0.1.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    } });
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    assert.equal(options.headers['MCP-Protocol-Version'], '2026-07-28');
    assert.equal(options.headers['Mcp-Method'], 'tools/call'); assert.equal(options.headers['Mcp-Name'], tool);
    assert.equal(options.headers['Mcp-Session-Id'], undefined);
    for (const [key, value] of Object.entries({ method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })) assert.equal(options[key], value);
    assert.ok(options.signal.aborted, 'request timer is disposed on completion');
    assert.ok(!JSON.stringify(effect).includes(token));
  }
});

test('legacy explicit negotiation reserves initialize, initialized and calls; session is run-local', async () => {
  const h = host({ version: '2025-06-18', provider: 'airtable' });
  for (let run = 0; run < 2; run++) await h.session.run(call => Promise.all([call(tool, {}), call(tool, {})]));
  assert.deepEqual(h.calls.map(c => c.rpc.method), ['initialize', 'notifications/initialized', 'tools/call', 'tools/call', 'initialize', 'notifications/initialized', 'tools/call', 'tools/call']);
  assert.equal(h.effects.length, 8);
  assert.equal(new Set(h.effects).size, 8);
  for (let start = 0; start < 8; start += 4) {
    const init = h.calls[start], notified = h.calls[start + 1];
    assert.deepEqual(init.rpc.params, { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'agentic-gateway', version: '0.1.0' } });
    assert.equal(init.options.headers['Mcp-Session-Id'], undefined);
    assert.deepEqual(notified.rpc, { jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(h.effects[start].tool, null); assert.equal(h.effects[start + 1].tool, null);
    assert.equal(typeof notified.options.headers['Mcp-Session-Id'], 'string');
    for (const call of h.calls.slice(start + 2, start + 4)) {
      assert.equal(call.options.headers['Mcp-Session-Id'], notified.options.headers['Mcp-Session-Id']);
      assert.equal(call.rpc.params._meta, undefined);
    }
  }
  assert.notEqual(h.calls[1].options.headers['Mcp-Session-Id'], h.calls[5].options.headers['Mcp-Session-Id']);
  for (let i = 0; i < h.calls.length; i++) assert.equal(h.effects[i].bodyJson, h.calls[i].options.body);
  assert.equal(new Set(h.calls.filter(c => c.rpc.id).map(c => c.rpc.id)).size, 6);
});

test('legacy mismatch or initialization error never retries, falls back or calls tools', async () => {
  for (const version of ['2026-07-28', '2025-03-26', null]) {
    const h = host({ version: '2025-06-18', respond: ({ rpc }) => json(envelope(rpc, { protocolVersion: version, capabilities: {}, serverInfo: { name: id('server'), version: '1' } })) });
    await assert.rejects(read(h), error => redacted(error, 'PROTOCOL_MISMATCH'));
    assert.equal(h.calls.length, 1);
  }
  const h = host({ version: '2025-06-18', reserve(effect) {
    if (effect.rpcMethod === 'notifications/initialized') throw Error(token);
    return grant(effect);
  } });
  await assert.rejects(read(h), error => redacted(error));
  assert.equal(h.calls.length, 1); assert.equal(h.effects.length, 2);
});

test('legacy initialized requires 202 and July ignores any returned session IDs', async () => {
  const legacy = host({ version: '2025-06-18', respond: ({ rpc }) => rpc.method === 'initialize'
    ? json(envelope(rpc, { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: id('server'), version: '1' } }))
    : new Response(null, { status: 200 }) });
  await assert.rejects(read(legacy), error => redacted(error, 'HTTP_ERROR'));
  assert.equal(legacy.calls.length, 2);
  const modern = host({ respond: ({ rpc }) => json(envelope(rpc), { 'Mcp-Session-Id': id('session') }) });
  await modern.session.run(async call => { await call(tool, {}); await call(tool, {}); });
  assert.ok(modern.calls.every(c => !Object.hasOwn(c.options.headers, 'Mcp-Session-Id')));
});

test('tools and binding are snapshotted; arbitrary safe argument data is copied before reservation', async () => {
  const args = { nested: { endpoint: 'https://example.invalid/data', method: 'write', query: [null, false, 2] } };
  const h = host({ reserve(effect) { args.nested.query.push(3); return grant(effect); } });
  const oldSource = h.binding.sourceId;
  h.binding.tools.push('write'); h.binding.tools[0] = 'replaced'; h.binding.endpoint = 'https://example.invalid/mcp'; h.binding.sourceId = id('new');
  h.binding.reserve = () => { throw Error(token); };
  await h.session.run(call => call(tool, args));
  assert.deepEqual(h.calls[0].rpc.params.arguments.nested.query, [null, false, 2]);
  assert.equal(h.effects[0].sourceId, oldSource);
  await assert.rejects(h.session.run(call => call('write', {})), error => redacted(error, 'UNSUPPORTED_TOOL'));
  assert.equal(h.effects.length, 1);
});

test('unsafe JSON is rejected before any request without executing accessors or toJSON', async () => {
  let executed = 0;
  const getter = {}; Object.defineProperty(getter, 'field', { enumerable: true, get() { executed++; return token; } });
  const hidden = {}; Object.defineProperty(hidden, 'hidden', { get() { executed++; return token; } });
  const array = [1]; Object.defineProperty(array, '0', { get() { executed++; return token; } });
  const cycle = {}; cycle.self = cycle;
  const custom = Object.create({ inherited: 1 }); custom.value = 1;
  const values = [getter, hidden, array, cycle, custom, { toJSON() { executed++; return {}; } },
    JSON.parse('{"__proto__":1}'), { constructor: 1 }, { prototype: 1 }, { nested: { [Symbol('data')]: 1 } },
    { value: undefined }, { value: NaN }, { value: Infinity }, { value: 1n }, { value() {} }, { value: Symbol('data') },
    { value: new Date() }, { value: [,,] }, { value: Object.assign([], { extra: 1 }) }, null, [], undefined];
  for (const value of values) {
    const h = host({ version: '2025-06-18' });
    await assert.rejects(h.session.run(call => call(tool, value)), error => redacted(error));
    assert.equal(h.effects.length, 0); assert.equal(h.calls.length, 0);
  }
  assert.equal(executed, 0);
});

test('reservation grants must bind exact effect, $0, one call, future expiry and safe bearer', async () => {
  const patches = [g => ({ ...g, effect: { ...g.effect } }), g => ({ ...g, effect: undefined }),
    g => ({ ...g, freeTier: false }), g => ({ ...g, providerHardCapUsd: 1 }), g => ({ ...g, reservedCalls: 2 }),
    g => ({ ...g, expiresAt: Date.now() - 1 }), g => ({ ...g, expiresAt: Infinity }), g => ({ ...g, expiresAt: 'later' }),
    ...['', 'a\nb', 'a b', 'é', 'x'.repeat(16_385)].map(bearerToken => g => ({ ...g, bearerToken }))];
  for (const patch of patches) {
    const h = host({ reserve: effect => patch(grant(effect)) });
    await assert.rejects(read(h), error => redacted(error)); assert.equal(h.calls.length, 0);
  }
  let accessed = 0;
  const h = host({ reserve: effect => Object.defineProperty(grant(effect), 'bearerToken', { get() { accessed++; return token; } }) });
  await assert.rejects(read(h), error => redacted(error)); assert.equal(accessed, 0);
});

test('run closure rejects retained calls, prevents concurrent runs and allows fresh runs', async () => {
  const h = host(), waiting = deferred(), entered = deferred();
  let retained;
  const first = h.session.run(async call => { retained = call; entered.resolve(); await waiting.promise; return 'done'; });
  await entered.promise;
  await assert.rejects(read(h), error => redacted(error, 'CONCURRENT_RUN'));
  waiting.resolve(); assert.equal(await first, 'done');
  await assert.rejects(retained(tool, {}), error => redacted(error, 'CLOSED'));
  await read(h); assert.equal(h.calls.length, 1);
  await assert.rejects(h.session.run(() => { throw Object.assign(Error(token), { code: 'READONLY_MCP_SECRET' }); }), error => redacted(error, 'OPERATION_FAILED'));
  await read(h); assert.equal(h.calls.length, 2);
});

test('external abort listeners are removed on success, error and stalled operation', async () => {
  for (const mode of ['success', 'error', 'stall']) {
    const controller = new AbortController(), signal = controller.signal;
    const add = signal.addEventListener.bind(signal), remove = signal.removeEventListener.bind(signal);
    let listeners = 0;
    signal.addEventListener = (...args) => { listeners++; return add(...args); };
    signal.removeEventListener = (...args) => { listeners--; return remove(...args); };
    const h = host({ timeoutMs: 25 });
    const task = h.session.run(() => mode === 'success' ? null : mode === 'stall' ? new Promise(() => {}) : Promise.reject(Error(token)), { signal });
    if (mode === 'success') await task;
    else await assert.rejects(within(task), error => redacted(error, mode === 'stall' ? 'TIMEOUT' : 'OPERATION_FAILED'));
    assert.equal(listeners, 0);
  }
});

test('already-aborted runs and aborts during reservation cannot make HTTP effects', async () => {
  const controller = new AbortController(); controller.abort(Error(token));
  const h = host();
  await assert.rejects(h.session.run(call => call(tool, {}), { signal: controller.signal }), error => redacted(error, 'ABORTED'));
  assert.equal(h.effects.length, 0);
  const during = new AbortController();
  const reserved = host({ reserve: effect => { during.abort(Error(token)); return grant(effect); } });
  await assert.rejects(reserved.session.run(call => call(tool, {}), { signal: during.signal }), error => redacted(error, 'ABORTED'));
  assert.equal(reserved.calls.length, 0);
  const late = deferred(), stalledHost = host({ timeoutMs: 25, reserve: () => late.promise });
  await assert.rejects(within(read(stalledHost)), error => redacted(error, 'TIMEOUT'));
  late.resolve(grant(stalledHost.effects[0]));
  await Promise.resolve(); assert.equal(stalledHost.calls.length, 0);
});

test('fetch ignoring abort is bounded; late replies are canceled without awaiting cancellation', async () => {
  const late = deferred(), canceled = deferred();
  const h = host({ timeoutMs: 25, respond: () => late.promise });
  await assert.rejects(within(read(h)), error => redacted(error, 'TIMEOUT'));
  late.resolve({ body: { cancel() { canceled.resolve(); return new Promise(() => {}); } } });
  await within(canceled.promise);
  assert.equal(h.calls.length, 1); assert.ok(h.calls[0].options.signal.aborted);
});

test('body read and cancel stalls obey run deadline, reservation expiry and external abort', async () => {
  for (const mode of ['deadline', 'expiry', 'abort']) {
    const body = stalled(), controller = new AbortController();
    const h = host({ timeoutMs: mode === 'deadline' ? 25 : 1_000,
      reserve: effect => ({ ...grant(effect), ...(mode === 'expiry' ? { expiresAt: Date.now() + 25 } : {}) }), respond: () => body.response });
    const task = h.session.run(call => call(tool, {}), { signal: controller.signal });
    await body.entered.promise;
    if (mode === 'abort') controller.abort(Error(token));
    await assert.rejects(within(task), error => redacted(error, { deadline: 'TIMEOUT', expiry: 'RESERVATION_EXPIRED', abort: 'ABORTED' }[mode]));
    assert.ok(body.counts().canceled > 0); assert.ok(body.counts().released > 0);
    assert.ok(h.calls[0].options.signal.aborted);
  }
});

test('run finally cancels abandoned calls and old closures cannot enter subsequent runs', async () => {
  const body = stalled();
  const h = host({ respond: () => body.response });
  let pending, retained;
  assert.equal(await h.session.run(async call => { retained = call; pending = call(tool, {}); await body.entered.promise; return 'closed'; }), 'closed');
  await assert.rejects(within(pending), error => redacted(error, 'CLOSED'));
  assert.ok(body.counts().canceled > 0);
  await h.session.run(async () => { await assert.rejects(retained(tool, {}), error => redacted(error, 'CLOSED')); });
  assert.equal(h.calls.length, 1);
});

test('per-run request budgets include initialization and reset only with a new run', async () => {
  for (const version of ['2026-07-28', '2025-06-18']) {
    const h = host({ version });
    await assert.rejects(h.session.run(async call => { for (let i = 0; i < 25; i++) await call(tool, {}); }), error => redacted(error, 'REQUEST_LIMIT'));
    assert.equal(h.calls.length, 24); assert.equal(h.effects.length, 24);
    await read(h); assert.equal(h.calls.length, version === '2025-06-18' ? 27 : 25);
  }
});

test('request bytes are bounded before reserve, including UTF-8 and envelope overhead', async () => {
  for (const version of ['2026-07-28', '2025-06-18']) {
    const h = host({ version });
    await assert.rejects(h.session.run(call => call(tool, { text: 'é'.repeat(8_000) })), error => redacted(error, 'REQUEST_TOO_LARGE'));
    assert.equal(h.effects.length, 0);
    await h.session.run(call => call(tool, { text: 'a'.repeat(15_000) }));
    assert.ok(h.effects.every(effect => new TextEncoder().encode(effect.bodyJson).byteLength <= 16_000));
  }
});

test('the exact serialized request boundary is accepted, one byte more is denied', async () => {
  for (const version of ['2026-07-28', '2025-06-18']) {
    const h = host({ version });
    await h.session.run(call => call(tool, { text: '' }));
    const empty = h.calls.at(-1).options.body;
    const padding = 16_000 - new TextEncoder().encode(empty).byteLength;
    await h.session.run(call => call(tool, { text: 'a'.repeat(padding) }));
    assert.equal(new TextEncoder().encode(h.calls.at(-1).options.body).byteLength, 16_000);
    const previous = h.effects.length;
    await assert.rejects(h.session.run(call => call(tool, { text: 'a'.repeat(padding + 1) })), error => redacted(error, 'REQUEST_TOO_LARGE'));
    assert.equal(h.effects.length, previous);
  }
});

test('UTF-8 byte budget is aggregate across tool replies and notifications', async () => {
  const h = host({ respond: ({ rpc }) => json(envelope(rpc, { content: [{ type: 'text', text: 'é'.repeat(120_000) }] })) });
  await assert.rejects(h.session.run(async call => { await call(tool, {}); await call(tool, {}); }), error => redacted(error, 'RESPONSE_TOO_LARGE'));
  assert.equal(h.calls.length, 2);
  await read(h); assert.equal(h.calls.length, 3);
  const sse = host({ respond: ({ rpc }) => stream([
    `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { data: 'é'.repeat(240_000) } })}\n\n`,
    `data: ${JSON.stringify(envelope(rpc))}\n\n`,
  ]) });
  await assert.rejects(read(sse), error => redacted(error, 'RESPONSE_TOO_LARGE'));
  const declared = host({ respond: ({ rpc }) => json(envelope(rpc), { 'content-length': '480001' }) });
  await assert.rejects(read(declared), error => redacted(error, 'RESPONSE_TOO_LARGE'));
});

test('SSE accepts chunked CRLF, multibyte UTF-8, comments, notifications and multiline data', async () => {
  const value = { resultType: 'complete', content: [{ type: 'text', text: 'é漢' }], structuredContent: {} };
  const h = host({ respond: ({ rpc }) => {
    const wire = ': heartbeat\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0",\r\ndata: "method":"notifications/progress","params":{}}\r\n\r\n' +
      `data: ${JSON.stringify(envelope(rpc, value))}\r\n\r\n`;
    return stream([...new TextEncoder().encode(wire)].map(byte => new Uint8Array([byte])));
  } });
  assert.deepEqual(await read(h), value);
});

test('invalid RPC envelopes, duplicate SSE results and provider/schema errors are redacted', async () => {
  const makers = [
    rpc => ({ ...envelope(rpc), id: id('wrong') }), rpc => ({ ...envelope(rpc), jsonrpc: '1.0' }),
    rpc => ({ ...envelope(rpc), error: { message: token } }), rpc => ({ jsonrpc: '2.0', id: rpc.id }),
    rpc => ({ jsonrpc: '2.0', id: rpc.id, error: { code: -1, message: token } }),
    rpc => ({ ...envelope(rpc), method: 'server/request' }),
    rpc => envelope(rpc, { resultType: 'input_required', content: [] }), rpc => envelope(rpc, { isError: true, content: [{ type: 'text', text: token }] }),
    rpc => envelope(rpc, { content: null }), rpc => envelope(rpc, { content: [null] }),
    rpc => envelope(rpc, { content: [{ type: 'text', text: 1 }] }), rpc => envelope(rpc, { content: [{ type: 'unknown' }] }),
    rpc => envelope(rpc, { content: [], structuredContent: [] }), rpc => envelope(rpc, { content: [], isError: 'false' }),
    rpc => envelope(rpc, { content: [], resultType: null }), rpc => [envelope(rpc)],
  ];
  for (const maker of makers) {
    const h = host({ respond: ({ rpc }) => json(maker(rpc)) });
    await assert.rejects(read(h), error => redacted(error)); assert.equal(h.calls.length, 1);
  }
  const duplicate = host({ respond: ({ rpc }) => stream([`data: ${JSON.stringify(envelope(rpc))}\n\n`, `data: ${JSON.stringify(envelope(rpc))}\n\n`]) });
  await assert.rejects(read(duplicate), error => redacted(error, 'DUPLICATE_RESPONSE'));
  for (const data of ['data: nope\n\n', 'data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n', 'data: {"jsonrpc":"2.0","id":null,"method":"notifications/progress"}\n\n']) {
    await assert.rejects(read(host({ respond: () => stream([data]) })), error => redacted(error));
  }
});

test('network, redirect, HTTP, encoding and content-type failures never retry or leak errors', async () => {
  const respond = [
    () => { throw Error(token); }, () => { throw Object.assign(Error(`READONLY_MCP_${token}`), { code: token }); },
    ...[302, 401, 429, 500].map(status => () => new Response(token, { status })),
    () => ({ ok: true, status: 200, redirected: true, body: { cancel() { throw Error(token); } } }),
    () => new Response(token, { headers: { 'content-type': 'application/json' } }),
    ({ rpc }) => json(envelope(rpc), { 'content-type': 'text/html' }),
    ({ rpc }) => json(envelope(rpc), { 'MCP-Protocol-Version': '2025-06-18' }),
    () => stream([new Uint8Array([0xc3, 0x28])], 'application/json'),
  ];
  for (const mock of respond) {
    const h = host({ respond: mock });
    await assert.rejects(read(h), error => redacted(error));
    assert.equal(h.calls.length, 1); assert.equal(h.effects.length, 1);
  }
});

test('legacy initialization and initialized bodies share the same byte and expiry budgets', async () => {
  for (const failure of ['bytes', 'expiry']) {
    const body = stalled(); body.response.status = 202;
    const h = host({ version: '2025-06-18', timeoutMs: 1_000,
      reserve: effect => ({ ...grant(effect), ...(failure === 'expiry' && effect.rpcMethod === 'notifications/initialized' ? { expiresAt: Date.now() + 25 } : {}) }),
      respond: ({ rpc }) => {
        if (rpc.method === 'initialize') return json(envelope(rpc, { protocolVersion: '2025-06-18', capabilities: {},
          serverInfo: { name: id('server'), version: '1' }, padding: 'a'.repeat(300_000) }));
        if (rpc.method === 'notifications/initialized') return failure === 'bytes'
          ? new Response(' '.repeat(180_000), { status: 202 }) : body.response;
        throw Error('Unexpected tool dispatch');
      } });
    await assert.rejects(within(read(h)), error => redacted(error, failure === 'bytes' ? 'RESPONSE_TOO_LARGE' : 'RESERVATION_EXPIRED'));
    assert.equal(h.calls.length, 2); assert.equal(h.effects.length, 2);
    if (failure === 'expiry') assert.ok(body.counts().canceled > 0);
  }
});

test('deadline is checked after settlement even when timer callbacks have not run', async () => {
  const originalNow = Date.now, initial = originalNow();
  let elapsed = 0;
  Date.now = () => initial + elapsed;
  try {
    const h = host({ timeoutMs: 100 });
    await assert.rejects(h.session.run(() => { elapsed = 101; return 'late'; }), error => redacted(error, 'TIMEOUT'));
    const expiry = host({ reserve: effect => ({ ...grant(effect), expiresAt: Date.now() + 20 }), respond: ({ rpc }) => {
      elapsed += 21;
      return json(envelope(rpc));
    } });
    await assert.rejects(read(expiry), error => redacted(error, 'RESERVATION_EXPIRED'));
  } finally { Date.now = originalNow; }
});

test('a caught branded error cannot be mutated to expose provider text through run', async () => {
  const h = host();
  await assert.rejects(h.session.run(async call => {
    try { await call('unlisted', {}); }
    catch (error) { error.message = token; error.code = token; error.cause = token; throw error; }
  }), error => redacted(error, 'UNSUPPORTED_TOOL'));
  assert.equal(h.effects.length, 0);
});

test('valid non-text content remains data only, without URL or resource followups', async () => {
  const value = { content: [
    { type: 'image', data: 'AA==', mimeType: 'image/png' }, { type: 'audio', data: 'AA==', mimeType: 'audio/wav' },
    { type: 'resource_link', uri: 'https://example.invalid/record', name: id('resource') },
    { type: 'resource', resource: { uri: 'https://example.invalid/attachment', text: id('text') } },
  ] };
  const h = host({ respond: ({ rpc }) => json(envelope(rpc, value)) });
  assert.deepEqual(await read(h), value); assert.equal(h.calls.length, 1);
});
