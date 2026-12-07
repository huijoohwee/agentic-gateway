import { identifier, freeze as deepFreeze } from './lark-base-database-wire.mjs';
import { projectScalarRows } from './record-snapshot-internal.mjs';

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
  return projectRows(rows, selected, provenance, serializedBytes({ result: { ...input, rows: [] }, mapping: selected }));
}

function snapshotJson(value, depth = 0, budget = { nodes: 0, bytes: 0 }) {
  requireValue(depth <= 12, 'snapshot nesting exceeds limit');
  requireValue(++budget.nodes <= LARK_DATABASE_PROJECTION_LIMITS.maxBytes, 'snapshot traversal exceeds limit');
  if (typeof value === 'string') {
    budget.bytes += encoder.encode(value).length;
    withinBudget(budget.bytes, 'input');
    return value;
  }
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') { requireValue(Number.isFinite(value), 'invalid snapshot number'); return value; }
  if (Array.isArray(value)) return array(value, 0, LARK_DATABASE_PROJECTION_LIMITS.maxBytes, 'snapshot array').map(item => snapshotJson(item, depth + 1, budget));
  requireValue(value !== undefined && typeof value === 'object', 'invalid snapshot value');
  const fields = record(value, new Set(Object.keys(value)), 'snapshot record');
  return Object.fromEntries(Object.entries(fields).map(([key, item]) => {
    budget.bytes += encoder.encode(key).length;
    withinBudget(budget.bytes, 'input');
    return [key, snapshotJson(item, depth + 1, budget)];
  }));
}

export function projectLarkBaseSnapshot(snapshot, mapping) {
  const input = record(snapshot, new Set(['contract', 'source', 'fetchedAt', 'completeness', 'transactionallyConsistent', 'columns', 'rows', 'rawRecords', 'losses']), 'snapshot');
  requireValue(input.contract === 'record-snapshot/v1' && input.completeness === 'query-window'
    && input.transactionallyConsistent === false, 'invalid snapshot contract');
  const source = record(input.source, new Set(['provider', 'sourceId', 'tableId', 'viewId', 'identity', 'principalId']), 'source');
  requireValue(source.provider === 'lark-base' && source.identity === 'user'
    && identifier(source.sourceId) && identifier(source.tableId)
    && (source.viewId === null || identifier(source.viewId)), 'invalid source');
  for (const key of ['sourceId', 'tableId', 'principalId']) text(source[key], key, true);
  if (source.viewId !== null) text(source.viewId, 'viewId', true);
  const fetchedAt = timestamp(input.fetchedAt);
  const target = record(mapping, new Set(['id', 'name']), 'mapping');
  const columns = array(input.columns, 1, LARK_DATABASE_PROJECTION_LIMITS.maxColumns, 'columns').map(raw => {
    const column = record(raw, new Set(['id', 'name', 'kind']), 'column');
    return { ...column, source: column.id };
  });
  const selected = checkedMapping({ ...target, key: 'id', columns });
  const rows = array(input.rows, 0, LARK_DATABASE_PROJECTION_LIMITS.maxRows, 'rows');
  const rawRecords = array(input.rawRecords, rows.length, rows.length, 'rawRecords');
  const losses = array(input.losses, 0, columns.length, 'losses');
  const selectedIds = new Set(columns.map(column => column.id)), lossIds = new Set();
  for (const raw of losses) {
    const loss = record(raw, new Set(['fieldId', 'kind']), 'loss');
    requireValue(selectedIds.has(loss.fieldId) && !lossIds.has(loss.fieldId) && loss.kind === 'rich-text-display', 'invalid loss');
    lossIds.add(loss.fieldId);
  }
  const safe = snapshotJson(input), observedLosses = new Set();
  withinBudget(serializedBytes({ snapshot: safe, mapping: target }), 'input');
  for (let index = 0; index < rawRecords.length; index++) {
    const raw = record(safe.rawRecords[index], new Set(['id', 'fields']), 'raw record');
    const fields = record(raw.fields, selectedIds, 'raw fields');
    const row = record(rows[index], new Set(['id', ...selectedIds]), 'row');
    const prefix = `${source.sourceId}:${source.tableId}:`;
    requireValue(raw.id === row.id && typeof row.id === 'string'
      && row.id.startsWith(prefix) && identifier(row.id.slice(prefix.length)), 'invalid namespaced record id');
    for (const column of columns) {
      let value = fields[column.id];
      if (column.kind === 'text' && Array.isArray(value)) {
        requireValue(value.every(part => part !== null && typeof part === 'object' && !Array.isArray(part)
          && ['text', 'url'].includes(part.type) && typeof part.text === 'string'), 'invalid raw text');
        observedLosses.add(column.id);
        value = value.map(part => part.text).join('');
      }
      requireValue(value === scalar(row[column.id], column.kind, 'snapshot cell'), 'raw and scalar values disagree');
    }
  }
  requireValue(observedLosses.size === lossIds.size && [...observedLosses].every(id => lossIds.has(id)), 'losses disagree with raw records');
  const provenance = deepFreeze({ ...source, fetchedAt, completeness: 'query-window', transactionallyConsistent: false, losses: safe.losses });
  return projectRows(rows, selected, provenance, 0);
}

function projectRows(rows, selected, provenance, inputBytes) {
  try { return projectScalarRows(rows, selected, provenance, inputBytes); }
  catch (error) {
    const messages = {
      RECORD_OBJECT: 'row must be a plain record',
      RECORD_FIELDS: 'row has missing or unexpected fields',
      RECORD_KEY: 'row has unsafe fields',
      RECORD_ACCESSOR: 'row must contain enumerable data fields',
      RECORD_TEXT: 'row key or scalar string exceeds string UTF-8 byte limit or contains an unpaired surrogate',
      RECORD_IDENTITY: 'row key is empty or unsafe',
      RECORD_SCALAR: 'invalid scalar type; no type coercion',
      RECORD_DUPLICATE_ID: 'duplicate row id',
      RECORD_INPUT_BYTE_LIMIT: 'input exceeds serialized UTF-8 byte limit',
      RECORD_OUTPUT_BYTE_LIMIT: 'output exceeds serialized UTF-8 byte limit',
    };
    requireValue(false, messages[error.message] ?? 'invalid scalar projection');
  }
}
