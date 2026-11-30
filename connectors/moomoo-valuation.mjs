import { check, decimal, integer, opaqueCursor, only, root, string } from './moomoo-rest-wire.mjs';

export const valuationRoutes = Object.freeze({
  quote_valuation_plate_stock_list: 'GET ' + root + 'valuation/plate-stocks',
});
export const valuationNumbers = new Set(['valuation_val', 'forward_value', 'valuation_percentile', 'market_cap']);
const plateSymbol = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;
const stockSymbol = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;
const numericCursor = /^(-?[0-9]+)?$/;
const optionalText = ['sc_name', 'tc_name'];

function plateCode(value) {
  check(typeof value === 'string' && value.length <= 32 && plateSymbol.test(value));
  return value;
}

function plateCursor(value, code = 'INVALID_PARAMETER') {
  check(typeof value === 'string' && value.length <= 1000 && numericCursor.test(value), code);
  return value;
}

export function valuationRequest(inputs, path) {
  only(inputs, ['symbol', 'valuation_type', 'next_key', 'limit', 'sort_type', 'sort_id']);
  const query = new URLSearchParams({ symbol: plateCode(inputs.symbol) });
  if (Object.hasOwn(inputs, 'valuation_type')) query.set('valuation_type', integer(inputs.valuation_type, 1, 3));
  if (Object.hasOwn(inputs, 'next_key')) {
    const cursor = plateCursor(inputs.next_key);
    if (cursor) query.set('next_key', cursor);
  }
  if (Object.hasOwn(inputs, 'limit')) query.set('limit', integer(inputs.limit, 1, 50));
  if (Object.hasOwn(inputs, 'sort_type')) {
    check(['asc', 'desc'].includes(inputs.sort_type));
    query.set('sort_type', inputs.sort_type);
  }
  if (Object.hasOwn(inputs, 'sort_id')) {
    check(['market_cap', 'valuation', 'forward_valuation', 'historical_percentile'].includes(inputs.sort_id));
    query.set('sort_id', inputs.sort_id);
  }
  return { method: 'GET', path: path + '?' + query };
}

function plateRow(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const symbol = string(item.symbol);
  check(stockSymbol.test(symbol), 'INVALID_PAGE');
  const row = { symbol, name: string(item.name) };
  for (const key of optionalText) if (Object.hasOwn(item, key)) row[key] = string(item[key]);
  for (const key of ['valuation_val', 'forward_value', 'valuation_percentile', 'market_cap']) {
    if (key === 'forward_value' && !Object.hasOwn(item, key)) continue;
    row[key] = decimal(item[key]);
  }
  const percentile = Number(row.valuation_percentile);
  check(Number.isFinite(percentile) && percentile >= 0 && percentile <= 100, 'INVALID_PAGE');
  return row;
}

export function valuationPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.stock_list), 'INVALID_PAGE');
  check(data.stock_list.length <= (inputs.limit ?? 10), 'INVALID_PAGE');
  const rows = data.stock_list.map(plateRow);
  const page = response.pagination;
  check(page && typeof page.has_more === 'boolean', 'INVALID_PAGE');
  if (Object.hasOwn(page, 'total')) integer(page.total, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  const cursor = page.next_key == null ? '' : string(page.next_key);
  plateCursor(cursor, 'INVALID_PAGE');
  check(page.has_more ? cursor.length > 0 && cursor !== (inputs.next_key ?? '') && rows.length > 0 : cursor === '', 'INVALID_PAGE');
  return { rows, pagination: { has_more: page.has_more, next_page_token: page.has_more ? cursor : null,
    ...(Object.hasOwn(page, 'total') && { total: page.total }) } };
}

const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const valuationShape = Object.freeze({
  rows_path: Object.freeze(['stock_list']),
  fields: Object.freeze({ symbol: rowField('symbol'), name: rowField('name'), sc_name: rowField('sc_name'),
    tc_name: rowField('tc_name'), valuation_val: rowField('valuation_val'), forward_value: rowField('forward_value'),
    valuation_percentile: rowField('valuation_percentile'), market_cap: rowField('market_cap') }),
  text: Object.freeze(['symbol', 'name', 'sc_name', 'tc_name']),
  decimal_text: Object.freeze(['valuation_val', 'forward_value', 'valuation_percentile', 'market_cap']),
  optional: Object.freeze(['sc_name', 'tc_name', 'forward_value']),
  params: Object.freeze({
    valuation_type: Object.freeze({ enum: Object.freeze([1, 2, 3]) }),
    next_key: Object.freeze({ length: Object.freeze([0, 1000]) }),
    limit: Object.freeze({ integer: Object.freeze([1, 50]) }),
    sort_type: Object.freeze({ enum: Object.freeze(['asc', 'desc']) }),
    sort_id: Object.freeze({ enum: Object.freeze(['market_cap', 'valuation', 'forward_valuation', 'historical_percentile']) }),
  }),
  default_page_size: 10,
  pagination: Object.freeze(['pagination']),
  pagination_mode: 'next_key',
  cursor_limit: 1000,
  row_limit: Object.freeze({ input: 'limit', fallback: 10 }),
});

export function describeMoomooValuation(tool) {
  check(Object.hasOwn(valuationRoutes, tool), 'UNSUPPORTED');
  return structuredClone({ tool, route: valuationRoutes[tool], ...valuationShape });
}
