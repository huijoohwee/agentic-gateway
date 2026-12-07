export const RECORD_LIMITS = Object.freeze({ maxRows: 2_000, maxColumns: 64, maxBytes: 480_000, maxStringBytes: 1_024 });
const encoder = new TextEncoder();
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const kinds = new Set(['text', 'number', 'boolean']);

export function requireRecord(condition, code = 'INVALID') {
  if (!condition) throw new TypeError(`RECORD_${code}`);
}
export function recordText(value, identity = false) {
  requireRecord(typeof value === 'string' && value.length <= RECORD_LIMITS.maxStringBytes
    && encoder.encode(value).length <= RECORD_LIMITS.maxStringBytes && !/[\uD800-\uDFFF]/u.test(value), 'TEXT');
  if (identity) requireRecord(value.trim().length > 0 && !forbidden.has(value.trim()) && !/[\u0000-\u001F\u007F]/u.test(value), 'IDENTITY');
  return value;
}
export function recordObject(value, fields = null) {
  requireRecord(value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'OBJECT');
  const keys = Reflect.ownKeys(value), result = {};
  requireRecord(keys.every(key => typeof key !== 'string' || !forbidden.has(key)), 'KEY');
  if (fields) requireRecord(keys.length === fields.length && fields.every(key => keys.includes(key)), 'FIELDS');
  for (const key of keys) {
    requireRecord(typeof key === 'string', 'KEY');
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    requireRecord(descriptor.enumerable && Object.hasOwn(descriptor, 'value'), 'ACCESSOR');
    result[key] = descriptor.value;
  }
  return result;
}
export function recordArray(value, min = 0, max = RECORD_LIMITS.maxRows) {
  requireRecord(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype
    && value.length >= min && value.length <= max && Reflect.ownKeys(value).length === value.length + 1, 'ARRAY');
  const result = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    requireRecord(descriptor?.enumerable && Object.hasOwn(descriptor, 'value'), 'ACCESSOR');
    result.push(descriptor.value);
  }
  return result;
}
export function recordJson(value, depth = 0, budget = { nodes: 0, bytes: 0 }) {
  requireRecord(depth <= 12 && ++budget.nodes <= 50_000, 'JSON_LIMIT');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    budget.bytes += encoder.encode(value).length;
    requireRecord(budget.bytes <= RECORD_LIMITS.maxBytes && !/[\uD800-\uDFFF]/u.test(value), 'JSON_LIMIT');
    return value;
  }
  if (typeof value === 'number') { requireRecord(Number.isFinite(value), 'NUMBER'); return value; }
  if (Array.isArray(value)) return recordArray(value, 0, 50_000).map(item => recordJson(item, depth + 1, budget));
  return Object.fromEntries(Object.entries(recordObject(value)).map(([key, item]) => {
    budget.bytes += encoder.encode(key).length;
    requireRecord(budget.bytes <= RECORD_LIMITS.maxBytes, 'JSON_LIMIT');
    return [key, recordJson(item, depth + 1, budget)];
  }));
}
export function freezeRecord(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeRecord(child);
    Object.freeze(value);
  }
  return value;
}
export function recordBudget(value) {
  requireRecord(encoder.encode(JSON.stringify(value)).length <= RECORD_LIMITS.maxBytes, 'BYTE_LIMIT');
}
export function recordScalar(value, kind) {
  requireRecord(kinds.has(kind), 'KIND');
  if (value === null) return null;
  if (kind === 'text') return recordText(value);
  requireRecord(typeof value === kind && (kind !== 'number' || Number.isFinite(value)), 'SCALAR');
  return value;
}
export function recordColumns(value, mapped = false) {
  const ids = new Set(), names = new Set(), sources = new Set();
  return recordArray(value, 1, RECORD_LIMITS.maxColumns).map(raw => {
    const column = recordObject(raw, mapped ? ['id', 'name', 'kind', 'source'] : ['id', 'name', 'kind']);
    recordText(column.id, true); recordText(column.name, true);
    requireRecord(column.id !== 'id' && kinds.has(column.kind) && !ids.has(column.id) && !names.has(column.name.trim()), 'COLUMN');
    ids.add(column.id); names.add(column.name.trim());
    if (mapped) { recordText(column.source, true); requireRecord(!sources.has(column.source), 'COLUMN'); sources.add(column.source); }
    return column;
  });
}
function path(value, nonempty = false) {
  return recordArray(value, nonempty ? 1 : 0, 8).map(key => recordText(key, true));
}
function at(value, steps) {
  for (const key of steps) {
    const object = recordObject(value);
    requireRecord(Object.hasOwn(object, key), 'MISSING_PATH');
    value = object[key];
  }
  return value;
}
export function reviewRecordMapping(value) {
  const mapping = recordObject(value, ['encoding', 'rowsPath', 'keyPath', 'valuesPath', 'hasMorePath', 'columns']);
  requireRecord(['structured', 'json-text'].includes(mapping.encoding), 'ENCODING');
  return freezeRecord({ encoding: mapping.encoding, rowsPath: path(mapping.rowsPath), keyPath: path(mapping.keyPath, true),
    valuesPath: path(mapping.valuesPath), hasMorePath: mapping.hasMorePath === null ? null : path(mapping.hasMorePath, true),
    columns: recordColumns(mapping.columns, true) });
}
export function normalizeRecordResult(result, { source, mapping, maxRows, fetchedAt, textFormat }) {
  const safe = recordJson(result);
  recordBudget(safe);
  let payload;
  if (mapping.encoding === 'structured') {
    requireRecord(Object.hasOwn(safe, 'structuredContent'), 'STRUCTURED_REQUIRED');
    payload = safe.structuredContent;
  } else {
    const content = recordArray(safe.content, 1, 1);
    requireRecord(content[0]?.type === 'text' && typeof content[0].text === 'string', 'JSON_TEXT_REQUIRED');
    try { payload = recordJson(JSON.parse(content[0].text)); } catch { requireRecord(false, 'JSON_TEXT_REQUIRED'); }
  }
  const hasMore = mapping.hasMorePath === null ? null : at(payload, mapping.hasMorePath);
  requireRecord(hasMore === null || typeof hasMore === 'boolean', 'COMPLETENESS');
  const columns = mapping.columns.map(({ id, name, kind }) => ({ id, name, kind }));
  const rows = recordArray(at(payload, mapping.rowsPath), 0, maxRows).map(raw => {
    const key = recordText(at(raw, mapping.keyPath), true);
    const values = recordObject(at(raw, mapping.valuesPath));
    const id = recordText(JSON.stringify([source.provider, source.sourceId, source.collectionId, key]), true);
    const row = { id };
    for (const column of mapping.columns) {
      requireRecord(Object.hasOwn(values, column.source), 'MISSING_VALUE');
      row[column.id] = recordScalar(values[column.source], column.kind);
    }
    return row;
  });
  return validateRecordSnapshot({ contract: 'record-query-window/v1', source, fetchedAt, completeness: 'query-window',
    transactionallyConsistent: false, hasMore, textFormat, columns, rows });
}
export function validateRecordSnapshot(snapshot) {
  const input = recordObject(snapshot, ['contract', 'source', 'fetchedAt', 'completeness', 'transactionallyConsistent', 'hasMore', 'textFormat', 'columns', 'rows']);
  requireRecord(input.contract === 'record-query-window/v1' && input.completeness === 'query-window'
    && input.transactionallyConsistent === false && (input.hasMore === null || typeof input.hasMore === 'boolean'), 'CONTRACT');
  const source = recordObject(input.source, ['provider', 'sourceId', 'collectionId', 'principalId']);
  for (const value of Object.values(source)) recordText(value, true);
  requireRecord(['plain', 'provider-markdown'].includes(input.textFormat), 'TEXT_FORMAT');
  recordText(input.fetchedAt);
  requireRecord(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(input.fetchedAt)
    && Number.isFinite(Date.parse(input.fetchedAt)) && new Date(input.fetchedAt).toISOString() === input.fetchedAt, 'TIMESTAMP');
  const columns = recordColumns(input.columns), ids = new Set();
  const rows = recordArray(input.rows).map(raw => {
    const row = recordObject(raw, ['id', ...columns.map(column => column.id)]);
    recordText(row.id, true);
    let identity; try { identity = JSON.parse(row.id); } catch { requireRecord(false, 'ROW_ID'); }
    requireRecord(Array.isArray(identity) && identity.length === 4 && identity[0] === source.provider
      && identity[1] === source.sourceId && identity[2] === source.collectionId && JSON.stringify(identity) === row.id, 'ROW_ID');
    recordText(identity[3], true);
    requireRecord(!ids.has(row.id), 'DUPLICATE_ID'); ids.add(row.id);
    for (const column of columns) row[column.id] = recordScalar(row[column.id], column.kind);
    return row;
  });
  const output = { ...input, source, columns, rows };
  recordBudget(output);
  return freezeRecord(output);
}
export function projectRecordSnapshot(snapshot, mapping) {
  const input = validateRecordSnapshot(snapshot), target = recordObject(mapping, ['id', 'name']);
  recordText(target.id, true); recordText(target.name, true);
  recordBudget({ snapshot: input, mapping: target });
  const { source, fetchedAt, completeness, transactionallyConsistent, hasMore, textFormat } = input;
  return projectScalarRows(input.rows, { ...target, key: 'id', columns: input.columns.map(column => ({ ...column, source: column.id })) },
    { ...source, fetchedAt, completeness, transactionallyConsistent, hasMore, textFormat });
}
export function projectScalarRows(rows, selected, provenance, inputBytes = 0) {
  const columns = selected.columns.map(({ id, name, kind }) => ({ id, name, kind }));
  const cell = value => value === null ? null : ({ type: typeof value === 'string' ? 'text' : typeof value, value });
  const projection = { table: { id: selected.id, name: selected.name, primaryKey: 'id', columns, rows: [] },
    cells: [columns.map(column => cell(column.name))], view: { name: selected.name, columns: columns.map(({ name }) => ({ name })), rows: [] }, provenance };
  let outputBytes = encoder.encode(JSON.stringify(projection)).length;
  requireRecord(inputBytes <= RECORD_LIMITS.maxBytes, 'INPUT_BYTE_LIMIT');
  requireRecord(outputBytes <= RECORD_LIMITS.maxBytes, 'OUTPUT_BYTE_LIMIT');
  const ids = new Set(), fields = [...new Set([selected.key, ...selected.columns.map(column => column.source)])];
  for (const raw of rows) {
    const row = recordObject(raw, fields), id = recordText(row[selected.key], true);
    requireRecord(!ids.has(id), 'DUPLICATE_ID'); ids.add(id);
    const tableRow = { id }, values = selected.columns.map(column => {
      const value = recordScalar(row[column.source], column.kind); tableRow[column.id] = value; return value;
    });
    const cells = values.map(cell), viewRow = { cells: values };
    inputBytes += encoder.encode(JSON.stringify(row)).length + (ids.size > 1 ? 1 : 0);
    outputBytes += encoder.encode(JSON.stringify(tableRow) + JSON.stringify(cells) + JSON.stringify(viewRow)).length + 1 + (ids.size > 1 ? 2 : 0);
    requireRecord(inputBytes <= RECORD_LIMITS.maxBytes, 'INPUT_BYTE_LIMIT');
    requireRecord(outputBytes <= RECORD_LIMITS.maxBytes, 'OUTPUT_BYTE_LIMIT');
    projection.table.rows.push(tableRow); projection.cells.push(cells); projection.view.rows.push(viewRow);
  }
  return freezeRecord(projection);
}
export function createRecordReader(acquire) {
  let cached = null, active = false;
  return Object.freeze({
    async read(request = {}, { signal } = {}) {
      const args = recordObject(request);
      requireRecord(Object.keys(args).every(key => key === 'refresh') && (args.refresh === undefined || typeof args.refresh === 'boolean'), 'REQUEST');
      requireRecord(!signal?.aborted, 'ABORTED');
      if (cached && args.refresh !== true) return cached;
      requireRecord(!active, 'BUSY'); active = true;
      try { const next = await acquire(signal); requireRecord(!signal?.aborted, 'ABORTED'); cached = next; return next; }
      finally { active = false; }
    },
    clear() { requireRecord(!active, 'BUSY'); cached = null; },
  });
}
