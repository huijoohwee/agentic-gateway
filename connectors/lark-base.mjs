import { LARK_DATABASE_ORIGIN, requireLark, plain, keys, text, identifier, json, freeze, requestLarkRead } from './lark-base-database-wire.mjs';
import { createLarkCliFetch, createLarkCliReserve } from './lark-cli.mjs';
export { projectLarkBaseSnapshot } from './lark-base-database-projection.mjs';

export const LARK_BASE_LIMITS = Object.freeze({
  maxRows: 2_000, maxFields: 1_000, maxColumns: 64, maxPages: 10, maxRequests: 24,
  maxBytes: 480_000, maxRequestBytes: 16_000, maxStringBytes: 1_024, timeoutMs: 30_000,
});
const kinds = new Map([[1, 'text'], [2, 'number'], [7, 'boolean']]);
const encoder = new TextEncoder();

function cell(value, kind, fieldId, losses) {
  if (value === null) return null;
  if (kind === 'text' && Array.isArray(value)) {
    requireLark(value.every(part => plain(part) && ['text', 'url'].includes(part.type) && typeof part.text === 'string'), 'UNSUPPORTED_CELL');
    losses.add(fieldId);
    value = value.map(part => part.text).join('');
  }
  requireLark(typeof value === (kind === 'text' ? 'string' : kind), 'INVALID_CELL');
  if (kind === 'text') requireLark(encoder.encode(value).byteLength <= LARK_BASE_LIMITS.maxStringBytes
    && !/[\uD800-\uDFFF]/u.test(value), 'INVALID_CELL');
  if (kind === 'number') requireLark(Number.isFinite(value), 'INVALID_CELL');
  return value;
}

export function createLarkBaseClient(binding, { fetchImpl = globalThis.fetch, timeoutMs = LARK_BASE_LIMITS.timeoutMs } = {}) {
  keys(binding, ['sourceId', 'baseToken', 'tableId', 'viewId', 'identity', 'principalId', 'fieldIds', 'fieldNames', 'reserve']);
  requireLark(identifier(binding.sourceId) && identifier(binding.baseToken) && identifier(binding.tableId), 'INVALID_BINDING');
  requireLark(binding.viewId === undefined || identifier(binding.viewId), 'INVALID_BINDING');
  requireLark(binding.identity === 'user' && text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  requireLark(typeof binding.reserve === 'function' && typeof fetchImpl === 'function', 'HOST_REQUIRED');
  requireLark(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= LARK_BASE_LIMITS.timeoutMs, 'INVALID_TIMEOUT');
  const hasFieldIds = Array.isArray(binding.fieldIds) && binding.fieldIds.length > 0;
  const hasFieldNames = Array.isArray(binding.fieldNames) && binding.fieldNames.length > 0;
  requireLark(hasFieldIds !== hasFieldNames, 'INVALID_FIELDS');
  const fieldSelectors = hasFieldIds ? binding.fieldIds : binding.fieldNames;
  requireLark(fieldSelectors.length <= LARK_BASE_LIMITS.maxColumns
    && new Set(fieldSelectors).size === fieldSelectors.length, 'INVALID_FIELDS');
  if (hasFieldIds) requireLark(fieldSelectors.every(id => identifier(id) && id !== 'id'), 'INVALID_FIELDS');
  else requireLark(fieldSelectors.every(name => text(name, LARK_BASE_LIMITS.maxStringBytes)), 'INVALID_FIELDS');
  const { sourceId, baseToken, tableId, identity, principalId, reserve } = binding;
  const viewId = binding.viewId ?? null, selectById = hasFieldIds, selectedKeys = [...fieldSelectors];
  const source = freeze({ provider: 'lark-base', sourceId, tableId, viewId, identity, principalId });
  let cached = null, active = false;

  async function acquire(signal) {
    const budget = { remaining: LARK_BASE_LIMITS.maxBytes };
    let requests = 0;
    async function pages(operation, body, maximum) {
      const items = [], cursors = new Set();
      let cursor = null, total = null;
      for (let page = 0; page < LARK_BASE_LIMITS.maxPages; page++) {
        requireLark(++requests <= LARK_BASE_LIMITS.maxRequests, 'REQUEST_LIMIT');
        const resource = operation === 'fields' ? 'fields' : 'records/search';
        const url = new URL(`/open-apis/bitable/v1/apps/${encodeURIComponent(baseToken)}/tables/${encodeURIComponent(tableId)}/${resource}`, LARK_DATABASE_ORIGIN);
        const pageSize = operation === 'fields' ? 100 : 500;
        url.searchParams.set('page_size', String(pageSize));
        if (cursor !== null) url.searchParams.set('page_token', cursor);
        const method = operation === 'fields' ? 'GET' : 'POST', bodyJson = body ? json(body) : null;
        const effect = Object.freeze({ provider: 'lark', sourceId, baseToken, tableId, viewId, identity, principalId,
          operation, endpoint: url.href, method, bodyJson });
        const data = await requestLarkRead(effect, effect => reserve.call(binding, effect), fetchImpl, budget, signal);
        requireLark(Array.isArray(data.items) && data.items.length <= pageSize && typeof data.has_more === 'boolean', 'INVALID_PAGE');
        if (data.total !== undefined) {
          requireLark(Number.isSafeInteger(data.total) && data.total >= 0 && data.total <= maximum
            && (total === null || data.total === total), 'INVALID_TOTAL');
          total = data.total;
        }
        items.push(...data.items);
        requireLark(items.length <= maximum, 'ROW_LIMIT');
        if (!data.has_more) {
          // has_more=false is the authoritative end-of-pagination signal;
          // Lark may still return a non-empty page_token on the last page.
          requireLark(total === null || total === items.length, 'INCOMPLETE_RESULT');
          return items;
        }
        requireLark(data.items.length > 0 && text(data.page_token, 2_048) && !cursors.has(data.page_token), 'INVALID_CURSOR');
        requireLark(items.length < maximum, 'INCOMPLETE_RESULT');
        cursor = data.page_token;
        cursors.add(cursor);
      }
      requireLark(false, 'PAGE_LIMIT');
    }

    async function schema() {
      const fields = await pages('fields', null, LARK_BASE_LIMITS.maxFields);
      const ids = new Set(), names = new Set(), selected = new Map(), definitions = new Map();
      for (const field of fields) {
        requireLark(plain(field) && identifier(field.field_id) && text(field.field_name, LARK_BASE_LIMITS.maxStringBytes)
          && !ids.has(field.field_id) && !names.has(field.field_name.trim()), 'INVALID_SCHEMA');
        ids.add(field.field_id); names.add(field.field_name.trim());
        const matches = selectById ? field.field_id : field.field_name.trim();
        if (selectedKeys.includes(matches)) {
          requireLark(field.field_name.trim().length > 0 && encoder.encode(field.field_name).byteLength <= LARK_BASE_LIMITS.maxStringBytes
            && !['__proto__', 'constructor', 'prototype'].includes(field.field_name.trim()) && !/[\uD800-\uDFFF]/u.test(field.field_name), 'INVALID_SCHEMA');
          requireLark(kinds.has(field.type), 'UNSUPPORTED_FIELD');
          selected.set(field.field_id, { id: field.field_id, name: field.field_name, kind: kinds.get(field.type) });
          definitions.set(field.field_id, field);
        }
      }
      requireLark(selected.size === selectedKeys.length, 'MISSING_FIELD');
      const orderedColumns = selectedKeys.map(key => {
        const match = selectById
          ? [...selected.values()].find(column => column.id === key)
          : [...selected.values()].find(column => column.name === key);
        return match;
      });
      requireLark(orderedColumns.every(Boolean), 'MISSING_FIELD');
      return { columns: orderedColumns, signature: json(orderedColumns.map(column => definitions.get(column.id)), LARK_BASE_LIMITS.maxBytes) };
    }

    const { columns, signature } = await schema();
    const records = await pages('records', { field_names: columns.map(column => column.name), automatic_fields: false,
      ...(viewId ? { view_id: viewId } : {}) }, LARK_BASE_LIMITS.maxRows);
    const rows = [], rawRecords = [], ids = new Set(), losses = new Set();
    const names = new Set(columns.map(column => column.name));
    for (const record of records) {
      requireLark(plain(record) && identifier(record.record_id) && !ids.has(record.record_id) && plain(record.fields), 'INVALID_RECORD');
      requireLark(Object.keys(record.fields).every(name => names.has(name)), 'UNEXPECTED_FIELD');
      ids.add(record.record_id);
      const id = `${sourceId}:${tableId}:${record.record_id}`, row = { id }, fields = {};
      for (const column of columns) {
        const value = Object.hasOwn(record.fields, column.name) ? record.fields[column.name] : null;
        row[column.id] = cell(value, column.kind, column.id, losses);
        fields[column.id] = value;
      }
      rows.push(row); rawRecords.push({ id, fields });
    }
    requireLark(signature === (await schema()).signature, 'SCHEMA_DRIFT');
    requireLark(!signal.aborted, 'ABORTED');
    const snapshot = { contract: 'record-snapshot/v1', source, fetchedAt: new Date().toISOString(), completeness: 'query-window',
      transactionallyConsistent: false, columns, rows, rawRecords,
      losses: [...losses].map(fieldId => ({ fieldId, kind: 'rich-text-display' })) };
    json(snapshot, LARK_BASE_LIMITS.maxBytes);
    return freeze(snapshot);
  }

  async function read(request = {}, { signal } = {}) {
    keys(request, ['refresh']);
    requireLark(request.refresh === undefined || typeof request.refresh === 'boolean', 'INVALID_REQUEST');
    requireLark(!signal?.aborted, 'ABORTED');
    if (cached && request.refresh !== true) return cached;
    requireLark(!active, 'BUSY');
    active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const operationSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      const snapshot = await acquire(operationSignal);
      cached = snapshot;
      return snapshot;
    } finally { clearTimeout(timer); controller.abort(); active = false; }
  }
  function clear() { requireLark(!active, 'BUSY'); cached = null; }
  return Object.freeze({ read, clear });
}

export function createLarkBaseCliClient(binding, {
  timeoutMs = LARK_BASE_LIMITS.timeoutMs,
  binary,
  profile,
  cwd,
  env,
  expiresInMs,
  cacheMs,
  now,
  execFileImpl,
  authorize,
} = {}) {
  keys(binding, ['sourceId', 'baseToken', 'tableId', 'viewId', 'principalId', 'fieldIds', 'fieldNames']);
  requireLark(identifier(binding.sourceId) && identifier(binding.baseToken) && identifier(binding.tableId), 'INVALID_BINDING');
  requireLark(binding.viewId === undefined || identifier(binding.viewId), 'INVALID_BINDING');
  requireLark(text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  const hasCliFieldIds = Array.isArray(binding.fieldIds) && binding.fieldIds.length > 0;
  const hasCliFieldNames = Array.isArray(binding.fieldNames) && binding.fieldNames.length > 0;
  requireLark(hasCliFieldIds !== hasCliFieldNames, 'INVALID_FIELDS');
  const cliFieldSelectors = hasCliFieldIds ? binding.fieldIds : binding.fieldNames;
  requireLark(cliFieldSelectors.length <= LARK_BASE_LIMITS.maxColumns
    && new Set(cliFieldSelectors).size === cliFieldSelectors.length, 'INVALID_FIELDS');
  if (hasCliFieldIds) requireLark(cliFieldSelectors.every(id => identifier(id) && id !== 'id'), 'INVALID_FIELDS');
  else requireLark(cliFieldSelectors.every(name => text(name, LARK_BASE_LIMITS.maxStringBytes)), 'INVALID_FIELDS');
  const cliOptions = { identity: 'user', binary, profile, cwd, env, timeoutMs, execFileImpl };
  return createLarkBaseClient({
    ...binding,
    identity: 'user',
    reserve: createLarkCliReserve({
      ...cliOptions,
      principalId: binding.principalId,
      expiresInMs,
      cacheMs,
      now,
      authorize,
    }),
  }, {
    timeoutMs,
    fetchImpl: createLarkCliFetch(cliOptions),
  });
}
