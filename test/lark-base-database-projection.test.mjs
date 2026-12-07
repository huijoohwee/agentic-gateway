import assert from 'node:assert/strict';
import test from 'node:test';
import { LARK_DATABASE_PROJECTION_LIMITS as limits, projectLarkDatabaseResult } from '../connectors/lark-base-database-projection.mjs';
import { serializeRecordView } from '../transfer/record-export.mjs';
import { createLarkDatabaseClient, digestLarkDatabaseReadContract } from 'agentic-gateway/connectors/lark-base-database';

const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;
const resultFor = rows => ({
  provider: 'lark', logId: null,
  sourceId: 'source-1', functionId: 'function-1', fetchedAt: '2026-12-07T12:34:56.123+08:00',
  completeness: 'query-window', rows, rowCount: rows.length,
});
function fixture() {
  return {
    mapping: { id: 'orders', name: 'Orders', key: 'record_key', columns: [
      { id: 'title', name: 'Title', source: 'label', kind: 'text' },
      { id: 'total', name: 'Total', source: 'amount', kind: 'number' },
      { id: 'active', name: 'Active', source: 'enabled', kind: 'boolean' },
    ] },
    result: resultFor([
      { record_key: 'rec:001', label: '=1+1', amount: -0, enabled: false },
      { record_key: 'rec:002', label: null, amount: null, enabled: null },
      { record_key: 'rec:003', label: '001', amount: 12.75, enabled: true },
    ]),
  };
}
function textFixture(values = ['']) {
  return {
    mapping: { id: 'texts', name: 'Texts', key: 'key', columns: [{ id: 'value', name: 'Value', source: 'text', kind: 'text' }] },
    result: resultFor(values.map((text, index) => ({ key: `row-${index}`, text }))),
  };
}
function project({ result, mapping }) { return projectLarkDatabaseResult(result, mapping); }
function rejectsMutation(mutate, pattern) {
  const data = fixture();
  mutate(data);
  assert.throws(() => project(data), pattern);
}
function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) assertFrozen(child);
}

test('client output projects directly through public package entrypoints', async () => {
  const { projectLarkDatabaseResult: projectResult } = await import('agentic-gateway/connectors/lark-base-database-projection');
  const descriptor = { functionId: 'listRows', functionType: 'sql', access: 'read', schemaStatus: 'ready', agentTool: true,
    inputSchema: { type: 'object', properties: {} } };
  const contractDigest = await digestLarkDatabaseReadContract(descriptor);
  const data = fixture();
  const client = createLarkDatabaseClient({ sourceId: 'tasks', siteToken: 'appFixture', environment: 'preview', identity: 'user',
    principalId: 'test-user', functions: [{ functionId: 'listRows', contractDigest }],
    reserve: effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 30_000, bearerToken: 'fixture-token' }) },
  { fetchImpl: async (_url, options) => new Response(JSON.stringify({ code: 0, data: options.method === 'GET'
    ? { function: descriptor } : { rows: data.result.rows, row_count: data.result.rowCount, log_id: 'fixture-log' } }),
  { headers: { 'content-type': 'application/json' } }) });
  const result = await client.read({ functionId: 'listRows', params: {} });
  const output = projectResult(result, data.mapping);
  assert.equal(output.table.rows[0].title, '=1+1');
  assert.equal(output.provenance.sourceId, 'tasks');
  assert.equal(output.provenance.completeness, 'query-window');
  assert.ok(!JSON.stringify(output).includes('fixture-token'));
});

test('projects ordered flat Base/Sheets tables, typed matrix and scalar record view without loss', () => {
  const { result, mapping } = fixture();
  const output = projectLarkDatabaseResult(result, mapping);
  assert.deepEqual(output.table, {
    id: 'orders', name: 'Orders', primaryKey: 'id',
    columns: [{ id: 'title', name: 'Title', kind: 'text' }, { id: 'total', name: 'Total', kind: 'number' }, { id: 'active', name: 'Active', kind: 'boolean' }],
    rows: [{ id: 'rec:001', title: '=1+1', total: -0, active: false }, { id: 'rec:002', title: null, total: null, active: null }, { id: 'rec:003', title: '001', total: 12.75, active: true }],
  });
  assert.deepEqual(output.cells, [
    [{ type: 'text', value: 'Title' }, { type: 'text', value: 'Total' }, { type: 'text', value: 'Active' }],
    [{ type: 'text', value: '=1+1' }, { type: 'number', value: -0 }, { type: 'boolean', value: false }],
    [null, null, null],
    [{ type: 'text', value: '001' }, { type: 'number', value: 12.75 }, { type: 'boolean', value: true }],
  ]);
  assert.deepEqual(output.view, { name: 'Orders', columns: [{ name: 'Title' }, { name: 'Total' }, { name: 'Active' }], rows: [
    { cells: ['=1+1', -0, false] }, { cells: [null, null, null] }, { cells: ['001', 12.75, true] },
  ] });
  assert.deepEqual(output.provenance, { sourceId: result.sourceId, functionId: result.functionId, fetchedAt: result.fetchedAt, completeness: 'query-window' });
  const reversed = projectLarkDatabaseResult({ ...result, rows: [...result.rows].reverse() }, mapping);
  assert.deepEqual(reversed.table.rows.map(row => row.id), ['rec:003', 'rec:002', 'rec:001']);
  assert.deepEqual(Object.keys(output), ['table', 'cells', 'view', 'provenance']);
});

test('wraps all external text including headers, empty strings, quotes and numeric/boolean-looking text', () => {
  const values = ['', 'true', 'FALSE', '-2', '1e3', "'literal", '=1+1', '汉字😀', 'line\r\nnext'];
  const data = textFixture(values);
  data.mapping.columns[0].name = '=SUM(A1:A2)';
  const output = project(data);
  assert.deepEqual(output.cells, [data.mapping.columns[0].name, ...values].map(value => [{ type: 'text', value }]));
  assert.deepEqual(output.view.rows.map(row => row.cells[0]), values);
  assert.deepEqual(output.table.rows.map(row => row.value), values);
});

test('reuses record serializers for formula-safe CSV and escaped Markdown without changing source text', () => {
  const values = ['=1+1', '+CMD()', '-2+3', '@SUM(A1)', '\t=1+1', '<script>x</script>|[x](javascript:bad)\n`*', 'a,"b"'];
  const data = textFixture(values);
  data.mapping.columns[0].name = '=Header';
  const output = project(data);
  const csv = serializeRecordView(output.view, 'csv');
  assert.ok(csv.startsWith('"\'=Header"\r\n'));
  for (const value of values.slice(0, 5)) assert.ok(csv.includes(`"'${value}"\r\n`));
  assert.ok(csv.includes('"a,""b"""\r\n'));
  const markdown = serializeRecordView(output.view, 'markdown');
  assert.ok(markdown.startsWith('| =Header |\n| --- |\n'));
  assert.ok(markdown.includes('| =1+1 |\n'));
  assert.ok(markdown.includes('&lt;script&gt;x&lt;/script&gt;\\|\\[x\\](javascript:bad)<br>\\`\\*'));
  assert.equal(markdown.includes('<script>'), false);
  assert.deepEqual(output.view.rows.map(row => row.cells[0]), values);
});

test('empty query windows retain headers and explicit provenance without inventing records', () => {
  const data = textFixture([]), output = project(data);
  assert.deepEqual(output.table.rows, []);
  assert.deepEqual(output.cells, [[{ type: 'text', value: 'Value' }]]);
  assert.deepEqual(output.view.rows, []);
  assert.equal(serializeRecordView(output.view, 'csv'), '"Value"\r\n');
  assert.equal(serializeRecordView(output.view, 'markdown'), '| Value |\n| --- |\n');
  assert.deepEqual(Object.keys(output.provenance), ['sourceId', 'functionId', 'fetchedAt', 'completeness']);
});

test('outputs are detached and deeply frozen; projecting does not freeze or mutate inputs', () => {
  const data = fixture(), before = structuredClone(data), output = project(data);
  assert.deepEqual(data, before);
  assertFrozen(output);
  assert.equal(Object.isFrozen(data.result), false);
  data.result.rows[0].label = 'changed';
  data.result.sourceId = 'changed';
  data.mapping.columns[0].name = 'changed';
  data.mapping.name = 'changed';
  data.result.rows.push({});
  assert.equal(output.table.rows[0].title, '=1+1');
  assert.equal(output.cells[0][0].value, 'Title');
  assert.equal(output.view.name, 'Orders');
  assert.equal(output.provenance.sourceId, 'source-1');
  assert.throws(() => { output.table.rows[0].title = 'changed'; }, TypeError);
  assert.throws(() => { output.cells[1][0].value = 'changed'; }, TypeError);
  assert.throws(() => output.view.rows.push({ cells: [] }), TypeError);
});

test('requires exact result, mapping and column envelopes and plain records', () => {
  for (const value of [undefined, null, [], 1, 'result', new Date()]) {
    const data = fixture();
    assert.throws(() => projectLarkDatabaseResult(value, data.mapping), TypeError);
    assert.throws(() => projectLarkDatabaseResult(data.result, value), TypeError);
  }
  for (const field of ['provider', 'logId', 'sourceId', 'functionId', 'fetchedAt', 'completeness', 'rows', 'rowCount']) {
    rejectsMutation(({ result }) => { delete result[field]; }, /missing/);
  }
  rejectsMutation(({ result }) => { result.providerRevision = 'invented'; }, /unexpected/);
  rejectsMutation(({ result }) => { result.provider = 'unknown'; }, /provider/);
  rejectsMutation(({ result }) => { result.logId = 'unsafe\nlog'; }, /logId/);
  rejectsMutation(({ result }) => { result.completeness = 'complete'; }, /query-window/);
  rejectsMutation(({ mapping }) => { mapping.extra = true; }, /unexpected/);
  rejectsMutation(({ mapping }) => { delete mapping.key; }, /missing/);
  rejectsMutation(({ mapping }) => { mapping.columns[0].formula = '=1+1'; }, /unexpected/);
  rejectsMutation(({ mapping }) => { mapping.columns[0] = null; }, /plain record/);
  rejectsMutation(({ result }) => { result.rows[0] = Object.create(result.rows[0]); }, /plain record/);
});

test('rejects missing and unexpected row fields, including unmapped provider data', () => {
  rejectsMutation(({ result }) => { delete result.rows[0].label; }, /missing/);
  rejectsMutation(({ result }) => { delete result.rows[0].record_key; }, /missing/);
  rejectsMutation(({ result }) => { result.rows[0].secret = 'not selected'; }, /unexpected/);
  rejectsMutation(({ result }) => { delete result.rows[0].label; result.rows[0].other = 'renamed'; }, /unexpected/);
  rejectsMutation(({ result }) => { result.rows[0] = []; }, /plain record/);
  const data = textFixture(['safe']);
  data.result.rows[0] = Object.assign(Object.create(null), data.result.rows[0]);
  assert.equal(project(data).table.rows[0].value, 'safe');
});

test('rejects unsafe names and keys in every mapping identity and raw object', () => {
  for (const unsafe of ['__proto__', 'prototype', 'constructor', '', '   ', 'nul\0name', '\ud800']) {
    for (const field of ['id', 'name', 'key']) rejectsMutation(({ mapping }) => { mapping[field] = unsafe; }, /unsafe|surrogate/);
    for (const field of ['id', 'name', 'source']) rejectsMutation(({ mapping }) => { mapping.columns[0][field] = unsafe; }, /unsafe|surrogate/);
  }
  for (const key of ['__proto__', 'prototype', 'constructor']) {
    rejectsMutation(({ result }) => { result.rows[0] = JSON.parse(`{"record_key":"r","label":"ok","amount":1,"${key}":false}`); }, /unsafe/);
    rejectsMutation(({ result }) => { result.rows[0].record_key = key; }, /unsafe/);
  }
  rejectsMutation(({ mapping }) => { mapping.columns[0].id = 'id'; }, /collides with row.id/);
  assert.equal(Object.prototype.polluted, undefined);
});

test('does not execute getters, custom serialization or array accessors', () => {
  let calls = 0;
  const getter = () => { calls += 1; throw new Error('must not execute'); };
  rejectsMutation(({ result }) => { Object.defineProperty(result.rows[0], 'label', { get: getter, enumerable: true }); }, /data fields/);
  rejectsMutation(({ result }) => { Object.defineProperty(result, 'sourceId', { get: getter, enumerable: true }); }, /data fields/);
  rejectsMutation(({ mapping }) => { Object.defineProperty(mapping.columns, '0', { get: getter, enumerable: true }); }, /data array/);
  rejectsMutation(({ result }) => { result.rows[0].toJSON = getter; }, /unexpected/);
  rejectsMutation(({ result }) => { result.rows[0][Symbol('extra')] = 1; }, /unexpected/);
  rejectsMutation(({ result }) => { Object.defineProperty(result.rows[0], 'label', { value: 'hidden', enumerable: false }); }, /data fields/);
  assert.equal(calls, 0);
});

test('rejects sparse and augmented arrays and mismatched row counts', () => {
  for (const value of [-1, 0, 2, 4, 3.1, '3', NaN, Infinity]) rejectsMutation(({ result }) => { result.rowCount = value; }, /rowCount/);
  rejectsMutation(({ result }) => { delete result.rows[1]; }, /dense/);
  rejectsMutation(({ result }) => { result.rows.extra = true; }, /dense/);
  rejectsMutation(({ mapping }) => { delete mapping.columns[0]; }, /dense/);
  rejectsMutation(({ result }) => { result.rows = {}; }, /array/);
});

test('rejects invalid timestamps including calendar rollover and timestamps without timezone', () => {
  for (const value of ['today', '', 0, '2026-02-30T00:00:00Z', '2025-02-29T00:00:00Z', '2026-04-31T00:00:00Z',
    '2026-12-07', '2026-12-07T00:00:00', '2026-12-07T24:00:00Z', '2026-12-07T00:00:00+24:00', '2026-12-07T00:00:60Z']) {
    rejectsMutation(({ result }) => { result.fetchedAt = value; }, /fetchedAt/);
  }
  for (const fetchedAt of ['2024-02-29T00:00:00Z', '2000-02-29T00:00:00.123456789-05:30']) {
    const data = fixture(); data.result.fetchedAt = fetchedAt;
    assert.equal(project(data).provenance.fetchedAt, fetchedAt);
  }
});

test('rejects duplicate IDs, column identities, sources and unsupported kinds', () => {
  rejectsMutation(({ result }) => { result.rows[1].record_key = result.rows[0].record_key; }, /duplicate row/);
  for (const field of ['id', 'name', 'source']) rejectsMutation(({ mapping }) => { mapping.columns[1][field] = mapping.columns[0][field]; }, /duplicate mapped column/);
  for (const kind of ['formula', 'date', 'lookup', 'relation', 'object', 'Text', null, {}]) {
    rejectsMutation(({ mapping }) => { mapping.columns[0].kind = kind; }, /unsupported column kind/);
  }
});

test('requires already-string IDs and matching scalar kinds without coercion', () => {
  for (const value of [null, undefined, 42, true, {}, [], '', ' ']) rejectsMutation(({ result }) => { result.rows[0].record_key = value; }, /key/);
  for (const value of [undefined, {}, [], 42, true, new Date(), 1n, Symbol('x'), () => 'x']) {
    rejectsMutation(({ result }) => { result.rows[0].label = value; }, /string/);
  }
  for (const value of ['1', true, NaN, Infinity, -Infinity, {}, undefined, 1n]) rejectsMutation(({ result }) => { result.rows[0].amount = value; }, /no type coercion/);
  for (const value of ['true', 1, 0, {}, undefined]) rejectsMutation(({ result }) => { result.rows[0].enabled = value; }, /no type coercion/);
  for (const value of [Number.MAX_VALUE, Number.MIN_VALUE, -12.75]) {
    const data = fixture(); data.result.rows[0].amount = value;
    assert.equal(project(data).cells[1][1].value, value);
  }
});

test('allows explicitly selecting the string key without overwriting the primary key', () => {
  const data = textFixture(['unused']);
  data.mapping.columns[0].source = 'key';
  delete data.result.rows[0].text;
  assert.deepEqual(project(data).table.rows, [{ id: 'row-0', value: 'row-0' }]);
});

test('enforces inclusive row and column limits without rejecting an empty query window', () => {
  assert.deepEqual(limits, { maxColumns: 64, maxRows: 2000, maxBytes: 480000, maxStringBytes: 1024 });
  const data = textFixture(Array(limits.maxRows).fill(''));
  assert.equal(project(data).table.rows.length, limits.maxRows);
  data.result.rows.push({ key: 'extra', text: '' }); data.result.rowCount += 1;
  assert.throws(() => project(data), /rows count/);
  const wide = textFixture([]);
  wide.mapping.columns = Array.from({ length: limits.maxColumns }, (_, i) => ({ id: `c${i}`, name: `C${i}`, source: `s${i}`, kind: 'text' }));
  assert.equal(project(wide).cells[0].length, limits.maxColumns);
  wide.mapping.columns.push({ id: 'extra', name: 'Extra', source: 'extra', kind: 'text' });
  assert.throws(() => project(wide), /columns count/);
  wide.mapping.columns = [];
  assert.throws(() => project(wide), /columns count/);
});

test('bounds strings by UTF-8 bytes, not characters, including metadata and mapping names', () => {
  assert.equal(project(textFixture(['x'.repeat(1024)])).view.rows[0].cells[0].length, 1024);
  assert.equal(project(textFixture(['界'.repeat(341) + 'x'])).view.rows.length, 1);
  for (const value of ['x'.repeat(1025), '界'.repeat(342), '\ud800']) assert.throws(() => project(textFixture([value])), /string UTF-8 byte limit|surrogate/);
  rejectsMutation(({ mapping }) => { mapping.name = 'x'.repeat(1025); }, /string UTF-8 byte limit/);
  rejectsMutation(({ result }) => { result.sourceId = 'x'.repeat(1025); }, /string UTF-8 byte limit/);
  rejectsMutation(({ result }) => { result.rows[0].record_key = 'x'.repeat(1025); }, /string UTF-8 byte limit/);
});

test('enforces the exact serialized output byte ceiling, including all three projections', () => {
  const data = textFixture(Array(160).fill(''));
  let base = bytes(project(data));
  while ((limits.maxBytes - base) % 3 !== 0) { data.mapping.id += 'x'; base = bytes(project(data)); }
  let remaining = (limits.maxBytes - base) / 3;
  for (const row of data.result.rows) {
    const size = Math.min(1024, remaining);
    row.text = 'x'.repeat(size); remaining -= size;
  }
  assert.equal(remaining, 0);
  assert.equal(bytes(project(data)), limits.maxBytes);
  data.mapping.id += 'x';
  assert.throws(() => project(data), /output exceeds serialized UTF-8 byte limit/);
});

test('counts escaped JSON and multibyte source-field names against the input byte budget', () => {
  const data = textFixture(Array(600).fill(null)), source = '界'.repeat(341);
  data.mapping.columns[0].source = source;
  data.result.rows = data.result.rows.map(({ key }) => ({ key, [source]: null }));
  assert.ok(bytes(data) > limits.maxBytes);
  assert.ok(JSON.stringify(data).length < limits.maxBytes);
  assert.throws(() => project(data), /input exceeds serialized UTF-8 byte limit/);
  assert.throws(() => project(textFixture(Array(100).fill('\0'.repeat(1024)))), /output exceeds serialized UTF-8 byte limit/);
});
