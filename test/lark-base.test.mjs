import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createLarkDatabaseWire, LARK_DATABASE_ORIGIN } from '../connectors/lark-base-database-wire.mjs';

const originalFetch = globalThis.fetch;
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw Error('Unexpected global fetch: inject a test transport'); };
after(() => {
  globalThis.fetch = originalFetch;
  assert.equal(unexpectedFetches, 0, `Unexpected global fetch attempts: ${unexpectedFetches}`);
});
const { createLarkBaseClient, createLarkBaseCliClient, LARK_BASE_LIMITS, projectLarkBaseSnapshot } = await import('agentic-gateway/connectors/lark-base');
const id = prefix => `${prefix}_${randomUUID()}`;
const secret = id('test_bearer');
const grant = effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 60_000, bearerToken: secret });
const page = (items, extra = {}) => ({ items, has_more: false, ...extra });
const reply = data => new Response(JSON.stringify({ code: 0, data }), { headers: { 'content-type': 'application/json' } });
function fixture() {
  const fields = [
    { field_id: id('fld'), field_name: 'Title', type: 1 },
    { field_id: id('fld'), field_name: 'Amount', type: 2 },
    { field_id: id('fld'), field_name: 'Done', type: 7 },
  ];
  return {
    fields,
    records: [
      { record_id: id('rec'), fields: { Title: [{ type: 'text', text: '=1+', style: { bold: true } }, { type: 'url', text: '1', link: 'https://example.invalid/test' }], Amount: 0, Done: false } },
      { record_id: id('rec'), fields: {} },
    ],
    binding: { sourceId: id('source'), baseToken: id('base'), tableId: id('tbl'), viewId: id('view'), identity: 'user', principalId: id('principal'), fieldIds: [fields[2].field_id, fields[0].field_id, fields[1].field_id] },
  };
}
function host({ data = fixture(), bindingPatch = {}, reserve = grant, respond, pages, timeoutMs } = {}) {
  const calls = [], effects = [];
  const binding = { ...data.binding, ...bindingPatch, reserve: async effect => { effects.push(effect); return reserve(effect); } };
  const client = createLarkBaseClient(binding, { timeoutMs, fetchImpl: async (url, options) => {
    const call = { url: new URL(url), options, index: calls.length };
    calls.push(call);
    if (respond) return respond(call, data);
    if (pages) { assert.ok(call.index < pages.length, 'Unexpected injected fetch'); return reply(pages[call.index]); }
    return reply(page(options.method === 'GET' ? data.fields : data.records));
  } });
  return { client, binding, calls, effects, data };
}
function frozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) frozen(child);
}
function redacted(error, forbidden = [secret]) {
  assert.match(error.message, /^LARK_DATABASE_/);
  assert.equal(error.cause, undefined);
  for (const value of forbidden) {
    assert.ok(!String(error).includes(value));
    assert.ok(!JSON.stringify(error).includes(value));
  }
  return true;
}

test('public entrypoints expose frozen bounded limits and lazy construction', () => {
  assert.equal(typeof createLarkBaseClient, 'function');
  assert.equal(typeof projectLarkBaseSnapshot, 'function');
  for (const [key, value] of Object.entries({ maxRows: 2000, maxFields: 1000, maxColumns: 64, maxPages: 10, maxRequests: 24, maxBytes: 480000, maxRequestBytes: 16000, timeoutMs: 30000 })) assert.equal(LARK_BASE_LIMITS[key], value, key);
  frozen(LARK_BASE_LIMITS);
  const h = host();
  assert.equal(h.calls.length, 0); assert.equal(h.effects.length, 0);
});

test('shared transport preserves the existing SQL reservation method receiver', async () => {
  const binding = { sourceId: id('source'), siteToken: id('site'), environment: 'production', identity: 'user', principalId: id('principal'),
    reserve(effect) { assert.equal(this.principalId, effect.principalId); assert.equal(this.sourceId, effect.sourceId); return grant(effect); } };
  let calls = 0;
  const request = createLarkDatabaseWire(binding, async () => { calls++; return reply({ accepted: true }); });
  assert.deepEqual(await request({ functionId: id('function'), operation: 'metadata', bodyJson: null, contractDigest: id('digest') },
    { remaining: 480000 }, new AbortController().signal), { accepted: true });
  assert.equal(calls, 1);
});

test('native reader preserves the captured reservation method and its host receiver', async () => {
  const data = fixture();
  let reservations = 0;
  const binding = { ...data.binding, reserve(effect) {
    assert.equal(this, binding); assert.equal(this.principalId, effect.principalId);
    reservations++; return grant(effect);
  } };
  const client = createLarkBaseClient(binding, { fetchImpl: async (_url, options) => reply(page(options.method === 'GET' ? data.fields : data.records)) });
  binding.reserve = () => { throw Error('Replacement must not be called'); };
  assert.equal((await client.read()).rows.length, data.records.length);
  assert.equal(reservations, 3);
});

test('CLI-bound reader composes whoami and api calls into the native lark-base flow', async () => {
  const data = fixture(), calls = [];
  const execFileImpl = (_file, args, options, callback) => {
    calls.push({ args, options });
    const command = args[0] === '--profile' ? args.slice(2) : args;
    if (command[0] === 'whoami') {
      callback(null, JSON.stringify({
        profile: 'cli_app',
        appId: 'cli_app',
        identity: 'user',
        available: true,
        tokenStatus: 'ready',
        onBehalfOf: { openId: data.binding.principalId, userName: 'CLI User' },
      }), '');
      return;
    }
    assert.equal(command[0], 'api');
    const method = command[1];
    const params = command.includes('--params') ? JSON.parse(command[command.indexOf('--params') + 1]) : {};
    if (method === 'GET') {
      assert.equal(command[2], `/open-apis/bitable/v1/apps/${data.binding.baseToken}/tables/${data.binding.tableId}/fields`);
      assert.deepEqual(params, { page_size: '100' });
      callback(null, JSON.stringify({ ok: true, data: page(data.fields) }), '');
      return;
    }
    assert.equal(command[2], `/open-apis/bitable/v1/apps/${data.binding.baseToken}/tables/${data.binding.tableId}/records/search`);
    assert.deepEqual(params, { page_size: '500' });
    const body = JSON.parse(command[command.indexOf('--data') + 1]);
    assert.deepEqual(body.field_names, ['Done', 'Title', 'Amount']);
    assert.equal(body.view_id, data.binding.viewId);
    callback(null, JSON.stringify({ ok: true, data: page(data.records) }), '');
  };
  const client = createLarkBaseCliClient({
    sourceId: data.binding.sourceId,
    baseToken: data.binding.baseToken,
    tableId: data.binding.tableId,
    viewId: data.binding.viewId,
    principalId: data.binding.principalId,
    fieldIds: data.binding.fieldIds,
  }, { execFileImpl, profile: 'cli_app', cwd: '/tmp/lark-base-cli-test' });
  const snapshot = await client.read();
  assert.equal(snapshot.rows.length, data.records.length);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0].args, ['--profile', 'cli_app', 'whoami', '--json', '--as', 'user']);
  assert.deepEqual(calls.slice(1).map(call => {
    const argv = call.args[0] === '--profile' ? call.args.slice(2, 5) : call.args.slice(0, 3);
    return argv.join(' ');
  }), [
    `api GET /open-apis/bitable/v1/apps/${data.binding.baseToken}/tables/${data.binding.tableId}/fields`,
    `api POST /open-apis/bitable/v1/apps/${data.binding.baseToken}/tables/${data.binding.tableId}/records/search`,
    `api GET /open-apis/bitable/v1/apps/${data.binding.baseToken}/tables/${data.binding.tableId}/fields`,
  ]);
  assert.ok(calls.every(call => call.options.cwd === '/tmp/lark-base-cli-test'));
});

test('paginates schema, records and schema again with exact fresh one-call effects', async () => {
  const data = fixture(), fieldCursor = id('cursor'), recordCursor = id('cursor');
  const schemas = [page(data.fields.slice(0, 2), { has_more: true, page_token: fieldCursor, total: 3 }), page(data.fields.slice(2), { total: 3 })];
  const h = host({ data, pages: [...schemas, page(data.records.slice(0, 1), { has_more: true, page_token: recordCursor, total: 2 }), page(data.records.slice(1), { total: 2 }), ...schemas] });
  const snapshot = await h.client.read();
  assert.deepEqual(h.calls.map(c => c.options.method), ['GET', 'GET', 'POST', 'POST', 'GET', 'GET']);
  assert.equal(h.effects.length, 6); assert.equal(new Set(h.effects).size, 6);
  for (const [index, { url, options }] of h.calls.entries()) {
    const records = options.method === 'POST';
    assert.equal(url.origin, LARK_DATABASE_ORIGIN);
    assert.equal(url.pathname, `/open-apis/bitable/v1/apps/${data.binding.baseToken}/tables/${data.binding.tableId}/${records ? 'records/search' : 'fields'}`);
    assert.equal(url.searchParams.get('page_size'), records ? '500' : '100');
    assert.equal(url.searchParams.get('page_token'), [1, 5].includes(index) ? fieldCursor : index === 3 ? recordCursor : null);
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit'); assert.equal(options.cache, 'no-store');
    assert.equal(new Headers(options.headers).get('Authorization'), `Bearer ${secret}`);
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(h.effects[index], { provider: 'lark', ...Object.fromEntries(['sourceId', 'baseToken', 'tableId', 'viewId', 'identity', 'principalId'].map(key => [key, data.binding[key]])), operation: records ? 'records' : 'fields', endpoint: url.href, method: options.method, bodyJson: records ? options.body : null });
    frozen(h.effects[index]);
    if (records) {
      assert.deepEqual(JSON.parse(options.body).field_names, ['Done', 'Title', 'Amount']);
      assert.equal(JSON.parse(options.body).view_id, data.binding.viewId);
    } else assert.equal(options.body, undefined);
  }
  assert.equal(snapshot.contract, 'record-snapshot/v1');
  assert.deepEqual(snapshot.source, { provider: 'lark-base', ...Object.fromEntries(['sourceId', 'tableId', 'viewId', 'identity', 'principalId'].map(key => [key, data.binding[key]])) });
  assert.ok(Number.isFinite(Date.parse(snapshot.fetchedAt)));
  assert.equal(snapshot.completeness, 'query-window'); assert.equal(snapshot.transactionallyConsistent, false);
  const [text, number, boolean] = data.fields.map(field => field.field_id);
  assert.deepEqual(snapshot.columns, [{ id: boolean, name: 'Done', kind: 'boolean' }, { id: text, name: 'Title', kind: 'text' }, { id: number, name: 'Amount', kind: 'number' }]);
  const rowId = record => `${data.binding.sourceId}:${data.binding.tableId}:${record.record_id}`;
  assert.deepEqual(snapshot.rows, [{ id: rowId(data.records[0]), [boolean]: false, [text]: '=1+1', [number]: 0 }, { id: rowId(data.records[1]), [boolean]: null, [text]: null, [number]: null }]);
  assert.deepEqual(snapshot.rawRecords, [{ id: rowId(data.records[0]), fields: { [boolean]: false, [text]: data.records[0].fields.Title, [number]: 0 } }, { id: rowId(data.records[1]), fields: { [boolean]: null, [text]: null, [number]: null } }]);
  assert.deepEqual(snapshot.losses, [{ fieldId: text, kind: 'rich-text-display' }]);
  frozen(snapshot);
  for (const sensitive of [secret, data.binding.baseToken]) assert.ok(!JSON.stringify(snapshot).includes(sensitive));
  assert.throws(() => { snapshot.rawRecords[0].fields[text][0].style.bold = false; }, TypeError);
  assert.throws(() => { snapshot.rows[0][text] = 'changed'; }, TypeError);
});

test('fieldNames selection resolves names to field ids and preserves request order', async () => {
  const data = fixture();
  const names = ['Title', 'Amount', 'Done'];
  const binding = { ...data.binding, fieldIds: undefined, fieldNames: names };
  let fetchCount = 0;
  const client = createLarkBaseClient({ ...binding, reserve: grant }, { fetchImpl: async (url, options) => {
    fetchCount++;
    if (options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body).field_names, names);
    }
    return reply(page(options.method === 'GET' ? data.fields : data.records));
  } });
  const snapshot = await client.read();
  assert.equal(fetchCount, 3);
  assert.deepEqual(snapshot.columns.map(column => column.name), names);
  assert.deepEqual(snapshot.columns.map(column => column.id), [data.fields[0].field_id, data.fields[1].field_id, data.fields[2].field_id]);
  assert.equal(snapshot.rows.length, data.records.length);
});

test('exactly one of fieldIds or fieldNames must be provided', () => {
  const data = fixture();
  assert.throws(() => createLarkBaseClient({ ...data.binding, fieldNames: ['Title'], reserve: grant }), /LARK_DATABASE_INVALID_FIELDS/);
  assert.throws(() => createLarkBaseClient({ ...data.binding, fieldIds: undefined, reserve: grant }), /LARK_DATABASE_INVALID_FIELDS/);
});

test('optional view is null in effects and source, omitted from search; empty windows are valid', async () => {
  const data = fixture(); delete data.binding.viewId; data.records = [];
  const h = host({ data }), value = await h.client.read();
  assert.deepEqual(value.rows, []); assert.deepEqual(value.rawRecords, []); assert.deepEqual(value.losses, []);
  assert.equal(value.source.viewId, null);
  assert.ok(h.effects.every(effect => effect.viewId === null));
  assert.equal(Object.hasOwn(JSON.parse(h.calls[1].options.body), 'view_id'), false);
});

test('cache is referentially stable; refresh resolves renamed fields freshly; clear invalidates', async () => {
  const h = host(), first = await h.client.read();
  assert.equal(await h.client.read(), first); assert.equal(h.calls.length, 3);
  h.data.fields[0].field_name = 'Renamed';
  h.data.records[0].fields.Renamed = 'fresh'; delete h.data.records[0].fields.Title;
  const next = await h.client.read({ refresh: true });
  assert.notEqual(next, first); assert.equal(next.rows[0][h.data.fields[0].field_id], 'fresh');
  assert.equal(first.rows[0][h.data.fields[0].field_id], '=1+1');
  assert.deepEqual(JSON.parse(h.calls[4].options.body).field_names, ['Done', 'Renamed', 'Amount']);
  await h.client.clear();
  assert.notEqual(await h.client.read(), next); assert.equal(h.calls.length, 9);
});

test('failed refresh retains old snapshot and cache is isolated across clients and principals', async () => {
  let fail = false;
  const h = host({ respond: ({ options }, data) => { if (fail) throw Error(secret); return reply(page(options.method === 'GET' ? data.fields : data.records)); } });
  const first = await h.client.read(); fail = true;
  await assert.rejects(h.client.read({ refresh: true }), redacted);
  assert.equal(await h.client.read(), first); assert.equal(h.calls.length, 4);
  const other = host({ data: h.data, bindingPatch: { principalId: id('principal') } });
  const value = await other.client.read();
  assert.notEqual(value, first); assert.notEqual(value.source.principalId, first.source.principalId);
  assert.equal(other.calls.length, 3); await other.client.clear();
  assert.equal(await h.client.read(), first);
});

test('concurrent refresh and clear reject BUSY without extra reservations', async () => {
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const h = host({ reserve: async effect => { entered.resolve(); await release.promise; return grant(effect); } });
  const pending = h.client.read({ refresh: true }); await entered.promise;
  await assert.rejects(h.client.read({ refresh: true }), /LARK_DATABASE_.*BUSY/);
  await assert.rejects(Promise.resolve().then(() => h.client.clear()), /LARK_DATABASE_.*BUSY/);
  assert.equal(h.effects.length, 1); assert.equal(h.calls.length, 0);
  release.resolve(); await pending; assert.equal(h.calls.length, 3);
});

test('binding and field selection detach before asynchronous admission', async () => {
  const release = Promise.withResolvers();
  const h = host({ reserve: async effect => { await release.promise; return grant(effect); } });
  const expected = structuredClone(h.data.binding), pending = h.client.read();
  h.binding.baseToken = id('other'); h.binding.tableId = id('other'); h.binding.principalId = id('other');
  h.binding.fieldIds.reverse(); h.binding.fieldIds.push(id('other'));
  release.resolve(); const value = await pending;
  assert.equal(value.source.tableId, expected.tableId); assert.equal(value.source.principalId, expected.principalId);
  assert.deepEqual(value.columns.map(column => column.id), expected.fieldIds);
  assert.ok(h.calls.every(call => call.url.pathname.includes(expected.baseToken)));
});

test('invalid bindings and caller authority overrides fail closed before effects', async () => {
  const data = fixture();
  for (const bindingPatch of [{ baseToken: '../escape' }, { tableId: 'https://example.invalid' }, { identity: 'bot' }, { principalId: '' }, { fieldIds: [] }, { fieldIds: ['id'] }, { fieldIds: [data.fields[0].field_id, data.fields[0].field_id] }, { fieldIds: Array.from({ length: 65 }, () => id('fld')) }, { endpoint: 'https://example.invalid' }]) {
    assert.throws(() => host({ data, bindingPatch }), /LARK_DATABASE_/);
  }
  assert.throws(() => createLarkBaseClient({ ...data.binding, reserve: undefined }, { fetchImpl: async () => { throw Error('Unexpected injected fetch'); } }), /LARK_DATABASE_/);
  for (const patch of [{ refresh: 'true' }, ...['sourceId', 'baseToken', 'tableId', 'viewId', 'fieldIds', 'identity', 'principalId', 'method', 'endpoint', 'body'].map(key => ({ [key]: 'override' }))]) {
    const h = host(); await assert.rejects(h.client.read(patch), /LARK_DATABASE_/);
    assert.equal(h.effects.length, 0); assert.equal(h.calls.length, 0);
  }
});

test('every phase demands an exact fresh hard-zero one-call grant', async () => {
  const invalid = [{ effect: {} }, { freeTier: false }, { providerHardCapUsd: null }, { providerHardCapUsd: 0.01 }, { reservedCalls: 0 }, { reservedCalls: 2 }, { expiresAt: 0 }, { expiresAt: Infinity }, { bearerToken: '' }, { bearerToken: 'test\nbearer' }];
  for (const phase of [0, 1, 2]) for (const patch of invalid) {
    let reservations = 0;
    const h = host({ reserve: effect => reservations++ === phase ? { ...grant(effect), ...patch } : grant(effect) });
    await assert.rejects(h.client.read(), /LARK_DATABASE_/);
    assert.equal(h.calls.length, phase); assert.equal(h.effects.length, phase + 1);
  }
  let previous;
  const h = host({ reserve: effect => previous ??= grant(effect) });
  await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 1);
  const copy = host({ reserve: effect => ({ ...grant(effect), effect: { ...effect } }) });
  await assert.rejects(copy.client.read(), /LARK_DATABASE_/); assert.equal(copy.calls.length, 0);
});

test('selected schema must exist, be unique and use supported field types', async () => {
  for (const mutate of [d => d.fields.pop(), d => d.fields.push({ ...d.fields[0] }), d => { d.fields[1].field_name = d.fields[0].field_name; }, d => { delete d.fields[0].field_id; }, d => { delete d.fields[0].field_name; }, d => { delete d.fields[0].type; }, ...[3, 5, 17, 20, 21, 99, '1'].map(type => d => { d.fields[0].type = type; })]) {
    const data = fixture(); mutate(data); const h = host({ data });
    await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 1);
  }
});

test('checks selected names and types before and after records but ignores unselected drift', async () => {
  for (const patch of [{ field_name: 'Changed' }, { type: 2 }]) {
    const data = fixture(), afterFields = structuredClone(data.fields); Object.assign(afterFields[0], patch);
    const h = host({ data, pages: [page(data.fields), page(data.records), page(afterFields)] });
    await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 3);
  }
  const data = fixture(), extra = { field_id: id('unselected'), field_name: 'Unselected', type: 99 };
  const h = host({ data, pages: [page([...data.fields, extra]), page(data.records), page([...data.fields, { ...extra, field_name: 'Different', type: 20 }])] });
  assert.equal((await h.client.read()).columns.length, 3);
});

test('selected names obey the downstream byte and safe identity contract before search', async () => {
  for (const name of [' ', 'constructor ', '\ud800', '漢'.repeat(342)]) {
    const data = fixture(); data.fields[0].field_name = name;
    const h = host({ data }); await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 1);
  }
  const data = fixture(); data.fields[1].field_name = `${data.fields[0].field_name} `;
  await assert.rejects(host({ data }).client.read(), /LARK_DATABASE_/);
  for (const principalId of [' ', 'constructor', '\ud800']) assert.throws(() => host({ bindingPatch: { principalId } }), /LARK_DATABASE_/);
});

test('full selected field metadata changes are schema drift even when id, name and kind match', async () => {
  const data = fixture(); data.fields[0].property = { test: 'before' };
  const afterFields = structuredClone(data.fields); afterFields[0].property.test = 'after';
  const h = host({ data, pages: [page(data.fields), page(data.records), page(afterFields)] });
  await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 3);
});

for (const phase of ['fields', 'records']) test(`malformed ${phase} pages fail closed`, async () => {
  for (const malformed of [{}, { items: [], has_more: 'false' }, { items: null, has_more: false }, { items: [], has_more: true }, { items: [], has_more: true, page_token: 7 }, page([], { total: 1 }), page([], { total: '0' }), page([], { total: -1 })]) {
    const data = fixture(), h = host({ data, pages: phase === 'fields' ? [malformed] : [page(data.fields), malformed] });
    await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, phase === 'fields' ? 1 : 2);
  }
});

for (const phase of ['fields', 'records']) test(`${phase} pagination refuses repeated/looping cursors, duplicate IDs and changing totals`, async () => {
  for (const failure of ['cursor-repeat', 'cursor-loop', 'duplicate', 'total']) {
    const data = fixture(), items = phase === 'fields' ? data.fields : [...data.records, { record_id: id('rec'), fields: {} }];
    const cursor = id('cursor'), second = id('cursor');
    const pages = [page([items[0]], { has_more: true, page_token: cursor, total: 3 }),
      page([failure === 'duplicate' ? items[0] : items[1]], { has_more: failure !== 'duplicate', page_token: failure === 'cursor-repeat' ? cursor : second, total: failure === 'total' ? 4 : 3 }),
      page([items[2]], { has_more: true, page_token: cursor, total: 3 })];
    if (failure === 'duplicate') pages.splice(0, pages.length,
      page([items[0]], { has_more: true, page_token: cursor, total: 4 }),
      page([items[0], ...items.slice(1)], { total: 4 }));
    if (phase === 'records') pages.unshift(page(data.fields));
    const h = host({ data, pages }); await assert.rejects(h.client.read(), /LARK_DATABASE_/);
    assert.ok(h.calls.length <= pages.length);
  }
});

test('record IDs, selected keys and scalar kinds are strict with no coercion', async () => {
  const bad = [r => { delete r.record_id; }, r => { r.record_id = 1; }, r => { r.record_id = ''; }, r => { r.fields = null; }, r => { r.fields.Extra = 'unselected'; },
    ...[1, false, {}, [{ type: 'mention', text: 'x' }], [{ type: 'text', text: 1 }]].map(value => r => { r.fields.Title = value; }),
    ...['1', true, [], {}].map(value => r => { r.fields.Amount = value; }), ...['false', 0, 1, []].map(value => r => { r.fields.Done = value; })];
  for (const mutate of bad) {
    const data = fixture(); mutate(data.records[0]); const h = host({ data });
    await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 2);
  }
  const data = fixture(); data.records.push(structuredClone(data.records[0]));
  await assert.rejects(host({ data }).client.read(), /LARK_DATABASE_/);
  const numeric = host({ respond: ({ options }, d) => options.method === 'GET' ? reply(page(d.fields)) : new Response(JSON.stringify({ code: 0, data: page([{ record_id: id('rec'), fields: { Amount: 'NONFINITE' } }]) }).replace('"NONFINITE"', '1e400'), { headers: { 'content-type': 'application/json' } }) });
  await assert.rejects(numeric.client.read(), /LARK_DATABASE_/);
});

test('plain and rich empty text, finite numbers and booleans retain exact scalar meaning', async () => {
  const data = fixture(); data.records = ['', '001', 'false', '=1+1', [], [{ type: 'text', text: '' }]].map((Title, index) => ({ record_id: id('rec'), fields: { Title, Amount: index ? -12.75 : 0, Done: index > 0 } }));
  const snapshot = await host({ data }).client.read(), text = data.fields[0].field_id;
  assert.deepEqual(snapshot.rows.map(row => row[text]), ['', '001', 'false', '=1+1', '', '']);
  assert.deepEqual(snapshot.losses, [{ fieldId: text, kind: 'rich-text-display' }]);
});

function compact(rows = 0, fields = 1) {
  const data = fixture(); data.binding.sourceId = 'test_source'; data.binding.tableId = 'test_table';
  data.fields = Array.from({ length: fields }, (_, index) => ({ field_id: `f${index}`, field_name: `Field${index}`, type: 1 }));
  data.binding.fieldIds = ['f0']; data.records = Array.from({ length: rows }, (_, index) => ({ record_id: `r${index}`, fields: {} }));
  return data;
}
function paginated({ url, options }, data) {
  const items = options.method === 'GET' ? data.fields : data.records, size = options.method === 'GET' ? 100 : 500;
  const start = Number(url.searchParams.get('page_token') ?? 0), end = start + size;
  return reply(page(items.slice(start, end), { total: items.length, has_more: end < items.length, ...(end < items.length ? { page_token: String(end) } : {}) }));
}

test('row and field limits are inclusive, never silently truncate', async () => {
  for (const [rows, fields] of [[2000, 1], [0, 1000]]) {
    const h = host({ data: compact(rows, fields), respond: paginated });
    assert.equal((await h.client.read()).rows.length, rows); assert.ok(h.calls.length <= 24);
  }
  for (const [rows, fields] of [[2001, 1], [0, 1001]]) {
    const h = host({ data: compact(rows, fields), respond: paginated });
    await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.ok(h.calls.length <= 24);
  }
});

test('phase page cap and whole-read request cap stop before excess reservations', async () => {
  const data = compact(11, 10);
  const recordPages = data.records.map((record, i) => page([record], { has_more: i < 10, ...(i < 10 ? { page_token: `next${i}` } : {}) }));
  const h = host({ data, pages: [page(data.fields), ...recordPages, page(data.fields)] });
  await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 11); assert.equal(h.effects.length, 11);
  const fields = data.fields.map((field, i) => page([field], { has_more: i < 9, ...(i < 9 ? { page_token: `field${i}` } : {}) }));
  const records = data.records.slice(0, 5).map((record, i) => page([record], { has_more: i < 4, ...(i < 4 ? { page_token: `record${i}` } : {}) }));
  const capped = host({ data, pages: [...fields, ...records, ...fields] });
  await assert.rejects(capped.client.read(), /LARK_DATABASE_/); assert.equal(capped.calls.length, 24); assert.equal(capped.effects.length, 24);
});

test('64 selected columns are admitted with no unselected columns projected', async () => {
  const data = compact(0, 64); data.binding.fieldIds = data.fields.map(field => field.field_id).reverse();
  const h = host({ data }), snapshot = await h.client.read();
  assert.equal(snapshot.columns.length, 64); assert.deepEqual(snapshot.columns.map(column => column.id), data.binding.fieldIds);
  assert.equal(h.calls.length, 3);
});

test('request body byte limit blocks records before reservation', async () => {
  const data = compact(0, 64); data.binding.fieldIds = data.fields.map(field => field.field_id);
  data.fields.forEach((field, i) => { field.field_name = `${i}_${'x'.repeat(300)}`; });
  const h = host({ data }); await assert.rejects(h.client.read(), /LARK_DATABASE_/);
  assert.equal(h.calls.length, 1); assert.equal(h.effects.length, 1);
});

test('response bytes are bounded for declared, streamed and cumulative bodies', async () => {
  for (const respond of [() => new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '480001' } }), () => new Response('x'.repeat(480001), { headers: { 'content-type': 'application/json' } })]) {
    const h = host({ respond }); await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 1);
  }
  const data = compact(0); data.fields[0].description = 'x'.repeat(250000);
  const h = host({ data }); await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 3);
});

test('HTTP, provider, JSON, transport and forged errors are redacted without retries', async () => {
  const forged = `LARK_DATABASE_${id('private')}`;
  for (const respond of [() => new Response(secret, { status: 429 }), () => new Response(secret, { status: 503 }), () => { throw Object.assign(Error(secret), { code: forged }); }, () => new Response(JSON.stringify({ code: 999, msg: secret }), { headers: { 'content-type': 'application/json' } }), () => new Response(secret, { headers: { 'content-type': 'application/json' } }), () => new Response(secret, { headers: { 'content-type': 'text/html' } })]) {
    const h = host({ respond }); await assert.rejects(h.client.read(), error => redacted(error, [secret, forged])); assert.equal(h.calls.length, 1);
  }
  const h = host({ reserve: () => { throw Object.assign(Error(secret), { code: forged }); } });
  await assert.rejects(h.client.read(), error => redacted(error, [secret, forged])); assert.equal(h.calls.length, 0);
});

test('redirect responses fail closed, never forwarding authorization', async () => {
  for (const respond of [() => new Response(null, { status: 302, headers: { location: 'https://example.invalid/redirect' } }), (_call, data) => { const response = reply(page(data.fields)); Object.defineProperty(response, 'redirected', { value: true }); return response; }]) {
    const h = host({ respond }); await assert.rejects(h.client.read(), /LARK_DATABASE_/); assert.equal(h.calls.length, 1);
  }
});

test('aborted calls reserve nothing; abort during reservation is redacted and releases BUSY', async () => {
  const controller = new AbortController(); controller.abort(Error(secret));
  const h = host(); await assert.rejects(h.client.read({}, { signal: controller.signal }), error => { redacted(error); assert.match(error.message, /ABORTED/); return true; });
  assert.equal(h.effects.length, 0); assert.equal(h.calls.length, 0);
  const entered = Promise.withResolvers(), release = Promise.withResolvers(), active = new AbortController();
  const pendingHost = host({ reserve: async effect => { entered.resolve(); await release.promise; return grant(effect); } });
  const pending = pendingHost.client.read({}, { signal: active.signal }); await entered.promise; active.abort(Error(secret));
  await assert.rejects(pending, /LARK_DATABASE_.*ABORTED/); release.resolve(); await pendingHost.client.clear();
  assert.equal(pendingHost.calls.length, 0);
});

test('one deadline bounds reservation, fetch, response stream and all phases together', async () => {
  const keepAlive = setTimeout(() => {}, 2000);
  try {
    for (const options of [{ reserve: () => new Promise(() => {}) }, { respond: () => new Promise(() => {}) }, { respond: () => new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'application/json' } }) }, { respond: async ({ options }, data) => { await new Promise(resolve => setTimeout(resolve, 20)); return reply(page(options.method === 'GET' ? data.fields : data.records)); } }]) {
      const h = host({ ...options, timeoutMs: 35 });
      await assert.rejects(h.client.read(), error => { redacted(error); assert.match(error.message, /ABORTED/); return true; });
      assert.ok(h.calls.length <= 2); await h.client.clear();
    }
  } finally { clearTimeout(keepAlive); }
});

test('a late transport response after timeout is cancelled without retry', async () => {
  const deferred = Promise.withResolvers(), keepAlive = setTimeout(() => {}, 1000);
  try {
    const h = host({ respond: () => deferred.promise, timeoutMs: 15 });
    await assert.rejects(h.client.read(), /LARK_DATABASE_.*ABORTED/);
    let cancellations = 0;
    deferred.resolve(new Response(new ReadableStream({ cancel() { cancellations++; } }), { headers: { 'content-type': 'application/json' } }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(cancellations, 1); assert.equal(h.calls.length, 1); assert.equal(h.effects.length, 1);
  } finally { clearTimeout(keepAlive); }
});
