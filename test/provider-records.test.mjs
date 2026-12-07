import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createNotionClient, projectRecordSnapshot as notionProject } from 'agentic-gateway/connectors/notion';
import { createAirtableClient, projectRecordSnapshot as airtableProject } from 'agentic-gateway/connectors/airtable';
import { projectRecordSnapshot } from 'agentic-gateway/connectors/record-snapshot';

const originalFetch = globalThis.fetch;
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw Error('Unexpected global fetch'); };
after(() => { globalThis.fetch = originalFetch; assert.equal(unexpectedFetches, 0); });
const identifier = prefix => `${prefix}${randomUUID().replaceAll('-', '')}`;
function harness(provider, overrides = {}) {
  const effects = [], requests = [], bearerToken = identifier('syntheticBearer');
  const sourceId = randomUUID(), principalId = randomUUID();
  const resultMapping = { encoding: 'structured', rowsPath: ['window'], keyPath: ['key'], valuesPath: ['values'], hasMorePath: ['more'],
    columns: [{ id: 'title', name: '=Title', kind: 'text', source: 'label' }, { id: 'amount', name: 'Amount', kind: 'number', source: 'amount' }, { id: 'done', name: 'Done', kind: 'boolean', source: 'done' }] };
  const payload = { window: [{ key: identifier('row'), values: { label: '=1+1', amount: 12.75, done: false } },
    { key: identifier('row'), values: { label: null, amount: null, done: null } }], more: false };
  const state = { payload, failure: false, gate: null, started: null, effects, requests, bearerToken };
  const binding = { sourceId, principalId, maxRows: 100, resultMapping,
    ...(provider === 'notion' ? { dataSourceId: randomUUID() }
      : { baseId: identifier('app'), tableId: identifier('tbl'), fieldIds: [identifier('fld')], protocolVersion: '2026-07-28' }),
    reserve(effect) {
      assert.equal(this, binding); effects.push(effect);
      assert.ok(Object.isFrozen(effect)); assert.equal(effect.sourceId, sourceId); assert.equal(effect.principalId, principalId);
      return { effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 60_000, bearerToken };
    }, ...overrides };
  const options = { fetchImpl: async (url, options) => {
    const body = JSON.parse(options.body); requests.push({ url, options, body });
    state.started?.(); if (state.gate) await state.gate;
    if (state.failure) throw Error(`Unsafe ${bearerToken}`);
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    const result = body.method === 'initialize'
      ? { protocolVersion: binding.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'synthetic', version: '0' } }
      : binding.resultMapping.encoding === 'structured'
        ? { content: [], structuredContent: state.payload }
        : { content: [{ type: 'text', text: JSON.stringify(state.payload) }] };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), { headers: { 'content-type': 'application/json' } });
  } };
  const create = () => (provider === 'notion' ? createNotionClient : createAirtableClient)(binding, options);
  return { state, binding, options, create };
}

for (const provider of ['notion', 'airtable']) {
  test(`${provider}: construction is offline, calls are bound read-only and cache is per client`, async () => {
    const { state, binding, create } = harness(provider), client = create();
    assert.deepEqual(Object.keys(client), ['read', 'clear']); assert.equal(state.requests.length, 0);
    const snapshot = await client.read();
    assert.equal(state.requests.length, 1); assert.equal(state.effects.length, 1);
    const { url, options, body } = state.requests[0];
    assert.equal(url, `https://mcp.${provider}.com/mcp`);
    assert.equal(options.method, 'POST'); assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
    assert.equal(body.method, 'tools/call'); assert.equal(state.effects[0].bodyJson, options.body);
    assert.equal(body.params.name, provider === 'notion' ? 'notion-query-data-sources' : 'list_records_for_table');
    assert.deepEqual(body.params.arguments, provider === 'notion'
      ? { mode: 'rows', data_source_url: `collection://${binding.dataSourceId}`, limit: 100 }
      : { baseId: binding.baseId, tableId: binding.tableId, fieldIds: binding.fieldIds, pageSize: 100 });
    assert.equal(snapshot.contract, 'record-query-window/v1'); assert.equal(snapshot.source.provider, provider);
    assert.equal(snapshot.source.principalId, binding.principalId); assert.equal(snapshot.hasMore, false);
    assert.equal(snapshot.textFormat, provider === 'notion' ? 'provider-markdown' : 'plain');
    assert.equal(snapshot.rows[0].title, '=1+1'); assert.equal(snapshot.rows[0].done, false);
    assert.deepEqual(JSON.parse(snapshot.rows[0].id), [provider, binding.sourceId, snapshot.source.collectionId, state.payload.window[0].key]);
    assert.equal(await client.read(), snapshot); assert.equal(state.requests.length, 1);
    const output = projectRecordSnapshot(snapshot, { id: randomUUID(), name: 'Synthetic projection' });
    assert.equal(output.cells[1][0].type, 'text'); assert.equal(output.table.rows[0].id, snapshot.rows[0].id);
    assert.ok(!JSON.stringify({ snapshot, output }).includes(state.bearerToken));
    assert.ok(Object.isFrozen(snapshot.rows[0]));
    const independent = create(); assert.notEqual(await independent.read(), snapshot); assert.equal(state.requests.length, 2);
    client.clear(); assert.notEqual(await client.read(), snapshot); assert.equal(state.requests.length, 3);
    assert.equal(notionProject, projectRecordSnapshot); assert.equal(airtableProject, projectRecordSnapshot);
  });

  test(`${provider}: explicit refresh replaces cache; failed refresh preserves accepted data`, async () => {
    const { state, create } = harness(provider), client = create(), first = await client.read();
    state.payload.window[0].values.label = 'changed';
    assert.equal((await client.read()).rows[0].title, '=1+1');
    const refreshed = await client.read({ refresh: true });
    assert.equal(refreshed.rows[0].title, 'changed'); assert.notEqual(first, refreshed);
    state.failure = true;
    await assert.rejects(client.read({ refresh: true }), error => /^READONLY_MCP_/u.test(error.message) && !error.message.includes(state.bearerToken));
    assert.equal(await client.read(), refreshed); assert.equal(state.requests.length, 3);
  });

  test(`${provider}: in-flight refresh rejects competing acquisition and clear but allows old cache`, async () => {
    const { state, create } = harness(provider), client = create(), first = await client.read();
    let release; state.gate = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { state.started = resolve; });
    const refresh = client.read({ refresh: true }); await started;
    await assert.rejects(client.read({ refresh: true }), /RECORD_BUSY/);
    assert.throws(() => client.clear(), /RECORD_BUSY/); assert.equal(await client.read(), first);
    release(); assert.notEqual(await refresh, first);
  });

  test(`${provider}: business callers cannot override sources, tool, identity, query or endpoint`, async () => {
    const { state, create } = harness(provider), client = create();
    for (const key of ['sourceId', 'principalId', 'tool', 'url', 'endpoint', 'params', 'sql', 'filter', 'token']) {
      await assert.rejects(client.read({ [key]: 'override' }), /RECORD_REQUEST/);
    }
    for (const refresh of [null, 1, 'true']) await assert.rejects(client.read({ refresh }), /RECORD_REQUEST/);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(client.read({}, { signal: controller.signal }), /RECORD_ABORTED/);
    assert.equal(state.requests.length, 0); assert.equal(state.effects.length, 0);
  });

  test(`${provider}: selected scalar shape drift, duplicate keys and missing fields fail without cache poisoning`, async () => {
    const { state, create } = harness(provider), client = create(), first = await client.read(), original = structuredClone(state.payload);
    for (const mutate of [
      value => { delete value.window[0].values.label; }, value => { value.window[0].values.label = { rich: true }; },
      value => { value.window[1].key = value.window[0].key; }, value => { value.window[0].key = 1; },
      value => { value.window[0].values.done = 'false'; }, value => { value.more = 1; },
      value => { value.window = Array.from({ length: 101 }, () => value.window[0]); },
    ]) {
      state.payload = structuredClone(original); mutate(state.payload);
      await assert.rejects(client.read({ refresh: true }), /RECORD_|READONLY_MCP_/);
      assert.equal(await client.read(), first);
    }
  });

  test(`${provider}: response mapping is explicit; unknown continuation stays unknown without polling`, async () => {
    const { state, binding, create } = harness(provider);
    binding.resultMapping.encoding = 'json-text'; binding.resultMapping.hasMorePath = null;
    state.payload.more = true;
    const snapshot = await create().read();
    assert.equal(snapshot.hasMore, null); assert.equal(snapshot.completeness, 'query-window'); assert.equal(state.requests.length, 1);
    binding.resultMapping.hasMorePath = ['more'];
    assert.equal((await create().read()).hasMore, true); assert.equal(state.requests.length, 2);
  });

  test(`${provider}: constructor detaches mappings and request selection`, async () => {
    const { state, binding, create } = harness(provider), client = create();
    const originalId = provider === 'notion' ? binding.dataSourceId : binding.tableId;
    binding.resultMapping.columns[0].source = 'unselected'; binding.maxRows = 1;
    if (provider === 'notion') binding.dataSourceId = randomUUID();
    else { binding.tableId = identifier('tbl'); binding.fieldIds.push(identifier('fld')); }
    const snapshot = await client.read(); assert.equal(snapshot.rows[0].title, '=1+1');
    const args = state.requests[0].body.params.arguments;
    assert.equal(provider === 'notion' ? args.data_source_url : args.tableId, provider === 'notion' ? `collection://${originalId}` : originalId);
    if (provider === 'airtable') assert.equal(args.fieldIds.length, 1);
  });

  test(`${provider}: invalid host bindings and accessors fail before any request`, () => {
    for (const mutate of [
      value => { value.maxRows = 0; }, value => { value.maxRows = 101; }, value => { value.reserve = null; },
      value => { value.endpoint = 'https://example.invalid'; }, value => { value.principalId = ''; },
      value => { value.resultMapping = null; }, value => { value.resultMapping.columns[0].kind = 'formula'; },
      value => { value.resultMapping.rowsPath = ['__proto__']; },
    ]) {
      const { state, binding, create } = harness(provider); mutate(binding);
      assert.throws(create, /RECORD_/); assert.equal(state.requests.length, 0);
    }
    let calls = 0; const { binding, create } = harness(provider);
    Object.defineProperty(binding, 'principalId', { get() { calls++; return 'unexpected'; }, enumerable: true });
    assert.throws(create, /RECORD_ACCESSOR/); assert.equal(calls, 0);
  });
}

test('public entrypoints do not expose unrestricted transport or internal scalar helpers', async () => {
  for (const path of ['readonly-mcp', 'record-snapshot-internal']) {
    await assert.rejects(import(`agentic-gateway/connectors/${path}`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
  }
  assert.deepEqual(Object.keys(await import('agentic-gateway/connectors/record-snapshot')).sort(),
    ['RECORD_LIMITS', 'projectRecordSnapshot', 'validateRecordSnapshot']);
});

test('Airtable legacy protocol is explicitly host-selected and reserves every handshake request', async () => {
  const { state, create } = harness('airtable', { protocolVersion: '2025-06-18' });
  assert.equal((await create().read()).rows.length, 2);
  assert.deepEqual(state.requests.map(({ body }) => body.method), ['initialize', 'notifications/initialized', 'tools/call']);
  assert.equal(state.effects.length, 3);
  assert.deepEqual(state.effects.map(effect => effect.tool), [null, null, 'list_records_for_table']);
});

test('provider identifiers and Airtable explicit protocol cannot be substituted', () => {
  const notion = harness('notion'); notion.binding.dataSourceId = 'https://example.invalid'; assert.throws(notion.create, /RECORD_SOURCE/);
  for (const mutate of [
    value => { delete value.protocolVersion; }, value => { value.protocolVersion = 'latest'; },
    value => { value.baseId = 'wrong'; }, value => { value.tableId = '../wrong'; },
    value => { value.fieldIds = []; }, value => { value.fieldIds.push(value.fieldIds[0]); },
  ]) { const { binding, create } = harness('airtable'); mutate(binding); assert.throws(create, /RECORD_/); }
});
