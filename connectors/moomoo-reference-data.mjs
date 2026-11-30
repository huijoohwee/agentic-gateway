import { check, completePage, decimal, integer, marketDate, only, readWire, root, string } from './moomoo-rest-wire.mjs';

export const referenceDataRoutes = Object.freeze({
  quote_search_quote: 'GET ' + root + 'search-quote',
  quote_stock_basicinfo: 'POST ' + root + 'stock-basicinfo',
  quote_historical_info: 'GET ' + root + '{symbol}/historical-info',
});
const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;
const control = /[\u0000-\u001f\u007f]/u;

function securityCode(value, limit = 32) {
  check(typeof value === 'string' && value.length <= limit && symbolPattern.test(value));
  return value;
}

function keyword(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 200 &&
    value.isWellFormed() && value.trim().length > 0 && !control.test(value));
  return value;
}

function codeList(value) {
  check(Array.isArray(value) && value.length > 0 && value.length <= 400);
  const codes = value.map(item => securityCode(item));
  check(new Set(codes).size === codes.length);
  return codes;
}

function boolean(value) {
  check(typeof value === 'boolean', 'INVALID_PAGE');
  return value;
}

function identifier(value) {
  const text = decimal(value);
  check(/^\d+$/.test(text), 'INVALID_PAGE');
  return text;
}

export function buildMoomooReferenceDataRequest(tool, inputs) {
  check(typeof tool === 'string' && Object.hasOwn(referenceDataRoutes, tool), 'UNSUPPORTED');
  const [method, path] = referenceDataRoutes[tool].split(' ');
  if (tool === 'quote_search_quote') {
    only(inputs, ['keyword', 'page_size']);
    const query = new URLSearchParams({ keyword: keyword(inputs.keyword) });
    if (Object.hasOwn(inputs, 'page_size')) query.set('page_size', integer(inputs.page_size, 1, 100));
    return { method, path: path + '?' + query };
  }
  if (tool === 'quote_stock_basicinfo') {
    only(inputs, ['code_list']);
    return { method, path, body: { code_list: codeList(inputs.code_list) } };
  }
  only(inputs, ['symbol', 'date']);
  const code = securityCode(inputs.symbol);
  marketDate(inputs.date, 'INVALID_PARAMETER');
  const query = new URLSearchParams({ date: inputs.date });
  return { method, path: path.replace('{symbol}', encodeURIComponent(code)) + '?' + query };
}

function searchRow(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const row = {
    market: string(item.market),
    code: securityCode(item.code, 128),
    name: string(item.name),
    sc_name: string(item.sc_name),
    tc_name: string(item.tc_name),
  };
  row.sec_type = typeof item.sec_type === 'string' ? string(item.sec_type) : integer(item.sec_type, 0, 2147483647, 'INVALID_PAGE');
  if (Object.hasOwn(item, 'stock_id')) row.stock_id = identifier(item.stock_id);
  return row;
}

function stockBasicRow(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const row = {
    code: securityCode(item.code),
    name: string(item.name),
    lot_size: integer(item.lot_size, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    stock_type: string(item.stock_type),
    listing_date: integer(item.listing_date, 0, 8640000000000000, 'INVALID_PAGE'),
    stock_id: identifier(item.stock_id),
    suspension: boolean(item.suspension),
    state: string(item.state),
    contract_size: item.contract_size === null ? null : integer(item.contract_size, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    main_contract: boolean(item.main_contract),
    stock_child_type: string(item.stock_child_type),
  };
  for (const key of ['sc_name', 'tc_name', 'exchange', 'stock_owner']) {
    if (Object.hasOwn(item, key)) row[key] = string(item[key]);
  }
  return row;
}

function historicalRow(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const row = {
    code: string(item.code),
    src_code: string(item.src_code),
    exchange: string(item.exchange),
    name: string(item.name),
    sc_name: string(item.sc_name),
    tc_name: string(item.tc_name),
  };
  if (Object.hasOwn(item, 'listing_time')) row.listing_time = integer(item.listing_time, 0, 8640000000000, 'INVALID_PAGE');
  if (Object.hasOwn(item, 'delisting_flag')) row.delisting_flag = boolean(item.delisting_flag);
  if (Object.hasOwn(item, 'delisting_time')) row.delisting_time = integer(item.delisting_time, 0, 8640000000000, 'INVALID_PAGE');
  return row;
}

const errors = Object.freeze({
  [-3]: 'INVALID_PARAMETER',
  [-7]: 'INVALID_SYMBOL',
  [-8]: 'UNSUPPORTED',
  [-9]: 'PERMISSION_DENIED',
  [-10]: 'NO_DATA',
  [-11]: 'RATE_LIMITED',
});

export function projectMoomooReferenceDataResponse(tool, inputs, wire) {
  const request = buildMoomooReferenceDataRequest(tool, inputs);
  const response = readWire(wire);
  check(Number.isSafeInteger(response?.ret_code), 'INVALID_PAGE');
  if (response.ret_code !== 0) check(false, errors[response.ret_code] ?? 'PROVIDER_ERROR');
  completePage(response.pagination);
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  if (tool === 'quote_search_quote') {
    check(Array.isArray(data.items) && data.items.length <= (inputs.page_size ?? 10), 'INVALID_PAGE');
    return { rows: data.items.map(searchRow) };
  }
  if (tool === 'quote_stock_basicinfo') {
    check(Array.isArray(data.basic_list) && data.basic_list.length <= request.body.code_list.length, 'INVALID_PAGE');
    const rows = data.basic_list.map(stockBasicRow);
    const requested = new Set(request.body.code_list);
    check(new Set(rows.map(row => row.code)).size === rows.length && rows.every(row => requested.has(row.code)), 'INVALID_PAGE');
    return { rows };
  }
  check(Array.isArray(data.items) && data.items.length <= 600, 'INVALID_PAGE');
  return { rows: data.items.map(historicalRow) };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
const searchText = ['market', 'code', 'name', 'sc_name', 'tc_name'];
const searchFields = [...searchText, 'sec_type', 'stock_id'];
const basicText = ['code', 'name', 'sc_name', 'tc_name', 'stock_type', 'exchange', 'state', 'stock_child_type', 'stock_owner'];
const basicFields = [...basicText, 'lot_size', 'listing_date', 'stock_id', 'suspension', 'contract_size', 'main_contract'];
const historicalText = ['code', 'src_code', 'exchange', 'name', 'sc_name', 'tc_name'];
const historicalFields = [...historicalText, 'listing_time', 'delisting_flag', 'delisting_time'];
const shapes = Object.freeze({
  quote_search_quote: Object.freeze({
    rows_path: Object.freeze(['items']),
    fields: Object.freeze(rowFields(searchFields)),
    text: Object.freeze(searchText),
    decimal_text: Object.freeze(['stock_id']),
    optional: Object.freeze(['stock_id']),
    params: Object.freeze({
      keyword: Object.freeze({ length: Object.freeze([1, 200]) }),
      page_size: Object.freeze({ integer: Object.freeze([1, 100]) }),
    }),
    default_page_size: 10,
    row_limit: Object.freeze({ input: 'page_size', fallback: 10 }),
  }),
  quote_stock_basicinfo: Object.freeze({
    rows_path: Object.freeze(['basic_list']),
    fields: Object.freeze(rowFields(basicFields)),
    text: Object.freeze(basicText),
    integers: Object.freeze(['lot_size', 'listing_date', 'contract_size']),
    decimal_text: Object.freeze(['stock_id']),
    booleans: Object.freeze(['suspension', 'main_contract']),
    nullable: Object.freeze(['contract_size']),
    optional: Object.freeze(['sc_name', 'tc_name', 'exchange', 'stock_owner']),
    params: Object.freeze({ code_list: Object.freeze({ string_array: Object.freeze({ min: 1, max: 400 }) }) }),
    series_limit: 400,
  }),
  quote_historical_info: Object.freeze({
    rows_path: Object.freeze(['items']),
    fields: Object.freeze({ symbol: inputField('symbol'), date: inputField('date'), ...rowFields(historicalFields) }),
    text: Object.freeze(['symbol', 'date', ...historicalText]),
    integers: Object.freeze(['listing_time', 'delisting_time']),
    booleans: Object.freeze(['delisting_flag']),
    optional: Object.freeze(['listing_time', 'delisting_flag', 'delisting_time']),
    params: Object.freeze({ date: Object.freeze({ length: Object.freeze([10, 10]) }) }),
    series_limit: 600,
  }),
});

export function describeMoomooReferenceData(tool) {
  check(typeof tool === 'string' && Object.hasOwn(shapes, tool), 'UNSUPPORTED');
  const shape = shapes[tool];
  return structuredClone({ tool, route: referenceDataRoutes[tool], ...shape });
}

export function buildMoomooReferenceDataArguments(tool, inputs) {
  check(tool === 'quote_stock_basicinfo', 'INVALID_MAPPING');
  return buildMoomooReferenceDataRequest(tool, inputs).body;
}
