import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMoomooReferenceDataArguments,
  buildMoomooReferenceDataRequest,
  describeMoomooReferenceData,
  projectMoomooReferenceDataResponse,
  referenceDataRoutes,
} from 'agentic-gateway/connectors/moomoo-reference-data';

const wire = value => JSON.stringify(value);
const page = (tool, inputs, value) => projectMoomooReferenceDataResponse(tool, inputs, wire(value));
const search = 'quote_search_quote';
const basic = 'quote_stock_basicinfo';
const historical = 'quote_historical_info';

test('reference-data routes and requests preserve the documented transport boundaries', () => {
  assert.deepEqual(referenceDataRoutes, {
    quote_search_quote: 'GET /api/v1.0/quote/search-quote',
    quote_stock_basicinfo: 'POST /api/v1.0/quote/stock-basicinfo',
    quote_historical_info: 'GET /api/v1.0/quote/{symbol}/historical-info',
  });
  assert.deepEqual(buildMoomooReferenceDataRequest(search, { keyword: 'CPI & Fed', page_size: 100 }), {
    method: 'GET', path: '/api/v1.0/quote/search-quote?keyword=CPI+%26+Fed&page_size=100',
  });
  assert.deepEqual(buildMoomooReferenceDataRequest(basic, { code_list: ['HK.00700', 'US.AAPL'] }), {
    method: 'POST', path: '/api/v1.0/quote/stock-basicinfo', body: { code_list: ['HK.00700', 'US.AAPL'] },
  });
  assert.deepEqual(buildMoomooReferenceDataRequest(historical, { symbol: 'US.AAPL', date: '2026-11-30' }), {
    method: 'GET', path: '/api/v1.0/quote/US.AAPL/historical-info?date=2026-11-30',
  });
  assert.deepEqual(buildMoomooReferenceDataArguments(basic, { code_list: ['HK.00700'] }), { code_list: ['HK.00700'] });
  assert.throws(() => buildMoomooReferenceDataArguments(search, { keyword: 'AAPL' }), /INVALID_MAPPING/);
  assert.throws(() => buildMoomooReferenceDataArguments(historical, { symbol: 'US.AAPL', date: '2026-11-30' }), /INVALID_MAPPING/);
});

test('reference-data requests reject unknown, malformed and unbounded inputs', () => {
  for (const inputs of [
    {}, { keyword: '' }, { keyword: ' ' }, { keyword: 'x', page_size: 0 }, { keyword: 'x', page_size: 101 },
    { keyword: 'x', page_size: 1.5 }, { keyword: 'x', extra: true }, { keyword: 'x\u0000' }, { keyword: 'x'.repeat(201) },
  ]) assert.throws(() => buildMoomooReferenceDataRequest(search, inputs), /INVALID_PARAMETER/);
  for (const code_list of [[], ['HK.00700', 'HK.00700'], ['hk.00700'], ['HK.00700', 1], Array.from({ length: 401 }, (_, i) => `US.${i}`)]) {
    assert.throws(() => buildMoomooReferenceDataRequest(basic, { code_list }), /INVALID_PARAMETER/);
  }
  for (const inputs of [
    { symbol: 'US.AAPL' }, { symbol: 'US.AAPL', date: '2026-02-30' }, { symbol: 'US.AAPL', date: '20261130' },
    { symbol: 'us.AAPL', date: '2026-11-30' }, { symbol: 'US.AAPL', date: '2026-11-30', extra: true },
  ]) assert.throws(() => buildMoomooReferenceDataRequest(historical, inputs), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooReferenceDataRequest('toString', {}), /UNSUPPORTED/);
  assert.throws(() => describeMoomooReferenceData('toString'), /UNSUPPORTED/);
});

test('security search preserves names, source security type and exact optional identifiers', () => {
  const item = { market: 'US', code: 'US.AAPL', name: 'Apple', sc_name: '苹果', tc_name: '蘋果', sec_type: 0,
    stock_id: 'idToken' };
  const raw = wire({ ret_code: 0, data: { items: [item] } }).replace('"idToken"', '9007199254740993');
  assert.deepEqual(projectMoomooReferenceDataResponse(search, { keyword: 'Apple', page_size: 1 }, raw).rows,
    [{ ...item, stock_id: '9007199254740993' }]);
  const minimal = { market: 'HK', code: 'HK.00700', name: 'TENCENT', sc_name: '腾讯控股', tc_name: '騰訊控股', sec_type: 'STOCK' };
  assert.deepEqual(page(search, { keyword: 'Tencent' }, { ret_code: 0, data: { items: [minimal] } }).rows, [minimal]);
  assert.deepEqual(page(search, { keyword: 'none' }, { ret_code: 0, data: { items: [] } }).rows, []);
  assert.throws(() => page(search, { keyword: 'x', page_size: 1 }, { ret_code: 0, data: { items: [minimal, minimal] } }), /INVALID_PAGE/);
  assert.throws(() => page(search, { keyword: 'x' }, { ret_code: 0, data: { items: [{ ...minimal, stock_id: -1 }] } }), /INVALID_PAGE/);
  assert.throws(() => page(search, { keyword: 'x' }, { ret_code: 0, data: { items: [minimal] }, pagination: { has_more: true } }), /INCOMPLETE_PAGE/);
});

test('stock basic info preserves nullable and optional fields and accepts partial symbol results', () => {
  const item = { code: 'HK.TCH260629C390000', name: 'Tencent call', sc_name: '腾讯购', tc_name: '騰訊購', lot_size: 100,
    stock_type: 'DRVT', exchange: 'SEHK', listing_date: 1087315200000, stock_id: 'idToken', suspension: false,
    state: 'NORMAL', contract_size: 100, main_contract: false, stock_child_type: 'CALL', stock_owner: 'HK.00700' };
  const raw = wire({ ret_code: 0, data: { basic_list: [item] } }).replace('"idToken"', '9007199254740993');
  assert.deepEqual(projectMoomooReferenceDataResponse(basic, { code_list: [item.code, 'US.AAPL'] }, raw).rows,
    [{ ...item, stock_id: '9007199254740993' }]);
  const minimal = { code: 'US.AAPL', name: 'Apple', lot_size: 1, stock_type: 'STOCK', listing_date: 0,
    stock_id: 42, suspension: false, state: 'NORMAL', contract_size: null, main_contract: false, stock_child_type: 'N/A' };
  assert.deepEqual(page(basic, { code_list: [minimal.code] }, { ret_code: 0, data: { basic_list: [minimal] } }).rows,
    [{ ...minimal, stock_id: '42' }]);
  assert.throws(() => page(basic, { code_list: ['US.AAPL'] }, { ret_code: 0, data: { basic_list: [{ ...minimal, code: 'HK.00700' }] } }), /INVALID_PAGE/);
  assert.throws(() => page(basic, { code_list: ['US.AAPL'] }, { ret_code: 0, data: { basic_list: [minimal, minimal] } }), /INVALID_PAGE/);
  assert.throws(() => page(basic, { code_list: ['US.AAPL'] }, { ret_code: 0, data: { basic_list: [{ ...minimal, suspension: 0 }] } }), /INVALID_PAGE/);
});

test('historical lookup preserves effective clocks and accepts empty or minimal results', () => {
  const item = { code: 'HK.00700', src_code: '00700', exchange: 'SEHK', name: 'TENCENT', sc_name: '腾讯控股', tc_name: '騰訊控股',
    listing_time: 1087315200, delisting_flag: false, delisting_time: 0 };
  assert.deepEqual(page(historical, { symbol: 'HK.00700', date: '2026-11-30' }, { ret_code: 0, data: { items: [item] } }).rows, [item]);
  const minimal = { code: '', src_code: 'OLD', exchange: 'SEHK', name: 'Old', sc_name: '旧', tc_name: '舊' };
  assert.deepEqual(page(historical, { symbol: 'HK.00700', date: '2000-01-01' }, { ret_code: 0, data: { items: [minimal] } }).rows, [minimal]);
  assert.deepEqual(page(historical, { symbol: 'HK.00700', date: '2000-01-01' }, { ret_code: 0, data: { items: [] } }).rows, []);
  assert.throws(() => page(historical, { symbol: 'HK.00700', date: '2026-11-30' },
    { ret_code: 0, data: { items: [{ ...item, delisting_flag: 0 }] } }), /INVALID_PAGE/);
});

test('reference-data provider errors map to typed refusals', () => {
  const cases = new Map([
    [-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-2, 'PROVIDER_ERROR'],
  ]);
  for (const [ret_code, code] of cases) {
    assert.throws(() => page(search, { keyword: 'x' }, { ret_code }), error => error.code === code);
    assert.throws(() => page(basic, { code_list: ['US.AAPL'] }, { ret_code }), error => error.code === code);
    assert.throws(() => page(historical, { symbol: 'US.AAPL', date: '2026-11-30' }, { ret_code }), error => error.code === code);
  }
  assert.throws(() => projectMoomooReferenceDataResponse(search, { keyword: 'x' }, '{'), /INVALID_WIRE/);
  assert.throws(() => page(search, { keyword: 'x' }, { ret_code: '0' }), /INVALID_PAGE/);
});

test('reference-data descriptors expose exact saved-result contracts', () => {
  const searchShape = describeMoomooReferenceData(search);
  assert.deepEqual(searchShape.rows_path, ['items']);
  assert.deepEqual(searchShape.optional, ['stock_id']);
  assert.deepEqual(searchShape.decimal_text, ['stock_id']);
  assert.deepEqual(searchShape.params.page_size.integer, [1, 100]);
  const basicShape = describeMoomooReferenceData(basic);
  assert.deepEqual(basicShape.rows_path, ['basic_list']);
  assert.deepEqual(basicShape.nullable, ['contract_size']);
  assert.deepEqual(basicShape.booleans, ['suspension', 'main_contract']);
  assert.deepEqual(basicShape.params.code_list.string_array, { min: 1, max: 400 });
  const historicalShape = describeMoomooReferenceData(historical);
  assert.deepEqual(historicalShape.fields.symbol, { source: 'input', path: ['symbol'] });
  assert.deepEqual(historicalShape.optional, ['listing_time', 'delisting_flag', 'delisting_time']);
  for (const tool of [search, basic, historical]) {
    const shape = describeMoomooReferenceData(tool);
    shape.fields.code.path.push('caller_mutation');
    assert.deepEqual(describeMoomooReferenceData(tool).fields.code.path, ['code']);
  }
});
