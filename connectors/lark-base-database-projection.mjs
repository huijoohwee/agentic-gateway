export const LARK_DATABASE_PROJECTION_LIMITS = Object.freeze({
  maxColumns: 64,
  maxRows: 2_000,
  maxBytes: 480_000,
  maxStringBytes: 1_024,
});

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
const KINDS = new Set(['text', 'number', 'boolean']);
const RESULT_FIELDS = new Set(['provider', 'sourceId', 'functionId', 'fetchedAt', 'completeness', 'rows', 'rowCount', 'logId']);
const MAPPING_FIELDS = new Set(['id', 'name', 'key', 'columns']);
const COLUMN_FIELDS = new Set(['id', 'name', 'source', 'kind']);
const encoder = new TextEncoder();
const freeze = Object.freeze;

function requireValue(condition, message) {
  if (!condition) throw new TypeError(`Invalid Lark Database projection: ${message}`);
}
function byteLength(text) { return encoder.encode(text).length; }
function serializedBytes(value) { return byteLength(JSON.stringify(value)); }
function withinBudget(bytes, label) {
  requireValue(bytes <= LARK_DATABASE_PROJECTION_LIMITS.maxBytes, `${label} exceeds serialized UTF-8 byte limit`);
}

// Only own, enumerable data fields are accepted. Do not invoke getters or toJSON.
function record(value, fields, label) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), `${label} must be a plain record`);
  const keys = Reflect.ownKeys(value);
  requireValue(keys.length === fields.size, `${label} has missing or unexpected fields`);
  const copy = {};
  for (const key of keys) {
    requireValue(typeof key === 'string' && !FORBIDDEN.has(key) && fields.has(key), `${label} has unsafe or unexpected fields`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    requireValue(descriptor.enumerable && Object.hasOwn(descriptor, 'value'), `${label} must contain enumerable data fields`);
    copy[key] = descriptor.value;
  }
  return copy;
}
function array(value, min, max, label) {
  requireValue(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype, `${label} must be an array`);
  requireValue(value.length >= min && value.length <= max, `${label} count exceeds limits (${min}..${max})`);
  requireValue(Reflect.ownKeys(value).length === value.length + 1, `${label} must be a dense array without extra fields`);
  const copy = [];
  for (let i = 0; i < value.length; i += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    requireValue(descriptor?.enumerable && Object.hasOwn(descriptor, 'value'), `${label} must be a dense data array`);
    copy.push(descriptor.value);
  }
  return copy;
}
function text(value, label, identity = false) {
  requireValue(typeof value === 'string', `${label} must be a string`);
  requireValue(value.length <= LARK_DATABASE_PROJECTION_LIMITS.maxStringBytes
    && byteLength(value) <= LARK_DATABASE_PROJECTION_LIMITS.maxStringBytes, `${label} exceeds string UTF-8 byte limit`);
  requireValue(!/[\uD800-\uDFFF]/u.test(value), `${label} contains an unpaired surrogate`);
  if (identity) {
    requireValue(value.trim().length > 0 && !FORBIDDEN.has(value.trim()) && !/[\u0000-\u001F\u007F]/u.test(value), `${label} is empty or unsafe`);
  }
  return value;
}
function timestamp(value) {
  text(value, 'fetchedAt');
  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(value);
  requireValue(match && Number.isFinite(Date.parse(value)), 'fetchedAt must be a valid RFC 3339 timestamp with timezone');
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  requireValue(day <= days[month - 1], 'fetchedAt has an invalid calendar date');
  return value;
}
function scalar(value, kind, label) {
  if (value === null) return null;
  if (kind === 'text') return text(value, label);
  requireValue(typeof value === kind && (kind !== 'number' || Number.isFinite(value)), `${label} must be ${kind} or null; no type coercion`);
  return value;
}
function sheetCell(value) {
  // Sheets parseOfficeCell uses null for empty and explicit text to bypass formula/type inference.
  return value === null ? null : freeze({ type: typeof value === 'string' ? 'text' : typeof value, value });
}
function checkedMapping(input) {
  const mapping = record(input, MAPPING_FIELDS, 'mapping');
  text(mapping.id, 'mapping.id', true);
  text(mapping.name, 'mapping.name', true);
  text(mapping.key, 'mapping.key', true);
  const ids = new Set(), names = new Set(), sources = new Set();
  const columns = array(mapping.columns, 1, LARK_DATABASE_PROJECTION_LIMITS.maxColumns, 'mapping.columns').map(raw => {
    const column = record(raw, COLUMN_FIELDS, 'column');
    for (const key of ['id', 'name', 'source']) text(column[key], `column.${key}`, true);
    requireValue(KINDS.has(column.kind), 'unsupported column kind');
    requireValue(column.id !== 'id', 'column.id collides with row.id');
    requireValue(!ids.has(column.id) && !names.has(column.name.trim()) && !sources.has(column.source), 'duplicate mapped column id, name or source');
    ids.add(column.id); names.add(column.name.trim()); sources.add(column.source);
    return column;
  });
  return { ...mapping, columns };
}

export function projectLarkDatabaseResult(result, mapping) {
  const selected = checkedMapping(mapping);
  const input = record(result, RESULT_FIELDS, 'result');
  requireValue(input.provider === 'lark', 'provider must be lark');
  requireValue(input.logId === null || (typeof input.logId === 'string' && /^[A-Za-z0-9_-]{1,256}$/u.test(input.logId)), 'invalid logId');
  const sourceId = text(input.sourceId, 'sourceId', true);
  const functionId = text(input.functionId, 'functionId', true);
  const fetchedAt = timestamp(input.fetchedAt);
  requireValue(input.completeness === 'query-window', 'completeness must be query-window');
  const rows = array(input.rows, 0, LARK_DATABASE_PROJECTION_LIMITS.maxRows, 'rows');
  requireValue(Number.isSafeInteger(input.rowCount) && input.rowCount === rows.length, 'rowCount must match rows.length');
  const provenance = freeze({ sourceId, functionId, fetchedAt, completeness: 'query-window' });
  const columns = freeze(selected.columns.map(({ id, name, kind }) => freeze({ id, name, kind })));
  const tableRows = [], cells = [freeze(columns.map(column => sheetCell(column.name)))], viewRows = [];
  const projection = {
    table: { id: selected.id, name: selected.name, primaryKey: 'id', columns, rows: tableRows },
    cells,
    view: { name: selected.name, columns: freeze(columns.map(({ name }) => freeze({ name }))), rows: viewRows },
    provenance,
  };
  let inputBytes = serializedBytes({ result: { ...input, rows: [] }, mapping: selected });
  let outputBytes = serializedBytes(projection);
  withinBudget(inputBytes, 'input');
  withinBudget(outputBytes, 'output');
  const fields = new Set([selected.key, ...selected.columns.map(column => column.source)]), ids = new Set();
  for (let index = 0; index < rows.length; index += 1) {
    const row = record(rows[index], fields, `row ${index}`);
    const id = text(row[selected.key], `row ${index} key`, true);
    requireValue(!ids.has(id), 'duplicate row id');
    ids.add(id);
    const tableRow = { id }, values = [];
    for (const column of selected.columns) {
      const value = scalar(row[column.source], column.kind, `row ${index} column ${column.id}`);
      tableRow[column.id] = value;
      values.push(value);
    }
    inputBytes += serializedBytes(row) + (index ? 1 : 0);
    withinBudget(inputBytes, 'input');
    const cellRow = freeze(values.map(sheetCell)), viewRow = freeze({ cells: freeze(values) });
    // Account for three independent row arrays; the Sheets array already has its header.
    outputBytes += serializedBytes(tableRow) + serializedBytes(cellRow) + serializedBytes(viewRow) + 1 + (index ? 2 : 0);
    withinBudget(outputBytes, 'output');
    tableRows.push(freeze(tableRow));
    cells.push(cellRow);
    viewRows.push(viewRow);
  }
  freeze(tableRows); freeze(cells); freeze(viewRows);
  freeze(projection.table); freeze(projection.view);
  return freeze(projection);
}
