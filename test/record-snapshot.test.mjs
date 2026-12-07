import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { RECORD_LIMITS, projectRecordSnapshot, validateRecordSnapshot } from 'agentic-gateway/connectors/record-snapshot';
import { normalizeRecordResult, reviewRecordMapping } from '../connectors/record-snapshot-internal.mjs';
import { serializeRecordView } from 'agentic-gateway/transfer/record-export';

const originalFetch = globalThis.fetch;
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw Error('Unexpected global fetch'); };
after(() => { globalThis.fetch = originalFetch; assert.equal(unexpectedFetches, 0); });
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;
function fixture(values = [['=1+1', -0, false], [null, null, null], ['001', 12.75, true]]) {
  const source = { provider: 'synthetic', sourceId: randomUUID(), collectionId: randomUUID(), principalId: randomUUID() };
  return { contract: 'record-query-window/v1', source, fetchedAt: new Date().toISOString(), completeness: 'query-window',
    transactionallyConsistent: false, hasMore: null, textFormat: 'plain',
    columns: [{ id: 'title', name: '=Title', kind: 'text' }, { id: 'amount', name: 'Amount', kind: 'number' }, { id: 'done', name: 'Done', kind: 'boolean' }],
    rows: values.map(([title, amount, done]) => ({ id: JSON.stringify([source.provider, source.sourceId, source.collectionId, randomUUID()]), title, amount, done })) };
}
const target = () => ({ id: randomUUID(), name: 'Synthetic records' });
function frozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  for (const child of Object.values(value)) frozen(child);
}
function rejects(mutate, pattern = /^RECORD_/u) {
  const data = fixture(); mutate(data);
  assert.throws(() => validateRecordSnapshot(data), error => pattern.test(error.message));
}

test('neutral entrypoint preserves scalar identity, literal cells and explicit provenance', () => {
  const input = fixture(), mapping = target(), output = projectRecordSnapshot(input, mapping);
  assert.deepEqual(output.table, { ...mapping, primaryKey: 'id', columns: input.columns, rows: input.rows });
  assert.deepEqual(output.cells, [
    [{ type: 'text', value: '=Title' }, { type: 'text', value: 'Amount' }, { type: 'text', value: 'Done' }],
    [{ type: 'text', value: '=1+1' }, { type: 'number', value: -0 }, { type: 'boolean', value: false }],
    [null, null, null], [{ type: 'text', value: '001' }, { type: 'number', value: 12.75 }, { type: 'boolean', value: true }],
  ]);
  assert.deepEqual(output.provenance, { ...input.source, fetchedAt: input.fetchedAt, completeness: 'query-window',
    transactionallyConsistent: false, hasMore: null, textFormat: 'plain' });
  assert.deepEqual(output.view.rows.map(row => row.cells), input.rows.map(row => [row.title, row.amount, row.done]));
  assert.deepEqual(Object.keys(output), ['table', 'cells', 'view', 'provenance']);
});

test('projection detaches and freezes without mutating inputs', () => {
  const input = fixture(), before = structuredClone(input), mapping = target(), output = projectRecordSnapshot(input, mapping);
  assert.deepEqual(input, before); frozen(output); assert.equal(Object.isFrozen(input), false);
  input.rows[0].title = 'changed'; input.source.provider = 'changed'; mapping.name = 'changed';
  assert.equal(output.table.rows[0].title, '=1+1'); assert.equal(output.provenance.provider, 'synthetic');
  assert.throws(() => { output.cells[1][0].value = 'changed'; }, TypeError);
});

test('empty windows keep headers and hasMore never implies an atomic or complete snapshot', () => {
  for (const hasMore of [null, false, true]) {
    const input = fixture([]); input.hasMore = hasMore;
    const output = projectRecordSnapshot(input, target());
    assert.equal(output.cells.length, 1); assert.equal(output.table.rows.length, 0);
    assert.equal(output.provenance.hasMore, hasMore); assert.equal(output.provenance.completeness, 'query-window');
    assert.equal(output.provenance.transactionallyConsistent, false);
  }
});

test('literal Unicode and provider Markdown remain strings; existing serializers escape export hazards', () => {
  const values = ['', 'true', '1e3', '\t=1+1', '<script>x</script>|[x](javascript:bad)\n`*', '漢字😀', 'line\r\nnext'];
  const input = fixture(values.map(text => [text, 0, false])); input.textFormat = 'provider-markdown';
  const output = projectRecordSnapshot(input, target());
  assert.deepEqual(output.cells.slice(1).map(row => row[0]), values.map(value => ({ type: 'text', value })));
  const csv = serializeRecordView(output.view, 'csv'), markdown = serializeRecordView(output.view, 'markdown');
  assert.ok(csv.startsWith('"\'=Title"')); assert.ok(csv.includes('"\'\t=1+1"'));
  assert.equal(markdown.includes('<script>'), false); assert.ok(markdown.includes('\\|\\[x\\]'));
  assert.deepEqual(output.view.rows.map(row => row.cells[0]), values);
});

test('strict envelopes reject invented completeness, metadata, scalar coercion and identities', () => {
  for (const mutate of [
    data => { data.complete = true; }, data => { data.completeness = 'complete'; }, data => { data.transactionallyConsistent = true; },
    data => { data.hasMore = 'false'; }, data => { data.source.token = 'not allowed'; }, data => { data.contract = 'record-snapshot/v1'; },
    data => { data.textFormat = 'html'; }, data => { data.rows[0].extra = true; }, data => { delete data.rows[0].title; },
    data => { data.rows[1].id = data.rows[0].id; }, data => { data.rows[0].id = randomUUID(); },
    data => { data.source.sourceId = randomUUID(); }, data => { data.columns[0].id = 'id'; },
    data => { data.columns[0].kind = 'formula'; }, data => { data.columns[1].name = data.columns[0].name; },
    data => { data.columns[1].id = data.columns[0].id; }, data => { data.columns = []; },
  ]) rejects(mutate);
  for (const value of [undefined, {}, [], true, 1, 1n, Symbol('x')]) rejects(data => { data.rows[0].title = value; });
  for (const value of [undefined, {}, [], true, '1', NaN, Infinity]) rejects(data => { data.rows[0].amount = value; });
  for (const value of [undefined, {}, [], 'false', 0]) rejects(data => { data.rows[0].done = value; });
  for (const value of ['today', '2026-02-30T00:00:00.000Z', '2026-12-07', '2026-12-07T00:00:00Z']) rejects(data => { data.fetchedAt = value; });
});

test('unsafe keys, sparse arrays, hidden fields and accessors are never executed', () => {
  let calls = 0;
  const getter = () => { calls++; throw Error('Must not execute'); };
  for (const mutate of [
    data => Object.defineProperty(data.rows[0], 'title', { get: getter, enumerable: true }),
    data => Object.defineProperty(data.source, 'principalId', { get: getter, enumerable: true }),
    data => Object.defineProperty(data.columns, '0', { get: getter, enumerable: true }),
    data => Object.defineProperty(data.rows[0], 'title', { value: 'hidden', enumerable: false }),
    data => { data.toJSON = getter; }, data => { data.rows[0] = Object.create(data.rows[0]); },
    data => { delete data.rows[1]; }, data => { data.rows.extra = true; },
    data => Object.defineProperty(data.rows[0], '__proto__', { value: {}, enumerable: true }),
  ]) rejects(mutate);
  assert.equal(calls, 0); assert.equal(Object.prototype.polluted, undefined);
});

test('row, column, UTF-8 and multiplied output budgets fail closed without truncation', () => {
  assert.deepEqual(RECORD_LIMITS, { maxRows: 2000, maxColumns: 64, maxBytes: 480000, maxStringBytes: 1024 });
  const narrow = fixture([]); narrow.source = { provider: 's', sourceId: 's', collectionId: 'c', principalId: 'p' };
  narrow.columns = [{ id: 'v', name: 'Value', kind: 'text' }];
  narrow.rows = Array.from({ length: 2000 }, (_, i) => ({ id: JSON.stringify(['s', 's', 'c', String(i)]), v: '' }));
  assert.equal(projectRecordSnapshot(narrow, target()).table.rows.length, 2000);
  narrow.rows.push({ id: JSON.stringify(['s', 's', 'c', 'extra']), v: '' });
  assert.throws(() => projectRecordSnapshot(narrow, target()), /RECORD_ARRAY/);
  const wide = fixture([]); wide.columns = Array.from({ length: 64 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, kind: 'text' }));
  assert.equal(projectRecordSnapshot(wide, target()).cells[0].length, 64);
  wide.columns.push({ id: 'extra', name: 'Extra', kind: 'text' });
  assert.throws(() => projectRecordSnapshot(wide, target()), /RECORD_ARRAY/);
  for (const text of ['x'.repeat(1025), '界'.repeat(342), '\ud800']) rejects(data => { data.rows[0].title = text; });
  const large = fixture(Array.from({ length: 160 }, () => ['x'.repeat(1024), 0, false]));
  assert.ok(bytes(large) < RECORD_LIMITS.maxBytes);
  assert.throws(() => projectRecordSnapshot(large, target()), /RECORD_OUTPUT_BYTE_LIMIT/);
});

test('normalization requires explicit reviewed paths, exact scalar fields and unique source keys', () => {
  const input = fixture(), source = input.source;
  const mapping = reviewRecordMapping({ encoding: 'structured', rowsPath: ['window'], keyPath: ['key'], valuesPath: ['values'],
    hasMorePath: ['more'], columns: input.columns.map(column => ({ ...column, source: column.id })) });
  frozen(mapping);
  const payload = { window: input.rows.map(({ id, ...values }) => ({ key: JSON.parse(id)[3], values })), more: true };
  const normalize = value => normalizeRecordResult(value, { source, mapping, maxRows: 100, fetchedAt: input.fetchedAt, textFormat: 'plain' });
  assert.deepEqual(normalize({ structuredContent: payload }).rows, input.rows);
  for (const value of [{}, { structuredContent: { ...payload, more: 1 } }, { structuredContent: { ...payload, window: [{}] } }]) {
    assert.throws(() => normalize(value), /RECORD_/);
  }
  const unexpected = structuredClone(payload); delete unexpected.window[0].values.title;
  assert.throws(() => normalize({ structuredContent: unexpected }), /RECORD_MISSING_VALUE/);
  let calls = 0; const dangerous = () => { calls++; return 'executed'; };
  Object.defineProperty(payload.window[0].values, 'title', { get: dangerous, enumerable: true });
  assert.throws(() => normalize({ structuredContent: payload }), /RECORD_ACCESSOR/); assert.equal(calls, 0);
});

test('JSON-text mode is explicit and never interprets arbitrary provider prose or multiple content blocks', () => {
  const input = fixture([]), mapping = reviewRecordMapping({ encoding: 'json-text', rowsPath: ['rows'], keyPath: ['key'], valuesPath: [],
    hasMorePath: null, columns: [{ id: 'v', name: 'Value', kind: 'text', source: 'value' }] });
  const normalize = result => normalizeRecordResult(result, { source: input.source, mapping, maxRows: 100, fetchedAt: input.fetchedAt, textFormat: 'plain' });
  assert.equal(normalize({ content: [{ type: 'text', text: JSON.stringify({ rows: [{ key: randomUUID(), value: 'safe' }] }) }] }).rows[0].v, 'safe');
  for (const content of [[], [{ type: 'text', text: 'not JSON' }], [{ type: 'image', text: '{}' }], [{ type: 'text', text: '{}' }, { type: 'text', text: '{}' }]]) {
    assert.throws(() => normalize({ content }), /RECORD_/);
  }
});
