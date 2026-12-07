import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { serializeRecordView } from '../transfer/record-export.mjs';

const originalFetch = globalThis.fetch;
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw Error('Unexpected global fetch: inject a test transport'); };
after(() => {
  globalThis.fetch = originalFetch;
  assert.equal(unexpectedFetches, 0, `Unexpected global fetch attempts: ${unexpectedFetches}`);
});
const { createLarkBaseClient, projectLarkBaseSnapshot } = await import('agentic-gateway/connectors/lark-base');
const id = prefix => `${prefix}_${randomUUID()}`;
function fixture() {
  const source = { provider: 'lark-base', sourceId: id('source'), tableId: id('tbl'), viewId: id('view'), identity: 'user', principalId: id('principal') };
  const columns = [{ id: id('fld'), name: 'Title', kind: 'text' }, { id: id('fld'), name: 'Amount', kind: 'number' }, { id: id('fld'), name: 'Done', kind: 'boolean' }];
  const [text, number, boolean] = columns.map(column => column.id);
  const rows = [
    { id: `${source.sourceId}:${source.tableId}:${id('rec')}`, [text]: '=1+1', [number]: -0, [boolean]: false },
    { id: `${source.sourceId}:${source.tableId}:${id('rec')}`, [text]: null, [number]: null, [boolean]: null },
    { id: `${source.sourceId}:${source.tableId}:${id('rec')}`, [text]: '001', [number]: 12.75, [boolean]: true },
  ];
  const rawRecords = rows.map(({ id: rowId, ...fields }) => ({ id: rowId, fields: { ...fields } }));
  rawRecords[0].fields[text] = [{ type: 'text', text: '=1+' }, { type: 'url', text: '1', link: 'https://example.invalid/test', style: { bold: true } }];
  return {
    mapping: { id: id('table'), name: 'Test records' },
    snapshot: { contract: 'record-snapshot/v1', source, fetchedAt: '2026-12-07T12:34:56.123+08:00', completeness: 'query-window', transactionallyConsistent: false, columns, rows, rawRecords, losses: [{ fieldId: text, kind: 'rich-text-display' }] },
  };
}
function textFixture(values) {
  const data = fixture(), column = data.snapshot.columns[0];
  data.snapshot.columns = [column]; data.snapshot.losses = [];
  data.snapshot.rows = values.map((value, index) => ({ id: `${data.snapshot.source.sourceId}:${data.snapshot.source.tableId}:test${index}`, [column.id]: value }));
  data.snapshot.rawRecords = data.snapshot.rows.map(({ id: rowId, ...fields }) => ({ id: rowId, fields }));
  return data;
}
const project = ({ snapshot, mapping }) => projectLarkBaseSnapshot(snapshot, mapping);
const nativeSource = ({ provider, sourceId, tableId, viewId, identity, principalId }) => ({ provider, sourceId, tableId, viewId, identity, principalId });
function frozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) frozen(child);
}
function rejectsMutation(mutate) {
  const data = fixture(); mutate(data);
  assert.throws(() => project(data));
}

test('client output projects through the package entrypoint without credentials or SQL provenance', async () => {
  const sourceId = id('source'), baseToken = id('base'), tableId = id('tbl'), principalId = id('principal'), fieldId = id('fld'), bearerToken = id('test_bearer');
  const calls = [];
  const client = createLarkBaseClient({ sourceId, baseToken, tableId, principalId, identity: 'user', fieldIds: [fieldId], reserve: effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 60000, bearerToken }) }, {
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const items = options.method === 'GET' ? [{ field_id: fieldId, field_name: '=Header', type: 1 }] : [{ record_id: 'test_record', fields: { '=Header': '=1+1' } }];
      return new Response(JSON.stringify({ code: 0, data: { items, has_more: false } }), { headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(calls.length, 0);
  const snapshot = await client.read(), output = projectLarkBaseSnapshot(snapshot, { id: id('projection'), name: 'Test records' });
  assert.equal(calls.length, 3); assert.equal(output.table.rows[0][fieldId], '=1+1');
  assert.deepEqual(nativeSource(output.provenance), snapshot.source);
  assert.equal(output.provenance.viewId, null);
  assert.deepEqual(output.cells, [[{ type: 'text', value: '=Header' }], [{ type: 'text', value: '=1+1' }]]);
  for (const text of [baseToken, bearerToken, 'functionId']) assert.ok(!JSON.stringify(output).includes(text));
  assert.ok(serializeRecordView(output.view, 'csv').includes('"\'=1+1"'));
});

test('preserves native IDs, ordered scalar table/cells/view and explicit query-window provenance', () => {
  const { snapshot, mapping } = fixture(), output = projectLarkBaseSnapshot(snapshot, mapping);
  assert.deepEqual(Object.keys(output).sort(), ['cells', 'provenance', 'table', 'view']);
  assert.deepEqual(output.table, { ...mapping, primaryKey: 'id', columns: snapshot.columns, rows: snapshot.rows });
  assert.deepEqual(output.cells, [
    [{ type: 'text', value: 'Title' }, { type: 'text', value: 'Amount' }, { type: 'text', value: 'Done' }],
    [{ type: 'text', value: '=1+1' }, { type: 'number', value: -0 }, { type: 'boolean', value: false }],
    [null, null, null],
    [{ type: 'text', value: '001' }, { type: 'number', value: 12.75 }, { type: 'boolean', value: true }],
  ]);
  assert.deepEqual(output.view, { name: mapping.name, columns: snapshot.columns.map(({ name }) => ({ name })), rows: [{ cells: ['=1+1', -0, false] }, { cells: [null, null, null] }, { cells: ['001', 12.75, true] }] });
  assert.deepEqual(output.provenance, { ...snapshot.source, fetchedAt: snapshot.fetchedAt, completeness: 'query-window', transactionallyConsistent: false, losses: snapshot.losses });
  assert.equal(Object.hasOwn(output.provenance, 'functionId'), false);
  assert.ok(!JSON.stringify(output).includes('https://example.invalid/test'));
  snapshot.rows.reverse(); snapshot.rawRecords.reverse();
  assert.deepEqual(projectLarkBaseSnapshot(snapshot, mapping).table.rows.map(row => row.id), snapshot.rows.map(row => row.id));
});

test('column order comes from the snapshot rather than object key insertion order', () => {
  const data = fixture(); data.snapshot.columns.reverse();
  const output = project(data);
  assert.deepEqual(output.table.columns, data.snapshot.columns);
  assert.deepEqual(output.view.rows[0].cells, [false, -0, '=1+1']);
  assert.deepEqual(output.cells[0].map(cell => cell.value), ['Done', 'Amount', 'Title']);
});

test('text stays literal, including empty strings and formula or type-looking text', () => {
  const values = ['', 'true', 'FALSE', '-2', '1e3', "'literal", '=1+1', '漢字', 'line\r\nnext'];
  const data = textFixture(values); data.snapshot.columns[0].name = '=SUM(A1:A2)';
  const output = project(data);
  assert.deepEqual(output.cells, [data.snapshot.columns[0].name, ...values].map(value => [{ type: 'text', value }]));
  assert.deepEqual(output.view.rows.map(row => row.cells[0]), values);
});

test('existing serializers escape CSV formulas and Markdown without changing original values', () => {
  const values = ['=1+1', '+CMD()', '-2+3', '@SUM(A1)', '\t=1+1', '<script>x</script>|[x](javascript:bad)\n`*', 'a,"b"'];
  const data = textFixture(values); data.snapshot.columns[0].name = '=Header';
  const output = project(data), csv = serializeRecordView(output.view, 'csv'), markdown = serializeRecordView(output.view, 'markdown');
  assert.ok(csv.startsWith('"\'=Header"\r\n'));
  for (const value of values.slice(0, 5)) assert.ok(csv.includes(`"'${value}"\r\n`));
  assert.ok(csv.includes('"a,""b"""\r\n'));
  assert.ok(markdown.startsWith('| =Header |\n| --- |\n'));
  assert.ok(markdown.includes('&lt;script&gt;x&lt;/script&gt;\\|\\[x\\](javascript:bad)<br>\\`\\*'));
  assert.equal(markdown.includes('<script>'), false);
  assert.deepEqual(output.view.rows.map(row => row.cells[0]), values);
});

test('empty snapshots preserve headers, source and losses without inventing rows', () => {
  const data = textFixture([]), output = project(data);
  assert.deepEqual(output.table.rows, []); assert.deepEqual(output.view.rows, []);
  assert.deepEqual(output.cells, [[{ type: 'text', value: 'Title' }]]);
  assert.deepEqual(nativeSource(output.provenance), data.snapshot.source); assert.deepEqual(output.provenance.losses, []);
  assert.equal(output.provenance.transactionallyConsistent, false);
  assert.equal(serializeRecordView(output.view, 'csv'), '"Title"\r\n');
});

test('outputs detach and deeply freeze without mutating or freezing their inputs', () => {
  const data = fixture(), before = structuredClone(data), output = project(data);
  assert.deepEqual(data, before); frozen(output);
  assert.equal(Object.isFrozen(data.snapshot), false); assert.equal(Object.isFrozen(data.snapshot.source), false);
  const field = data.snapshot.columns[0].id;
  data.snapshot.rows[0][field] = 'changed'; data.snapshot.columns[0].name = 'changed';
  data.snapshot.source.principalId = id('other'); data.snapshot.losses[0].kind = 'changed'; data.mapping.name = 'changed';
  assert.equal(output.table.rows[0][field], '=1+1'); assert.equal(output.cells[0][0].value, 'Title');
  assert.deepEqual(nativeSource(output.provenance), before.snapshot.source); assert.deepEqual(output.provenance.losses, before.snapshot.losses);
  assert.equal(output.view.name, before.mapping.name);
  assert.throws(() => { output.table.rows[0][field] = 'changed'; }, TypeError);
  assert.throws(() => { output.provenance.principalId = 'changed'; }, TypeError);
  assert.throws(() => output.provenance.losses.push({}), TypeError);
  assert.throws(() => output.view.rows.push({ cells: [] }), TypeError);
  assert.equal(project(before).table.rows[0][field], '=1+1');
});

test('malformed snapshots, mappings and invented provenance are refused', () => {
  for (const value of [undefined, null, [], 1, 'snapshot', new Date()]) {
    const data = fixture();
    assert.throws(() => projectLarkBaseSnapshot(value, data.mapping));
    assert.throws(() => projectLarkBaseSnapshot(data.snapshot, value));
  }
  for (const mutate of [
    ({ snapshot }) => { snapshot.contract = 'invented'; },
    ({ snapshot }) => { snapshot.completeness = 'complete'; },
    ({ snapshot }) => { snapshot.transactionallyConsistent = true; },
    ({ snapshot }) => { snapshot.source.provider = 'sql'; },
    ({ snapshot }) => { snapshot.source.identity = 'bot'; },
    ({ snapshot }) => { snapshot.source.functionId = 'test_function'; },
    ({ snapshot }) => { snapshot.source.baseToken = id('test_base'); },
    ({ mapping }) => { mapping.functionId = 'test_function'; },
    ({ mapping }) => { delete mapping.name; },
  ]) rejectsMutation(mutate);
  for (const fetchedAt of ['', 'today', '2026-02-30T00:00:00Z', '2026-12-07T00:00:00', '2026-12-07T24:00:00Z']) {
    rejectsMutation(({ snapshot }) => { snapshot.fetchedAt = fetchedAt; });
  }
});

test('duplicate or unsafe column identities and unsupported kinds fail closed', () => {
  for (const key of ['id', 'name']) rejectsMutation(({ snapshot }) => { snapshot.columns[1][key] = snapshot.columns[0][key]; });
  for (const value of ['id', '__proto__', 'constructor', 'prototype', '']) rejectsMutation(({ snapshot }) => { snapshot.columns[0].id = value; });
  for (const kind of ['formula', 'date', 'lookup', 'relation', 'object', null]) rejectsMutation(({ snapshot }) => { snapshot.columns[0].kind = kind; });
  rejectsMutation(({ snapshot }) => { snapshot.columns = []; });
  rejectsMutation(({ snapshot }) => { snapshot.rows[1].id = snapshot.rows[0].id; });
  assert.equal(Object.prototype.polluted, undefined);
});

test('selected row values are exact nullable scalars with no coercion or extra keys', () => {
  for (const [column, values] of [[0, [undefined, 1, true, {}, []]], [1, ['1', true, NaN, Infinity, -Infinity, {}, 1n]], [2, ['true', 0, 1, {}]]]) {
    for (const value of values) rejectsMutation(({ snapshot }) => { snapshot.rows[0][snapshot.columns[column].id] = value; });
  }
  rejectsMutation(({ snapshot }) => { delete snapshot.rows[0][snapshot.columns[0].id]; });
  rejectsMutation(({ snapshot }) => { snapshot.rows[0].extra = 'not selected'; });
  rejectsMutation(({ snapshot }) => { snapshot.rows[0] = Object.create(snapshot.rows[0]); });
  rejectsMutation(({ snapshot }) => { delete snapshot.rows[1]; });
  rejectsMutation(({ snapshot }) => { snapshot.rows.extra = true; });
});

test('projection never executes custom serialization or accessors from untrusted input', () => {
  let calls = 0;
  const dangerous = () => { calls++; throw Error('Test accessor must not execute'); };
  for (const mutate of [
    ({ snapshot }) => { Object.defineProperty(snapshot.rows[0], snapshot.columns[0].id, { get: dangerous, enumerable: true }); },
    ({ snapshot }) => { Object.defineProperty(snapshot.source, 'principalId', { get: dangerous, enumerable: true }); },
    ({ snapshot }) => { Object.defineProperty(snapshot.columns, '0', { get: dangerous, enumerable: true }); },
    ({ snapshot }) => { snapshot.toJSON = dangerous; },
    ({ mapping }) => { mapping.toJSON = dangerous; },
  ]) rejectsMutation(mutate);
  assert.equal(calls, 0);
});

test('nested raw metadata cannot invoke accessors or hide sparse and augmented arrays', () => {
  let calls = 0;
  const dangerous = () => { calls++; return { type: 'text', text: '=1+1' }; };
  for (const mutate of [
    value => Object.defineProperty(value, '0', { get: dangerous, enumerable: true }),
    value => { delete value[0]; },
    value => { value.extra = true; },
    value => Object.defineProperty(value[0], 'text', { get: dangerous, enumerable: true }),
  ]) rejectsMutation(({ snapshot }) => mutate(snapshot.rawRecords[0].fields[snapshot.columns[0].id]));
  assert.equal(calls, 0);
});

test('raw metadata traversal bounds shared-subtree expansion before serialization', () => {
  const data = fixture();
  let expansion = Array(25).fill(null);
  for (let depth = 0; depth < 4; depth++) expansion = Array(25).fill(expansion);
  data.snapshot.rawRecords[0].fields[data.snapshot.columns[0].id][0].style = { expansion };
  assert.throws(() => project(data), /snapshot traversal exceeds limit/);
  data.snapshot.rawRecords[0].fields[data.snapshot.columns[0].id][0].style = { text: 'x'.repeat(480001) };
  assert.throws(() => project(data), /input exceeds serialized UTF-8 byte limit/);
});

test('raw values, display losses and record namespaces must agree with scalar rows', () => {
  for (const mutate of [
    ({ snapshot }) => { snapshot.rawRecords[0].fields[snapshot.columns[0].id][0].text = 'different'; },
    ({ snapshot }) => { snapshot.rawRecords[0].fields[snapshot.columns[1].id] = 1; },
    ({ snapshot }) => { snapshot.losses = []; },
    ({ snapshot }) => { snapshot.losses[0].fieldId = snapshot.columns[1].id; },
    ({ snapshot }) => { snapshot.rawRecords[0].fields[snapshot.columns[0].id][0].type = 'mention'; },
    ({ snapshot }) => { snapshot.rows[0].id = snapshot.rawRecords[0].id = `${snapshot.source.sourceId}:${snapshot.source.tableId}:`; },
    ({ snapshot }) => { snapshot.source.sourceId = 's:t'; },
  ]) rejectsMutation(mutate);
});

test('safe serialization rejects prototype-bearing records without pollution', () => {
  rejectsMutation(({ snapshot }) => { Object.defineProperty(snapshot.rows[0], '__proto__', { value: { polluted: true }, enumerable: true }); });
  for (const value of ['__proto__', 'constructor', 'prototype', '', '   ', 'unsafe\0name']) {
    rejectsMutation(({ mapping }) => { mapping.id = value; });
    rejectsMutation(({ mapping }) => { mapping.name = value; });
  }
  assert.equal(Object.prototype.polluted, undefined);
});

test('projection bounds columns, rows and multiplied serialization bytes without truncation', () => {
  const data = textFixture([]); data.snapshot.source.sourceId = 's'; data.snapshot.source.tableId = 't';
  data.snapshot.columns = [{ id: 'f', name: 'Field', kind: 'text' }];
  data.snapshot.rows = Array.from({ length: 2000 }, (_, index) => ({ id: `s:t:r${index}`, f: '' }));
  data.snapshot.rawRecords = data.snapshot.rows.map(({ id: rowId, f }) => ({ id: rowId, fields: { f } }));
  assert.equal(project(data).table.rows.length, 2000);
  data.snapshot.rows.push({ id: 's:t:extra', f: '' });
  data.snapshot.rawRecords.push({ id: 's:t:extra', fields: { f: '' } });
  assert.throws(() => project(data));
  const wide = textFixture([]);
  wide.snapshot.columns = Array.from({ length: 64 }, (_, index) => ({ id: `f${index}`, name: `Field${index}`, kind: 'text' }));
  assert.equal(project(wide).cells[0].length, 64);
  wide.snapshot.columns.push({ id: 'extra', name: 'Extra', kind: 'text' });
  assert.throws(() => project(wide));
  assert.throws(() => project(textFixture(Array(160).fill('x'.repeat(1024)))));
});

test('separate projections keep identical record IDs but independent table identities', () => {
  const data = fixture(), left = project(data), right = projectLarkBaseSnapshot(data.snapshot, { id: id('other_table'), name: 'Other table' });
  assert.notEqual(left.table.id, right.table.id); assert.notEqual(left.view.name, right.view.name);
  assert.deepEqual(left.table.rows, right.table.rows); assert.deepEqual(left.provenance, right.provenance);
  assert.notEqual(left.table, right.table); frozen(right);
});
