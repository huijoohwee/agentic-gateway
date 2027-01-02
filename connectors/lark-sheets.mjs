import { LARK_DATABASE_ORIGIN, LARK_DATABASE_LIMITS, requireLark, plain, keys, text, identifier, json, freeze, requestLarkRead } from './lark-base-database-wire.mjs';
import { createLarkCliFetch, createLarkCliReserve } from './lark-cli.mjs';

export const LARK_SHEETS_LIMITS = Object.freeze({
  maxBytes: LARK_DATABASE_LIMITS.maxBytes,
  maxRequestBytes: LARK_DATABASE_LIMITS.maxRequestBytes,
  maxRows: 5_000,
  maxColumns: 200,
  maxCells: 100_000,
  timeoutMs: LARK_DATABASE_LIMITS.timeoutMs,
});

function cellValue(value) {
  if (value === null) return null;
  const type = typeof value;
  requireLark(type === 'string' || type === 'number' || type === 'boolean', 'UNSUPPORTED_CELL');
  if (type === 'string') requireLark(value.length <= 32_767, 'CELL_TOO_LARGE');
  return value;
}

export function createLarkSheetsClient(binding, { fetchImpl = globalThis.fetch, timeoutMs = LARK_SHEETS_LIMITS.timeoutMs } = {}) {
  keys(binding, ['sourceId', 'spreadsheetToken', 'sheetId', 'range', 'identity', 'principalId', 'reserve']);
  requireLark(identifier(binding.sourceId) && identifier(binding.spreadsheetToken) && identifier(binding.sheetId), 'INVALID_BINDING');
  requireLark(text(binding.range, 128) && /^[A-Za-z]+\d+:[A-Za-z]+\d+$/u.test(binding.range), 'INVALID_RANGE');
  requireLark(binding.identity === 'user' && text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  requireLark(typeof binding.reserve === 'function' && typeof fetchImpl === 'function', 'HOST_REQUIRED');
  requireLark(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= LARK_SHEETS_LIMITS.timeoutMs, 'INVALID_TIMEOUT');
  const { sourceId, spreadsheetToken, sheetId, range, identity, principalId, reserve } = binding;
  const source = freeze({ provider: 'lark-sheets', sourceId, spreadsheetToken, sheetId, range, identity, principalId });
  const a1Range = `${sheetId}!${range}`;

  async function read(request = {}, { signal } = {}) {
    keys(request, ['refresh']);
    requireLark(request.refresh === undefined || typeof request.refresh === 'boolean', 'INVALID_REQUEST');
    requireLark(!signal?.aborted, 'ABORTED');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const operationSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      const url = new URL(`/open-apis/sheets/v2/spreadsheets/${encodeURIComponent(spreadsheetToken)}/values/${encodeURIComponent(a1Range)}`, LARK_DATABASE_ORIGIN);
      const effect = Object.freeze({ provider: 'lark', sourceId, spreadsheetToken, sheetId, range: a1Range, identity, principalId,
        operation: 'sheet-values', endpoint: url.href, method: 'GET', bodyJson: null });
      const budget = { remaining: LARK_SHEETS_LIMITS.maxBytes };
      const data = await requestLarkRead(effect, effect => reserve.call(binding, effect), fetchImpl, budget, operationSignal);
      requireLark(plain(data) && plain(data.valueRange), 'INVALID_RESULT');
      const { valueRange } = data;
      requireLark(plain(valueRange) && Array.isArray(valueRange.values), 'INVALID_RESULT');
      requireLark(valueRange.range === a1Range, 'RANGE_MISMATCH');
      const values = valueRange.values;
      requireLark(values.length <= LARK_SHEETS_LIMITS.maxRows, 'ROW_LIMIT');
      const rows = values.map(row => {
        requireLark(Array.isArray(row) && row.length <= LARK_SHEETS_LIMITS.maxColumns, 'COLUMN_LIMIT');
        return row.map(cellValue);
      });
      const cellCount = rows.reduce((sum, row) => sum + row.length, 0);
      requireLark(cellCount <= LARK_SHEETS_LIMITS.maxCells, 'CELL_LIMIT');
      const snapshot = { contract: 'sheet-values/v1', source, fetchedAt: new Date().toISOString(),
        completeness: 'query-window', transactionallyConsistent: false,
        spreadsheetToken, sheetId, range, rows, losses: [] };
      json(snapshot, LARK_SHEETS_LIMITS.maxBytes);
      return freeze(snapshot);
    } finally { clearTimeout(timer); controller.abort(); }
  }
  return Object.freeze({ read });
}

export function createLarkSheetsCliClient(binding, {
  timeoutMs = LARK_SHEETS_LIMITS.timeoutMs, binary, profile, cwd, env, expiresInMs, cacheMs, now, execFileImpl, authorize,
} = {}) {
  keys(binding, ['sourceId', 'spreadsheetToken', 'sheetId', 'range', 'principalId']);
  requireLark(identifier(binding.sourceId) && identifier(binding.spreadsheetToken) && identifier(binding.sheetId), 'INVALID_BINDING');
  requireLark(text(binding.range, 128) && /^[A-Za-z]+\d+:[A-Za-z]+\d+$/u.test(binding.range), 'INVALID_RANGE');
  requireLark(text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  const cliOptions = { identity: 'user', binary, profile, cwd, env, timeoutMs, execFileImpl };
  return createLarkSheetsClient({
    ...binding, identity: 'user',
    reserve: createLarkCliReserve({ ...cliOptions, principalId: binding.principalId, expiresInMs, cacheMs, now, authorize }),
  }, { timeoutMs, fetchImpl: createLarkCliFetch(cliOptions) });
}
