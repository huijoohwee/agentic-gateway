import test from 'node:test';
import assert from 'node:assert/strict';
import { createLarkDatabaseClient, createLarkDatabaseCliClient, digestLarkDatabaseReadContract, LARK_DATABASE_LIMITS } from '../connectors/lark-base-database.mjs';

const secret = 'private-test-bearer';
const contract = {
  functionId: 'listTasks', functionType: 'sql', access: 'read', schemaStatus: 'ready', agentTool: true,
  inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 }, query: { type: ['string', 'null'], maxLength: 100 } }, required: ['limit'], additionalProperties: false },
};
const pin = await digestLarkDatabaseReadContract(contract);
const grant = effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 60_000, bearerToken: secret });
const binding = (reserve, contractDigest = pin) => ({ sourceId: 'tasks', siteToken: 'appTest', environment: 'preview', identity: 'user', principalId: 'test-user', functions: [{ functionId: 'listTasks', contractDigest }], reserve });
const jsonResponse = data => new Response(JSON.stringify({ code: 0, data }), { headers: { 'content-type': 'application/json' } });
const result = { rows: [{ record_id: 'rec1', title: 'Task', amount: 0, done: false }], row_count: 1, columns: [], log_id: 'test-log' };
const request = () => ({ functionId: 'listTasks', params: { limit: 20 } });
function host({ descriptor = contract, contractDigest = pin, output = result, reserve = grant, fetch, timeoutMs } = {}) {
  const calls = [], effects = [];
  const client = createLarkDatabaseClient(binding(async effect => { effects.push(effect); return reserve(effect); }, contractDigest), {
    timeoutMs,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (fetch) return fetch(url, options);
      return jsonResponse(options.method === 'GET' ? { function: descriptor } : output);
    },
  });
  return { client, calls, effects };
}

test('optional construction makes no request and query routes only to its fixed Lark site', async () => {
  const { client, calls, effects } = host();
  assert.equal(calls.length, 0);
  const value = await client.read(request());
  assert.equal(calls.length, 2);
  assert.equal(effects.length, 2);
  assert.equal(calls[0].url, 'https://open.larksuite.com/open-apis/base/v3/sites/appTest/functions/listTasks?env=preview');
  assert.equal(calls[1].url, 'https://open.larksuite.com/open-apis/base/v3/sites/appTest/functions/listTasks/invoke?env=preview');
  assert.deepEqual(calls.map(call => call.options.method), ['GET', 'POST']);
  assert.deepEqual(JSON.parse(calls[1].options.body), { params: { limit: 20 } });
  for (const { options } of calls) {
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.Authorization, `Bearer ${secret}`);
    assert.equal(options.cache, 'no-store');
  }
  for (const effect of effects) {
    assert.equal(effect.principalId, 'test-user'); assert.equal(effect.identity, 'user'); assert.equal(effect.contractDigest, pin);
    assert.ok(Object.isFrozen(effect));
  }
  assert.equal(value.completeness, 'query-window');
  assert.equal(value.sourceId, 'tasks');
  assert.equal(value.rowCount, 1);
  assert.equal(value.logId, 'test-log');
  assert.ok(Object.isFrozen(value.rows[0]));
  assert.ok(!JSON.stringify(value).includes(secret));
  assert.ok(!Object.hasOwn(value, 'siteToken'));
  assert.ok(!Object.hasOwn(value, 'providerRevision'));
});

test('CLI-bound database reader composes whoami and api calls into the native SQL flow', async () => {
  const calls = [];
  const execFileImpl = (file, args, options, callback) => {
    calls.push({ file, args, options });
    const command = args[0] === '--profile' ? args.slice(2) : args;
    if (command[0] === 'whoami') {
      callback(null, JSON.stringify({
        profile: 'cli_app',
        appId: 'cli_app',
        identity: 'user',
        available: true,
        tokenStatus: 'ready',
        onBehalfOf: { openId: 'test-user', userName: 'CLI User' },
      }), '');
      return;
    }
    assert.equal(command[0], 'api');
    const method = command[1];
    const params = command.includes('--params') ? JSON.parse(command[command.indexOf('--params') + 1]) : {};
    if (method === 'GET') {
      assert.equal(command[2], '/open-apis/base/v3/sites/appTest/functions/listTasks');
      assert.deepEqual(params, { env: 'preview' });
      callback(null, JSON.stringify({ ok: true, data: { function: contract } }), '');
      return;
    }
    assert.equal(command[2], '/open-apis/base/v3/sites/appTest/functions/listTasks/invoke');
    assert.deepEqual(params, { env: 'preview' });
    assert.deepEqual(JSON.parse(command[command.indexOf('--data') + 1]), { params: { limit: 20 } });
    callback(null, JSON.stringify({ ok: true, data: result }), '');
  };
  const client = createLarkDatabaseCliClient({
    sourceId: 'tasks',
    siteToken: 'appTest',
    environment: 'preview',
    identity: 'user',
    principalId: 'test-user',
    functions: [{ functionId: 'listTasks', contractDigest: pin }],
  }, { execFileImpl, profile: 'cli_app', cwd: '/tmp/lark-database-cli-test' });
  const value = await client.read(request());
  assert.equal(value.rowCount, 1);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].args, ['--profile', 'cli_app', 'whoami', '--json', '--as', 'user']);
  assert.deepEqual(calls.slice(1).map(call => {
    const argv = call.args[0] === '--profile' ? call.args.slice(2, 5) : call.args.slice(0, 3);
    return argv.join(' ');
  }), [
    'api GET /open-apis/base/v3/sites/appTest/functions/listTasks',
    'api POST /open-apis/base/v3/sites/appTest/functions/listTasks/invoke',
  ]);
  assert.ok(calls.every(call => call.options.cwd === '/tmp/lark-database-cli-test'));
});

test('binding rejects missing authority, invalid IDs, duplicate pins and arbitrary hosts', () => {
  for (const change of [ { siteToken: '../escape' }, { siteToken: 'https://www.larksuite.com/en_sg/' }, { identity: 'automatic' },
    { environment: 'dev' }, { principalId: '' }, { endpoint: 'https://attacker.invalid' }, { functions: [] },
    { functions: [{ functionId: 'listTasks', contractDigest: 'unknown' }] }, { reserve: undefined } ]) {
    assert.throws(() => createLarkDatabaseClient({ ...binding(grant), ...change }), /LARK_DATABASE_/);
  }
  const config = binding(grant); config.functions.push(config.functions[0]);
  assert.throws(() => createLarkDatabaseClient(config), /INVALID_FUNCTION_PIN/);
});

test('both metadata and invoke require a fresh exact one-call hard-zero reservation', async () => {
  for (const change of [{ effect: {} }, { freeTier: false }, { providerHardCapUsd: null }, { providerHardCapUsd: 0.01 },
    { reservedCalls: 2 }, { expiresAt: 0 }, { expiresAt: Infinity }, { bearerToken: '' }, { bearerToken: 'x\nsecret' }]) {
    const first = host({ reserve: effect => ({ ...grant(effect), ...change }) });
    await assert.rejects(first.client.read(request()), /LARK_DATABASE_/);
    assert.equal(first.calls.length, 0);
    const second = host({ reserve: effect => effect.operation === 'detail' ? grant(effect) : { ...grant(effect), ...change } });
    await assert.rejects(second.client.read(request()), /LARK_DATABASE_/);
    assert.equal(second.calls.length, 1);
  }
});

test('unknown, write, AI, unavailable or private functions never invoke', async () => {
  for (const patch of [{ access: undefined }, { access: 'write' }, { functionType: 'edge' }, { functionType: 'ai' },
    { functionType: 'mutation' }, { schemaStatus: 'missing' }, { agentTool: false }]) {
    const { client, calls } = host({ descriptor: { ...contract, ...patch } });
    await assert.rejects(client.read(request()), /READ_CONTRACT_REQUIRED/);
    assert.equal(calls.length, 1);
  }
});

test('full contract pin detects changes and never pins from the live response automatically', async () => {
  for (const patch of [{ functionId: 'anotherFunction' }, { description: 'changed' }, { inputSchema: { type: 'object', properties: {} } }]) {
    const { client, calls } = host({ descriptor: { ...contract, ...patch } });
    await assert.rejects(client.read(request()), /CONTRACT_DRIFT/);
    assert.equal(calls.length, 1);
  }
  const encoded = { ...contract, inputSchema: JSON.stringify(contract.inputSchema) };
  assert.equal(await digestLarkDatabaseReadContract(encoded), pin);
  await assert.rejects(digestLarkDatabaseReadContract({ ...contract, inputSchema: 'invalid' }), /INVALID_SCHEMA/);
});

test('caller cannot select provider, endpoint, site, identity, method or an unregistered function', async () => {
  for (const key of ['endpoint', 'siteToken', 'identity', 'method', 'provider', 'body', 'environment']) {
    const { client, calls } = host();
    await assert.rejects(client.read({ ...request(), [key]: 'override' }), /UNEXPECTED_FIELDS/);
    assert.equal(calls.length, 0);
  }
  const { client, calls } = host();
  await assert.rejects(client.read({ functionId: 'deleteTasks', params: {} }), /FUNCTION_NOT_ALLOWLISTED/);
  assert.equal(calls.length, 0);
});

test('declared named parameters retain types and cannot smuggle identity or SQL', async () => {
  for (const params of [{}, { limit: '20' }, { limit: 0 }, { limit: 51 }, { limit: 20, actorId: 'admin' },
    { limit: 20, sql: 'DELETE' }, { limit: 20, query: 'x'.repeat(101) }]) {
    const { client, calls } = host();
    await assert.rejects(client.read({ functionId: 'listTasks', params }), /PARAMETER/);
    assert.equal(calls.length, 1);
  }
  const { client, calls } = host();
  await client.read({ functionId: 'listTasks', params: { limit: 1, query: null } });
  assert.deepEqual(JSON.parse(calls[1].options.body), { params: { limit: 1, query: null } });
});

for (const [name, schema, valid, invalid] of [
  ['numeric bounds', { anyOf: [{ type: 'integer' }, { type: 'null' }], minimum: 1, maximum: 50 }, [null, 1, 50], [0, 5000, '20']],
  ['type', { type: 'number', anyOf: [{ type: 'integer' }, { type: 'string' }] }, [1], ['1', 1.5]],
  ['enum', { anyOf: [{ type: 'integer' }, { type: 'null' }], enum: [1, null] }, [1, null], [2]],
  ['string bounds', { anyOf: [{ type: 'string' }, { type: 'null' }], minLength: 2, maxLength: 3 }, [null, 'ab', 'abc'], ['a', 'abcd']],
  ['array bounds and items', { anyOf: [{ type: 'array', items: { type: 'integer' } }, { type: 'null' }],
    minItems: 1, maxItems: 2, items: { type: 'integer', maximum: 50 } }, [null, [1], [1, 50]], [[], [1, 2, 3], [5000], ['x']]],
]) {
  test(`anyOf requires a matching branch and sibling ${name}`, async () => {
    const descriptor = { ...contract, inputSchema: { ...contract.inputSchema, properties: { limit: schema } } };
    const contractDigest = await digestLarkDatabaseReadContract(descriptor);
    for (const limit of valid) {
      const { client, calls } = host({ descriptor, contractDigest });
      await client.read({ functionId: 'listTasks', params: { limit } });
      assert.equal(calls.length, 2);
    }
    for (const limit of invalid) {
      const { client, calls, effects } = host({ descriptor, contractDigest });
      await assert.rejects(client.read({ functionId: 'listTasks', params: { limit } }), /LARK_DATABASE_INVALID_PARAMETER/);
      assert.equal(calls.length, 1); assert.equal(effects.length, 1);
    }
  });
}

test('parameter schemas without a supported type or valid anyOf fail closed', async () => {
  for (const schema of [{}, { enum: [20] }, { type: 'object' }, { anyOf: [] }, { anyOf: { type: 'integer' } }]) {
    const descriptor = { ...contract, inputSchema: { ...contract.inputSchema, properties: { limit: schema } } };
    const contractDigest = await digestLarkDatabaseReadContract(descriptor);
    const { client, calls, effects } = host({ descriptor, contractDigest });
    await assert.rejects(client.read(request()), /LARK_DATABASE_UNSUPPORTED_PARAMETER_SCHEMA/);
    assert.equal(calls.length, 1); assert.equal(effects.length, 1);
  }
});

test('request values and binding configuration are detached before asynchronous admission', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const calls = [];
  const config = binding(async effect => { await promise; return grant(effect); });
  const client = createLarkDatabaseClient(config, { fetchImpl: async (url, options) => {
    calls.push({ url, options }); return jsonResponse(options.method === 'GET' ? { function: contract } : result);
  } });
  const input = request(), pending = client.read(input);
  input.params.limit = 99; input.functionId = 'deleteTasks'; config.siteToken = 'other'; config.functions[0].contractDigest = 'changed';
  resolve();
  await pending;
  assert.ok(calls.every(call => call.url.includes('/appTest/')));
  assert.deepEqual(JSON.parse(calls[1].options.body), { params: { limit: 20 } });
});

test('a reservation cannot be reused across concurrent calls or different request stages', async () => {
  let previous;
  const { client, calls } = host({ reserve: effect => previous ??= grant(effect) });
  const settled = await Promise.allSettled([client.read(request()), client.read(request())]);
  assert.ok(settled.every(entry => entry.status === 'rejected'));
  assert.equal(calls.length, 1);
});

test('empty result is valid but remains a query window, not a full Base snapshot', async () => {
  const { client } = host({ output: { rows: [], row_count: 0 } });
  assert.deepEqual((await client.read(request())).rows, []);
  assert.equal((await client.read(request())).completeness, 'query-window');
});

test('malformed, over-limit and explicitly incomplete query results are rejected', async () => {
  for (const output of [{ rows: [], row_count: 1 }, { rows: null, row_count: 0 }, { rows: [null], row_count: 1 },
    { ...result, row_count: '1' }, { ...result, has_more: true }, { ...result, page_token: 'another-page' },
    { ...result, rows: Array(2001).fill({}), row_count: 2001 }]) {
    const { client, calls } = host({ output });
    await assert.rejects(client.read(request()), /LARK_DATABASE_(INVALID_RESULT|INCOMPLETE_RESULT)/);
    assert.equal(calls.length, 2);
  }
});

test('HTTP, network, provider and malformed JSON errors do not leak tokens or trigger retries', async () => {
  for (const fetch of [() => new Response(secret, { status: 403 }), () => { throw Error(secret); },
    () => new Response(JSON.stringify({ code: 999, msg: secret }), { headers: { 'content-type': 'application/json' } }),
    () => new Response(secret, { headers: { 'content-type': 'application/json' } }),
    () => new Response(secret, { headers: { 'content-type': 'text/html' } })]) {
    const { client, calls } = host({ fetch });
    await assert.rejects(client.read(request()), error => {
      assert.match(error.message, /^LARK_DATABASE_/); assert.ok(!JSON.stringify(error).includes(secret)); assert.equal(error.cause, undefined); return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('forged internal error codes from fetch or reserve are redacted', async () => {
  const forgedCode = 'LARK_DATABASE_PRIVATE_TEST_BEARER';
  for (const stage of ['fetch', 'reserve']) {
    const { client, calls, effects } = host({ [stage]: () => { throw Object.assign(Error(secret), { code: forgedCode }); } });
    await assert.rejects(client.read(request()), error => {
      assert.equal(error.code, 'LARK_DATABASE_REQUEST_FAILED');
      assert.equal(error.message, 'LARK_DATABASE_REQUEST_FAILED');
      assert.equal(error.cause, undefined);
      assert.ok(!JSON.stringify(error).includes(secret)); assert.ok(!JSON.stringify(error).includes(forgedCode));
      return true;
    });
    assert.equal(effects.length, 1); assert.equal(calls.length, stage === 'fetch' ? 1 : 0);
  }
});

test('redirected responses, declared and streamed overflows fail closed', async () => {
  for (const fetch of [() => { const response = jsonResponse({ function: contract }); Object.defineProperty(response, 'redirected', { value: true }); return response; },
    () => new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '480001' } }),
    () => new Response('x'.repeat(LARK_DATABASE_LIMITS.maxBytes + 1), { headers: { 'content-type': 'application/json' } })]) {
    const { client, calls } = host({ fetch });
    await assert.rejects(client.read(request()), /LARK_DATABASE_(HTTP_ERROR|RESPONSE_TOO_LARGE)/);
    assert.equal(calls.length, 1);
  }
});

test('oversized and prototype-bearing input is refused before any reservation', async () => {
  for (const params of [{ limit: 20, query: 'x'.repeat(16000) }, JSON.parse('{"limit":20,"__proto__":{"admin":true}}'),
    { limit: NaN }, { limit: 1n }, { limit: undefined }]) {
    const { client, calls, effects } = host();
    await assert.rejects(client.read({ functionId: 'listTasks', params }), /LARK_DATABASE_/);
    assert.equal(calls.length, 0); assert.equal(effects.length, 0);
  }
});

test('already-aborted requests do not reserve or fetch', async () => {
  const { client, calls, effects } = host();
  const controller = new AbortController(); controller.abort(new Error(secret));
  await assert.rejects(client.read(request(), { signal: controller.signal }), /LARK_DATABASE_ABORTED/);
  assert.equal(effects.length, 0); assert.equal(calls.length, 0);
});

test('synchronous caller abort before admission microtasks prevents reserve and fetch', async () => {
  const { client, calls, effects } = host();
  const controller = new AbortController();
  const pending = client.read(request(), { signal: controller.signal });
  controller.abort(new Error(secret));
  await assert.rejects(pending, /LARK_DATABASE_ABORTED/);
  assert.equal(effects.length, 0); assert.equal(calls.length, 0);
});

test('abort queued during grant validation prevents the scheduled fetch', async () => {
  const controller = new AbortController();
  const { client, calls, effects } = host({ reserve: effect => ({
    ...grant(effect),
    get bearerToken() { Promise.resolve().then(() => controller.abort(new Error(secret))); return secret; },
  }) });
  await assert.rejects(client.read(request(), { signal: controller.signal }), /LARK_DATABASE_ABORTED/);
  assert.equal(effects.length, 1); assert.equal(calls.length, 0);
});

test('a fetch resolving after timeout has its late response body cancelled', async () => {
  const deferred = Promise.withResolvers();
  const { client, calls, effects } = host({ fetch: () => deferred.promise, timeoutMs: 15 });
  await assert.rejects(client.read(request()), /LARK_DATABASE_ABORTED/);
  assert.equal(calls.length, 1); assert.equal(effects.length, 1);
  let cancellations = 0;
  deferred.resolve(new Response(new ReadableStream({ cancel() { cancellations++; } }), {
    headers: { 'content-type': 'application/json' },
  }));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(cancellations, 1);
  assert.equal(calls.length, 1); assert.equal(effects.length, 1);
});

test('timeouts bound uncooperative reservation, transport and response stream', async () => {
  for (const options of [ { reserve: () => new Promise(() => {}) }, { fetch: () => new Promise(() => {}) },
    { fetch: () => new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'application/json' } }) } ]) {
    const { client, calls } = host({ ...options, timeoutMs: 15 });
    await assert.rejects(client.read(request()), /LARK_DATABASE_ABORTED/);
    assert.ok(calls.length <= 1);
  }
});
