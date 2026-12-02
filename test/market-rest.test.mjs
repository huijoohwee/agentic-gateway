import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMoomooMarketRequest as build, projectMoomooMarketResponse as project, marketRestRoutes, describeMoomooCompany,
  describeMoomooOwnerPlate, describeMoomooResearch, buildMoomooHistoryArguments, describeMoomooHistory } from 'agentic-gateway/connectors/moomoo-market-rest';
import { publicRoutes } from 'agentic-gateway/connectors/moomoo-coverage';
import catalog from 'agentic-gateway/connectors/moomoo-catalog.json' with { type: 'json' };
import { buildMoomooWatchlistRequest as buildWatchlist, projectMoomooWatchlistResponse as readWatchlist,
  watchlistRestRoutes } from 'agentic-gateway/connectors/moomoo-watchlist';
import * as marketFacade from 'agentic-gateway/connectors/moomoo-market-rest';

const quote = 'quote_stock_quote', depth = 'quote_order_book', tape = 'quote_rt_ticker', candles = 'quote_cur_kline';
const symbol = 'HK.00700';
const groups = 'quote_user_security_group', members = 'quote_user_security';
const wire = data => JSON.stringify({ ret_code: 0, data });
const quoteRow = { code: symbol, name: 'Example', data_date: '2026-11-23', data_time: 1795421270000, last_price: '344.00', suspension: false };
const level = { price: '344.1000', volume: '9007199254740993', order_count: 0 };
const book = { exchange: 'SEHK', exchange_data_time_ms: 1795421270000, order_volume_precision: 3,
  bid_flag: 1, ask_flag: 0, bid_list: [level], ask_list: [] };
const tapeRow = { sequence: '7647056964060558023', price: '465.800', volume: '35.75', time: 1780469195226, turnover: '111.000',
  ticker_direction: 'NEUTRAL', period_type: 'AFTER', tick_type: 'AUTO_MATCH', pred_side: 'NO', price_ex: '0.22' };
const candle = { code: symbol, date: 20240229, time_key: 1780243200000, open_price: 12, close_price: 10, low_price: 8,
  high_price: 13, volume: 0, turnover: 0, change_rate: '-1.230' };

test('watchlist selectors use the private read catalog and preserve exact Unicode group identities', () => {
  assert.equal(marketFacade.projectMoomooWatchlistResponse, readWatchlist);
  assert.equal(marketFacade.buildMoomooWatchlistRequest, buildWatchlist);
  assert.equal(marketFacade.watchlistRestRoutes, watchlistRestRoutes);
  for (const [tool, route] of Object.entries(watchlistRestRoutes)) {
    assert.equal(catalog.tools.find(t => t.name === tool).http, route);
    assert.throws(() => build(tool, {}), /UNSUPPORTED/);
  }
  const name = '〇 & = /% #🪴';
  assert.deepEqual(buildWatchlist(groups, {}), { method: 'GET', path: '/api/v1.0/quote/user-security-group?group_type=ALL' });
  const request = buildWatchlist(members, { group_name: name });
  assert.equal(request.method, 'GET');
  const url = new URL(request.path, 'https://example.invalid');
  assert.equal(url.pathname, '/api/v1.0/quote/user-security');
  assert.deepEqual([...url.searchParams], [['group_name', name]]);
  assert.doesNotThrow(() => buildWatchlist(members, { group_name: '🪴'.repeat(100) }));
  for (const value of ['', '🪴'.repeat(101), '\uD800', null, 0])
    assert.throws(() => buildWatchlist(members, { group_name: value }), /INVALID_PARAMETER/);
  assert.throws(() => buildWatchlist(groups, { group_type: null }), /INVALID_PARAMETER/);
  assert.throws(() => buildWatchlist(groups, { group_type: 'custom' }), /INVALID_PARAMETER/);
  assert.throws(() => buildWatchlist(members, { group_name: name, codes: [symbol] }), /INVALID_PARAMETER/);
  assert.throws(() => buildWatchlist('quote_modify_user_security', { group_name: name }), /UNSUPPORTED/);
});

test('watchlist groups preserve user names and refuse a different group type or a partial response', () => {
  const custom = { group_name: ' Local ', group_type: 'CUSTOM' }, system = { group_name: 'All', group_type: 'SYSTEM' };
  const response = wire({ group_list: [system, custom] });
  assert.deepEqual(readWatchlist(groups, {}, response), { rows: [system, custom], requested: { group_type: 'ALL' } });
  assert.deepEqual(readWatchlist(groups, { group_type: 'CUSTOM' }, wire({ group_list: [custom] })).rows, [custom]);
  assert.throws(() => readWatchlist(groups, { group_type: 'CUSTOM' }, response), /GROUP_TYPE_MISMATCH/);
  assert.throws(() => readWatchlist(groups, {}, '{"ret_code":-9}'), /PERMISSION_DENIED/);
  assert.throws(() => readWatchlist(groups, {}, wire({})), /INVALID_PAGE/);
  const page = JSON.stringify({ ret_code: 0, data: { group_list: [] }, pagination: { has_more: true } });
  assert.throws(() => readWatchlist(groups, {}, page), /INCOMPLETE_PAGE/);
});

test('watchlist members retain derivative fields, large security IDs, exact prices and empty groups', () => {
  const input = { group_name: 'Synthetic option group' };
  const item = { code: 'US.TEST260619C12000', name: 'Test', sc_name: '例', tc_name: '例', lot_size: 100,
    stock_type: 'DRVT', stock_child_type: 8002, stock_owner: 'US.TEST', option_type: 'CALL', strike_time: '2026-06-19',
    strike_price: 'priceToken', listing_date: '', stock_id: 'idToken', main_contract: false, last_trade_time: '' };
  const response = wire({ security_list: [item] }).replace('"priceToken"', '12.000000000000000001').replace('"idToken"', '9007199254740993');
  const { rows: [row], requested } = readWatchlist(members, input, response);
  assert.deepEqual(requested, input);
  assert.deepEqual(row, { symbol: item.code, name: item.name, sc_name: item.sc_name, tc_name: item.tc_name, stock_type: 'DRVT',
    stock_owner: 'US.TEST', option_type: 'CALL', lot_size: 100, stock_child_type: 8002, strike_time: '2026-06-19',
    strike_price: '12.000000000000000001', listing_date: null, stock_id: '9007199254740993', main_contract: false, last_trade_time: null });
  assert.deepEqual(readWatchlist(members, input, wire({ security_list: [] })), { rows: [], requested: input });
  assert.throws(() => readWatchlist(members, input, wire({ security_list: [{ code: symbol, name: 'x', stock_id: -1 }] })), /INVALID_PAGE/);
  assert.throws(() => readWatchlist(members, input, wire({ security_list: [{ code: symbol, name: 'x', listing_date: '2025-02-29' }] })), /INVALID_PAGE/);
  assert.throws(() => readWatchlist(members, input, '{"ret_code":-3}'), /INVALID_PARAMETER/);
});

test('company research routes preserve documented query values and enforce source limits', () => {
  const routes = {
    quote_company_executive_background: 'GET /api/v1.0/quote/HK.00700/company/executive-background?leader_name=%E9%A9%AC%E5%8C%96%E8%85%BE',
    quote_company_executives: 'GET /api/v1.0/quote/HK.00700/company/executives',
    quote_company_operational_efficiency: 'GET /api/v1.0/quote/HK.00700/company/operational-efficiency'
  };
  for (const [tool, expected] of Object.entries(routes)) {
    const built = build(tool, tool.endsWith('background') ? { symbol, leader_name: '马化腾' } : { symbol });
    assert.equal(built.method + ' ' + built.path, expected);
    assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
    const shape = describeMoomooCompany(tool);
    assert.equal(shape.route, marketRestRoutes[tool]);
    assert.ok(Object.keys(shape.fields).length > 0);
    shape.text.push('caller_mutation');
    assert.ok(!describeMoomooCompany(tool).text.includes('caller_mutation'));
  }
  assert.deepEqual(describeMoomooCompany('quote_company_operational_efficiency').pagination, ['pagination']);
  assert.equal(describeMoomooCompany('quote_company_operational_efficiency').cursor_limit, 1000);
  assert.throws(() => describeMoomooCompany('quote_company_profile'), /UNSUPPORTED/);
  assert.equal(build('quote_company_operational_efficiency', { symbol, limit: 100, next_key: '1767110400', currency_code: 'CNY', financial_type: 102 }).path,
    '/api/v1.0/quote/HK.00700/company/operational-efficiency?limit=100&next_key=1767110400&currency_code=CNY&financial_type=102');
  for (const [tool, inputs] of [
    ['quote_company_executive_background', { symbol, leader_name: '' }],
    ['quote_company_executive_background', { symbol, leader_name: 'x'.repeat(101) }],
    ['quote_company_executives', { symbol, leader_name: 'x' }],
    ['quote_company_operational_efficiency', { symbol, limit: 0 }],
    ['quote_company_operational_efficiency', { symbol, limit: 101 }],
    ['quote_company_operational_efficiency', { symbol, next_key: 'x'.repeat(1001) }],
    ['quote_company_operational_efficiency', { symbol, currency_code: 'Cny' }],
    ['quote_company_operational_efficiency', { symbol, financial_type: 1 }],
    ['quote_company_executives', { symbol: 'HK../x' }]
  ]) assert.throws(() => build(tool, inputs), /INVALID_PARAMETER/);
});

test('company research projections retain source text, numeric tokens, market dates and pagination', () => {
  const background = project('quote_company_executive_background', { symbol, leader_name: '马化腾' },
    wire({ brief_background: '長文 · source text' }));
  assert.deepEqual(background.rows, [{ symbol, leader_name: '马化腾', brief_background: '長文 · source text' }]);

  const executives = project('quote_company_executives', { symbol },
    '{"ret_code":0,"data":{"executives":[{"leader_name":"马化腾","display_leader_name":"huateng ma","position_name":"Chairman","leader_gender":"male","leader_age":"54","highest_education":"Bachelor","begin_date":945964800000,"begin_date_str":"1999-12-24","issue_date":1779161536000,"issue_date_str":"2026-05-19","shares":9007199254740993,"annual_salary":1234567890.123456789,"annual_salary_currency":"CNY"}]}}');
  assert.deepEqual(executives.rows, [{ symbol, leader_name: '马化腾', display_leader_name: 'huateng ma', position_name: 'Chairman',
    leader_gender: 'male', leader_age: '54', highest_education: 'Bachelor', begin_date: 945964800000,
    begin_date_str: '1999-12-24', issue_date: 1779161536000, issue_date_str: '2026-05-19',
    shares: '9007199254740993', annual_salary: '1234567890.123456789', annual_salary_currency: 'CNY' }]);

  const efficiency = project('quote_company_operational_efficiency', { symbol, limit: 2 },
    '{"ret_code":0,"data":{"currency_code":"CNY","item_list":[{"fiscal_year":2025,"financial_type":7,"period_text":"2025/FY","end_date":1767110400000,"end_date_str":"2025-12-31","employee_num":115849,"employee_num_yoy":4.7857,"income_per_capita":6489188.5126000000001,"income_per_capita_yoy":8.6594,"profit_per_capita":2085145.3184,"profit_per_capita_yoy":10.7787,"net_profit_per_capita":1983625.2362,"net_profit_per_capita_yoy":11.6246}]},"pagination":{"has_more":true,"next_key":"1767110400"}}');
  assert.deepEqual(efficiency.rows[0], { symbol, currency_code: 'CNY', fiscal_year: 2025, financial_type: 7,
    period_text: '2025/FY', end_date: 1767110400000, end_date_str: '2025-12-31', employee_num: 115849,
    employee_num_yoy: '4.7857', income_per_capita: '6489188.5126000000001', income_per_capita_yoy: '8.6594',
    profit_per_capita: '2085145.3184', profit_per_capita_yoy: '10.7787',
    net_profit_per_capita: '1983625.2362', net_profit_per_capita_yoy: '11.6246' });
  assert.deepEqual(efficiency.pagination, { has_more: true, next_page_token: '1767110400' });
  assert.throws(() => project('quote_company_operational_efficiency', { symbol }, '{"ret_code":-10}'), /NO_DATA/);
  assert.throws(() => project('quote_company_operational_efficiency', { symbol }, '{"ret_code":-8}'), /UNSUPPORTED/);
  assert.throws(() => project('quote_company_operational_efficiency', { symbol }, wire({ currency_code: 'CNY', item_list: [], pagination: { has_more: true } })), /INVALID_PAGE/);
});

test('owner plate binds one symbol, preserves sector fields and accepts the documented minimal example', () => {
  const tool = 'quote_owner_plate';
  assert.equal(marketRestRoutes[tool], 'GET /api/v1.0/quote/{symbol}/owner-plate');
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  assert.deepEqual(build(tool, { symbol }), { method: 'GET', path: '/api/v1.0/quote/HK.00700/owner-plate' });
  for (const inputs of [{}, { symbol: 'hk.00700' }, { symbol: '../HK.00700' }, { symbol, limit: 1 }])
    assert.throws(() => build(tool, inputs), /INVALID_PARAMETER/);
  const descriptor = describeMoomooOwnerPlate();
  assert.equal(descriptor.route, marketRestRoutes[tool]);
  assert.deepEqual(descriptor.rows_path, ['sectors']);
  assert.equal(descriptor.series_limit, 600);
  assert.deepEqual(descriptor.optional, ['sc_name', 'tc_name', 'plate_sc_name', 'plate_tc_name']);
  assert.deepEqual(Object.keys(descriptor.fields), ['symbol', 'name', 'sc_name', 'tc_name', 'plate_code', 'plate_name',
    'plate_sc_name', 'plate_tc_name', 'plate_type']);
  assert.deepEqual(descriptor.fields.symbol, { source: 'input', path: ['symbol'] });
  assert.deepEqual(descriptor.params, {});
  descriptor.fields.symbol.path.push('caller_mutation');
  assert.deepEqual(describeMoomooOwnerPlate().fields.symbol.path, ['symbol']);
  const mcpArgs = marketFacade.buildMoomooOwnerPlateArguments;
  assert.deepEqual(mcpArgs(tool, { symbol }), { symbol });
  assert.equal(build(tool, mcpArgs(tool, { symbol })).path, build(tool, { symbol }).path);
  for (const inputs of [{}, { symbol: 'hk.00700' }, { symbol: '../HK.00700' }, { symbol, limit: 1 }, { symbol: 'A'.repeat(33) + '.X' }])
    assert.throws(() => mcpArgs(tool, inputs), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs('quote_plate_stock', { symbol }), /UNSUPPORTED/);

  const sector = { name: '富途控股', sc_name: '富途控股', tc_name: '富途控股', plate_code: 'US.LIST2517',
    plate_name: 'Popular Chinese Concept Stocks', plate_sc_name: '热门中概股', plate_tc_name: '熱門中概股', plate_type: 'CONCEPT' };
  assert.deepEqual(project(tool, { symbol }, wire({ sectors: [sector] })), { rows: [{ symbol, ...sector }] });
  const minimal = { name: '富途控股', plate_code: 'US.LIST2260', plate_name: '资本市场', plate_type: 'INDUSTRY' };
  assert.deepEqual(project(tool, { symbol }, wire({ sectors: [minimal] })).rows, [{ symbol, ...minimal }]);
  assert.deepEqual(project(tool, { symbol }, wire({ sectors: [] })), { rows: [] });
  assert.deepEqual(project(tool, { symbol }, wire({ sectors: [sector] })).rows[0].plate_type, 'CONCEPT');
  for (const data of [[], {}, { sectors: null }, { sectors: {} }, { sectors: [null] }, { sectors: [[]] },
    { sectors: [{ ...minimal, plate_type: 'INDUSTRY ' }] }, { sectors: [{ ...minimal, name: 1 }] },
    { sectors: [{ ...minimal, sc_name: null }] }, { sectors: Array(601).fill(minimal) }])
    assert.throws(() => project(tool, { symbol }, wire(data)), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data: { sectors: [sector] },
    pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-4, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('valuation plate stocks bind the plate, preserve exact values and enforce cursor pagination', () => {
  const tool = 'quote_valuation_plate_stock_list';
  const args = { symbol: 'HK.LIST1003', valuation_type: 2, next_key: '-2', limit: 2, sort_type: 'desc', sort_id: 'valuation' };
  assert.equal(marketRestRoutes[tool], 'GET /api/v1.0/quote/valuation/plate-stocks');
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  assert.equal(build(tool, args).path,
    '/api/v1.0/quote/valuation/plate-stocks?symbol=HK.LIST1003&valuation_type=2&next_key=-2&limit=2&sort_type=desc&sort_id=valuation');
  assert.equal(build(tool, { symbol: args.symbol, next_key: '' }).path,
    '/api/v1.0/quote/valuation/plate-stocks?symbol=HK.LIST1003');
  const item = { symbol: 'HK.02318', name: 'Ping An', sc_name: '中国平安', tc_name: '中國平安',
    valuation_val: 6.691, forward_value: 5.792, valuation_percentile: 18.8452285, market_cap: 1006241665662.15 };
  const response = JSON.stringify({ ret_code: 0, data: { stock_list: [item] },
    pagination: { has_more: true, next_key: '2', total: 19 } })
    .replace('"valuation_val":6.691', '"valuation_val":9007199254740993.1000')
    .replace('"market_cap":1006241665662.15', '"market_cap":9007199254740993.1000');
  const parsed = project(tool, args, response);
  assert.deepEqual(parsed.rows, [{ ...item, valuation_val: '9007199254740993.1000', forward_value: '5.792',
    valuation_percentile: '18.8452285', market_cap: '9007199254740993.1000' }]);
  assert.deepEqual(parsed.pagination, { has_more: true, next_page_token: '2', total: 19 });
  const minimal = { symbol: 'HK.02628', name: 'China Life', valuation_val: 4.83, valuation_percentile: 23.5765838, market_cap: 791977034100 };
  assert.deepEqual(project(tool, { symbol: args.symbol }, JSON.stringify({ ret_code: 0, data: { stock_list: [minimal] },
    pagination: { has_more: false, next_key: '' } })).rows,
    [{ ...minimal, valuation_val: '4.83', valuation_percentile: '23.5765838', market_cap: '791977034100' }]);
  assert.deepEqual(project(tool, { symbol: args.symbol }, JSON.stringify({ ret_code: 0, data: { stock_list: [] },
    pagination: { has_more: false, next_key: '' } })), { rows: [], pagination: { has_more: false, next_page_token: null } });

  const describe = marketFacade.describeMoomooValuation, mcpArgs = marketFacade.buildMoomooValuationArguments;
  const shape = describe(tool);
  assert.equal(shape.route, marketRestRoutes[tool]);
  assert.deepEqual(shape.rows_path, ['stock_list']);
  assert.deepEqual(shape.optional, ['sc_name', 'tc_name', 'forward_value']);
  assert.deepEqual(shape.decimal_text, ['valuation_val', 'forward_value', 'valuation_percentile', 'market_cap']);
  assert.deepEqual(shape.row_limit, { input: 'limit', fallback: 10 });
  assert.deepEqual(shape.params.next_key.length, [0, 1000]);
  shape.fields.symbol.path.push('caller_mutation');
  assert.deepEqual(describe(tool).fields.symbol.path, ['symbol']);
  assert.deepEqual(mcpArgs(tool, args), args);
  assert.equal(build(tool, mcpArgs(tool, args)).path, build(tool, args).path);
  assert.throws(() => describe('quote_plate_stock'), /UNSUPPORTED/);
  assert.throws(() => mcpArgs('quote_plate_stock', args), /UNSUPPORTED/);

  for (const bad of [{ symbol: 'hk.list1003' }, { symbol: args.symbol, valuation_type: 0 }, { symbol: args.symbol, limit: 51 },
    { symbol: args.symbol, next_key: 'x' }, { symbol: args.symbol, next_key: '1'.repeat(1001) },
    { symbol: args.symbol, sort_type: 'ASC' }, { symbol: args.symbol, sort_id: 'name' }, { symbol: args.symbol, account: 'private' }])
    assert.throws(() => build(tool, bad), /INVALID_PARAMETER/);
  for (const data of [{}, { stock_list: null }, { stock_list: [null] }, { stock_list: [{ ...minimal, symbol: 'HK.00700/../x' }] },
    { stock_list: [{ ...minimal, valuation_percentile: 100.1 }] }, { stock_list: [{ ...minimal, market_cap: null }] },
    { stock_list: [{ ...minimal, forward_value: null }] }])
    assert.throws(() => project(tool, { symbol: args.symbol }, wire(data)), /INVALID_PAGE|PRECISION_UNKNOWN/);
  assert.throws(() => project(tool, { symbol: args.symbol, limit: 1 }, wire({ stock_list: [minimal, minimal] })), /INVALID_PAGE/);
  for (const pagination of [undefined, {}, { has_more: 'true', next_key: '2' }, { has_more: true, next_key: '' },
    { has_more: true, next_key: 'x' }, { has_more: false, next_key: '2' }, { has_more: false, next_key: '', total: null }])
    assert.throws(() => project(tool, { symbol: args.symbol }, JSON.stringify({ ret_code: 0, data: { stock_list: [minimal] }, pagination })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol: args.symbol, next_key: '2' }, JSON.stringify({ ret_code: 0, data: { stock_list: [minimal] },
    pagination: { has_more: true, next_key: '2' } })), /INVALID_PAGE/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-10, 'NO_DATA'], [-2, 'PROVIDER_ERROR'], [-5, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, { symbol: args.symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('economic calendar hot and search preserve source event fields and paginate with bounded cursors', () => {
  const hot = 'quote_economic_calendar_hot', search = 'quote_economic_calendar_search';
  const hotArgs = { limit: 2, next_key: 'a/b', date: '20260618', timezone: 'America/New_York' };
  const searchArgs = { keyword: 'CPI & Fed', search_type: 3, limit: 2, next_key: '5', time_order_type: 1 };
  assert.equal(marketRestRoutes[hot], 'GET /api/v1.0/quote/economic-calendar/hot');
  assert.equal(marketRestRoutes[search], 'GET /api/v1.0/quote/economic-calendar/search');
  assert.equal(catalog.tools.find(row => row.name === hot).http, marketRestRoutes[hot]);
  assert.equal(catalog.tools.find(row => row.name === search).http, marketRestRoutes[search]);
  assert.equal(build(hot, hotArgs).path,
    '/api/v1.0/quote/economic-calendar/hot?limit=2&next_key=a%2Fb&date=20260618&timezone=America%2FNew_York');
  assert.equal(build(search, searchArgs).path,
    '/api/v1.0/quote/economic-calendar/search?keyword=CPI+%26+Fed&search_type=3&limit=2&next_key=5&time_order_type=1');
  const item = { event_text: 'US CPI', previous: '0.1000%', predictive: '0.2000%', announce: '0.3000%', star: 5,
    event_time: 1781784000, country: 1, currency: 'USD', unit: '%', unique_id: 9007199254740991, detail_url: '' };
  const page = (has_more, next_key, rows = [item]) => JSON.stringify({ ret_code: 0, data: rows, pagination: { has_more, next_key } });
  for (const [tool, args] of [[hot, hotArgs], [search, searchArgs]]) {
    const parsed = project(tool, args, page(true, 'next/+='));
    assert.deepEqual(parsed.rows, [item]);
    assert.deepEqual(parsed.pagination, { has_more: true, next_page_token: 'next/+=' });
    assert.deepEqual(project(tool, args, page(false, '-1', [])), { rows: [], pagination: { has_more: false, next_page_token: null } });
    assert.deepEqual(project(tool, args, page(false, '', [])), { rows: [], pagination: { has_more: false, next_page_token: null } });
    const describe = marketFacade.describeMoomooCalendar, mcpArgs = marketFacade.buildMoomooCalendarArguments;
    const shape = describe(tool);
    assert.equal(shape.route, marketRestRoutes[tool]);
    assert.deepEqual(shape.rows_path, []);
    assert.deepEqual(shape.integers, ['star', 'event_time', 'country', 'unique_id']);
    assert.deepEqual(shape.params.next_key.length, [0, 20]);
    assert.deepEqual(shape.pagination, ['pagination']);
    assert.equal(shape.pagination_mode, 'next_key');
    shape.text.push('caller_mutation');
    assert.ok(!describe(tool).text.includes('caller_mutation'));
    assert.deepEqual(mcpArgs(tool, args), args);
    assert.equal(build(tool, mcpArgs(tool, args)).path, build(tool, args).path);
  }
  assert.deepEqual(marketFacade.describeMoomooCalendar(hot).params.date.length, [8, 8]);
  assert.deepEqual(marketFacade.describeMoomooCalendar(search).params.keyword.length, [1, 200]);
  assert.throws(() => marketFacade.describeMoomooCalendar('rest_economic_calendar_list'), /UNSUPPORTED/);
  assert.throws(() => marketFacade.buildMoomooCalendarArguments('rest_economic_calendar_list', {}), /UNSUPPORTED/);

  for (const bad of [{ date: '20260230' }, { date: '2026-06-18' }, { limit: 21 }, { next_key: 'x\n' },
    { next_key: 'x'.repeat(21) }, { timezone: '' }, { account: 'private' }])
    assert.throws(() => build(hot, { ...hotArgs, ...bad }), /INVALID_PARAMETER/);
  for (const bad of [{ keyword: '' }, { keyword: 'x'.repeat(201) }, { search_type: 0 }, { search_type: 5 },
    { limit: 31 }, { time_order_type: 2 }, { next_key: null }, { date: '20260618' }])
    assert.throws(() => build(search, { ...searchArgs, ...bad }), /INVALID_PARAMETER/);
  for (const data of [{}, null, [null], [{ ...item, star: 6 }], [{ ...item, event_time: -1 }],
    [{ ...item, country: 1.5 }], [{ ...item, unique_id: null }], [{ ...item, previous: 0.1 }]])
    assert.throws(() => project(hot, hotArgs, wire(data)), /INVALID_PAGE/);
  assert.throws(() => project(hot, { limit: 1 }, page(false, '', [item, item])), /INVALID_PAGE/);
  for (const pagination of [undefined, {}, { has_more: 'false', next_key: '' }, { has_more: true, next_key: '' },
    { has_more: true, next_key: '-1' }, { has_more: true, next_key: 'x\n' }, { has_more: false, next_key: 'leftover' }])
    assert.throws(() => project(hot, hotArgs, JSON.stringify({ ret_code: 0, data: [item], pagination })), /INVALID_PAGE/);
  assert.throws(() => project(hot, { next_key: 'same' }, page(true, 'same')), /INVALID_PAGE/);
  assert.throws(() => project(hot, hotArgs, page(true, 'next', [])), /INVALID_PAGE/);
  for (const tool of [hot, search]) for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-4, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, tool === hot ? hotArgs : searchArgs, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('documented market research readers share the market REST facade and preserve exact response values', () => {
  const cases = [
    ['rest_research_analyst_stock_ratings', { symbol: 'US.AAPL', analyst_uid: 'analyst / 1', count: 20 },
      '/api/v1.0/quote/US.AAPL/research/analyst-ratings?analyst_uid=analyst+%2F+1&count=20'],
    ['rest_research_analyst_info', { uids: 'a1,a2' },
      '/api/v1.0/quote/research/analyst-info?uids=a1%2Ca2'],
    ['rest_research_institution_info', { uids: 'i1,i2' },
      '/api/v1.0/quote/research/institution-info?uids=i1%2Ci2'],
    ['rest_research_rating_change', { market: 'CA', change_type: 'DOWNGRADE', page_flag: 'cursor/2', page_size: 20 },
      '/api/v1.0/quote/research/rating-change?market=CA&change_type=DOWNGRADE&page_flag=cursor%2F2&page_size=20'],
    ['rest_research_institution_rating_summary', { symbol: 'US.AAPL', institution_uid: 'inst-1' },
      '/api/v1.0/quote/US.AAPL/research/institution-rating-summary?institution_uid=inst-1'],
    ['rest_research_institution_ratings', { institution_uid: 'inst-1', market: 'HK', count: 10 },
      '/api/v1.0/quote/research/institution-ratings?institution_uid=inst-1&market=HK&count=10'],
    ['rest_research_institution_stock_ratings', { symbol: 'US.AAPL', institution_uid: 'inst-1' },
      '/api/v1.0/quote/US.AAPL/research/institution-ratings?institution_uid=inst-1'],
    ['rest_research_latest_ratings', { market: 'CA', page_flag: 'cursor/1', page_size: 20 },
      '/api/v1.0/quote/research/latest-ratings?market=CA&page_flag=cursor%2F1&page_size=20'],
    ['rest_research_rating_plot', { symbol: 'US.AAPL', uid: 'inst-1', count: 50 },
      '/api/v1.0/quote/US.AAPL/research/rating-plot?uid=inst-1&count=50'],
    ['rest_research_stock_ratings', { symbol: 'US.AAPL', page_size: 20 },
      '/api/v1.0/quote/US.AAPL/research/stock-ratings?page_size=20'],
    ['rest_research_target_plot', { symbol: 'US.AAPL', months: 12 },
      '/api/v1.0/quote/US.AAPL/research/target-plot?months=12'],
    ['rest_research_target_price', { symbol: 'US.AAPL', need_plot: true },
      '/api/v1.0/quote/US.AAPL/research/target-price?need_plot=true'],
    ['rest_research_top_analysts', { market: 'US' }, '/api/v1.0/quote/research/top-analysts?market=US']
  ];
  for (const [tool, inputs, expected] of cases) {
    assert.deepEqual(build(tool, inputs), { method: 'GET', path: expected });
    assert.equal(marketRestRoutes[tool].startsWith('GET '), true);
    assert.equal(publicRoutes(catalog).some(row => row.sources.some(source => source.http === marketRestRoutes[tool])), true);
    const descriptor = describeMoomooResearch(tool);
    assert.equal(descriptor.route, marketRestRoutes[tool]);
    assert.ok(Object.keys(descriptor.fields).length > 0);
    descriptor.text.push('caller_mutation');
    assert.ok(!describeMoomooResearch(tool).text.includes('caller_mutation'));
  }
  assert.deepEqual(describeMoomooResearch('rest_research_stock_ratings').pagination, ['pagination']);
  assert.equal(describeMoomooResearch('rest_research_stock_ratings').row_limit.input, 'page_size');
  assert.equal(describeMoomooResearch('rest_research_top_analysts').optional_total, false);
  assert.equal(describeMoomooResearch('rest_research_analyst_info').series_limit, 600);
  assert.equal(describeMoomooResearch('rest_research_institution_info').series_limit, 600);
  assert.equal(describeMoomooResearch('rest_research_rating_change').optional_total, false);
  assert.throws(() => build('rest_research_target_price', { symbol: 'US.AAPL', need_plot: 'true' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_latest_ratings', { market: 'SG' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_analyst_info', { uids: 'a1,,a2' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_institution_info', { uids: 'i1, ' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_rating_change', { market: 'HK' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_rating_change', { change_type: 'upgrade' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_institution_ratings', { institution_uid: 'i', extra: 1 }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_rating_plot', { symbol: 'US.AAPL', uid: 'i', count: 501 }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_research_stock_ratings', { symbol: 'US.AAPL', page_flag: 'x'.repeat(65) }), /INVALID_PARAMETER/);

  const precise = project('rest_research_target_price', { symbol: 'US.AAPL' },
    '{"ret_code":0,"data":{"highest":123.450000000000001,"average":100.250,"lowest":80.0001,"analyst_count":42,"update_time":1710000000000000}}');
  assert.deepEqual(precise.rows, [{ symbol: 'US.AAPL', highest: '123.450000000000001', average: '100.250',
    lowest: '80.0001', analyst_count: 42, update_time: 1710000000000000 }]);
  const page = project('rest_research_top_analysts', { market: 'US', page_flag: 'cursor-1', page_size: 10 },
    '{"ret_code":0,"data":{"items":[{"analyst_uid":"a1","analyst_name":"Analyst","stars":4.25,"success_rate":61.125,"excess_return":9.5}]},"pagination":{"total":1,"completed":false,"page_flag":"cursor-2"}}');
  assert.deepEqual(page.rows, [{ analyst_uid: 'a1', analyst_name: 'Analyst', stars: '4.25', success_rate: '61.125', excess_return: '9.5' }]);
  assert.deepEqual(page.pagination, { completed: false, next_page_token: 'cursor-2', total: 1 });
  const stock = project('rest_research_analyst_stock_ratings', { symbol: 'US.AAPL', analyst_uid: 'a1' },
    wire({ items: [{ rating: 4, target_price: '200.00', recommendation_date: '2026-11-20' }] }));
  assert.deepEqual(stock.rows, [{ symbol: 'US.AAPL', rating: 4, target_price: '200.00', recommendation_date: '2026-11-20' }]);
  assert.deepEqual(project('rest_research_institution_rating_summary', { symbol: 'US.AAPL', institution_uid: 'i1' },
    wire({ institution_name: 'Example Research', institution_uid: 'i1' })).rows,
  [{ symbol: 'US.AAPL', institution_name: 'Example Research', institution_uid: 'i1' }]);
  assert.deepEqual(project('rest_research_institution_ratings', { institution_uid: 'i1', market: 'US' },
    wire({ items: [{ code: 'US.AAPL', rating: 3, target_price: '180.00', recommendation_date: '2026-11-20' }] })).rows,
  [{ code: 'US.AAPL', rating: 3, target_price: '180.00', recommendation_date: '2026-11-20' }]);
  assert.deepEqual(project('rest_research_institution_stock_ratings', { symbol: 'US.AAPL', institution_uid: 'i1' },
    wire({ items: [{ rating: 3, target_price: '180.00', recommendation_date: '2026-11-20' }] })).rows,
  [{ symbol: 'US.AAPL', rating: 3, target_price: '180.00', recommendation_date: '2026-11-20' }]);
  const analysts = project('rest_research_analyst_info', { uids: 'a1,a2' },
    '{"ret_code":0,"data":{"items":[{"analyst_uid":"a1","analyst_name":"Example Analyst","stars":4.2500,"success_rate":61.1250,"excess_return":9.500}]}}');
  assert.deepEqual(analysts.rows, [{ analyst_uid: 'a1', analyst_name: 'Example Analyst', stars: '4.2500', success_rate: '61.1250', excess_return: '9.500' }]);
  const institutions = project('rest_research_institution_info', { uids: 'i1' },
    wire({ items: [{ institution_uid: 'i1', institution_name: 'Example Research', picture_url: 'https://example.invalid/logo.png' }] }));
  assert.deepEqual(institutions.rows, [{ institution_uid: 'i1', institution_name: 'Example Research', picture_url: 'https://example.invalid/logo.png' }]);
  const changes = project('rest_research_rating_change', { market: 'US', change_type: 'UPGRADE', page_flag: 'cursor-1' },
    '{"ret_code":0,"data":{"items":[{"code":"US.AAPL","name":"Example","rating":3,"last_rating":2,"target_price":234.5000,"last_target_price":200.00,"change_type":"UPGRADE","institution_name":"Example Research","institution_uid":"i1","recommendation_date":"2026-11-20","last_recommendation_date":"2026-10-20"}]},"pagination":{"total":1,"completed":false,"page_flag":"cursor-2"}}');
  assert.deepEqual(changes.rows, [{ code: 'US.AAPL', name: 'Example', rating: 3, last_rating: 2,
    target_price: '234.5000', last_target_price: '200.00', change_type: 'UPGRADE', institution_name: 'Example Research',
    institution_uid: 'i1', recommendation_date: '2026-11-20', last_recommendation_date: '2026-10-20' }]);
  assert.deepEqual(changes.pagination, { completed: false, next_page_token: 'cursor-2', total: 1 });
  assert.throws(() => project('rest_research_rating_change', { market: 'US' },
    wire({ items: [], pagination: { completed: true, page_flag: '' } })), /INVALID_PAGE/);
  assert.throws(() => project('rest_research_rating_change', { market: 'US', page_flag: 'cursor-1' },
    wire({ items: [], pagination: { total: 0, completed: false, page_flag: 'cursor-1' } })), /INVALID_PAGE/);
  assert.throws(() => project('rest_research_analyst_info', { uids: 'a1' },
    wire({ items: [{ analyst_uid: 'a1', analyst_name: 'Analyst', stars: 'not a number', success_rate: 1, excess_return: 2 }] })), /PRECISION_UNKNOWN/);
  const latest = project('rest_research_latest_ratings', { market: 'US' },
    JSON.stringify({ ret_code: 0, data: { items: [{ code: 'US.AAPL', rating: 4, target_price: '210.25', institution_uid: 'i1',
      institution_name: 'Example Research', recommendation_date: '2026-11-20' }] }, pagination: { completed: true, page_flag: '' } }));
  assert.deepEqual(latest.pagination, { completed: true, next_page_token: null });
  assert.equal(latest.rows[0].code, 'US.AAPL');
  assert.deepEqual(project('rest_research_rating_plot', { symbol: 'US.AAPL', uid: 'i1' },
    wire({ items: [{ timestamp: 1710000000000000, close_price: '199.125' }] })).rows,
  [{ symbol: 'US.AAPL', timestamp: 1710000000000000, close_price: '199.125' }]);
  assert.deepEqual(project('rest_research_target_plot', { symbol: 'US.AAPL' },
    '{"ret_code":0,"data":{"items":[{"timestamp":1710000000000000,"close_price":199.125,"target_price":0}]}}').rows,
  [{ symbol: 'US.AAPL', timestamp: 1710000000000000, close_price: '199.125', target_price: '0' }]);
  assert.throws(() => project('rest_research_stock_ratings', { symbol: 'US.AAPL' },
    wire({ items: [], pagination: { completed: false, page_flag: '' } })), /INVALID_PAGE/);
  assert.throws(() => project('rest_research_top_analysts', { market: 'US' },
    wire({ items: [], pagination: { completed: true, page_flag: '' } })), /INVALID_PAGE/);
});

test('the native routes agree with Gateway’s pinned catalog and produce only their documented requests', () => {
  const documented = new Set(publicRoutes(catalog).filter(row => row.transport === 'REST').flatMap(row => row.sources.map(source => source.http)));
  for (const [name, route] of Object.entries(marketRestRoutes)) {
    if (name.startsWith('rest_')) assert.ok(documented.has(route), route);
    else if (name === 'quote_corporate_actions_dividend_statistics') {
      assert.equal(catalog.tools.some(tool => tool.name === name), false);
      assert.equal(route, 'GET /api/v1.0/quote/{symbol}/corporate-actions/dividend-statistics');
    } else if (name === 'quote_financials_estimate') {
      assert.equal(catalog.tools.some(tool => tool.name === name), false);
      assert.equal(route, 'GET /api/v1.0/quote/{symbol}/financials/estimate');
    } else if (['quote_financials_earnings_card', 'quote_financials_jp_performance_progress',
      'quote_financials_jp_performance_revised'].includes(name)) {
      assert.equal(catalog.tools.some(tool => tool.name === name), false);
      assert.equal(route, 'GET /api/v1.0/quote/{symbol}/financials/' + ({
        quote_financials_earnings_card: 'earnings-card',
        quote_financials_jp_performance_progress: 'jp-performance-progress',
        quote_financials_jp_performance_revised: 'jp-performance-revised',
      })[name]);
    } else assert.equal(catalog.tools.find(t => t.name === name).http, route);
  }
  assert.deepEqual(build(quote, { symbols: [symbol, 'US.AAPL'] }), { method: 'POST', path: '/api/v1.0/quote/stock-quote', body: { code_list: [symbol, 'US.AAPL'] } });
  assert.deepEqual(build(depth, { symbol, count: 60 }), { method: 'POST', path: '/api/v1.0/quote/order-book', body: { code: symbol, num: 60 } });
  assert.deepEqual(build(tape, { symbol, count: 750, period: ['BEFORE', 'AFTER'] }), { method: 'GET', path: '/api/v1.0/quote/HK.00700/rt-ticker?num=750&period=BEFORE&period=AFTER' });
  assert.equal(build(candles, { symbol: 'US.AAPL', count: 370, ktype: 1, autype: 4, extended_time: 2, pred_side: 1 }).path,
    '/api/v1.0/quote/US.AAPL/cur-kline?num=370&ktype=1&autype=4&extended_time=2&pred_side=1');
  for (const [tool, inputs] of [[quote, { symbol, symbols: [symbol] }], [quote, { symbols: Array(401).fill(symbol) }],
    [quote, { symbols: [symbol, symbol] }], [depth, { symbol, count: 61 }], [tape, { symbol, count: 751 }],
    [tape, { symbol, period: ['NORMAL', 'NORMAL'] }], [tape, { symbol, period: ['CLOSED'] }], [candles, { symbol }],
    [candles, { symbol, count: 1, ktype: 12 }], [candles, { symbol, count: 1, extended_time: 2 }],
    [candles, { symbol, count: 1, path: '/unknown' }], [depth, { symbol: '../HK.00700' }]]) {
    assert.throws(() => build(tool, inputs), /INVALID_PARAMETER/);
  }
  assert.throws(() => build('trading_order_place', { symbol }), /UNSUPPORTED/);
});

test('stock quotes bind every returned symbol and distinguish JSON number tokens from quoted decimal prices', () => {
  const json = wire({ quote_list: [quoteRow] });
  assert.equal(project(quote, { symbol }, json).rows[0].price_source, 'decimal-string');
  const number = project(quote, { symbol }, json.replace('"344.00"', '3.4400e2')).rows[0];
  assert.equal(number.last, '3.4400e2'); assert.equal(number.price_source, 'json-number');
  assert.equal(number.open, null); assert.equal(number.suspended, false);
  assert.deepEqual(project(quote, { symbol }, wire({ quote_list: [] })).rows, []);
  assert.throws(() => project(quote, { symbol }, wire({ quote_list: [{ ...quoteRow, code: 'US.AAPL' }] })), /SECURITY_MISMATCH/);
  assert.throws(() => project(quote, { symbols: [symbol, 'US.AAPL'] }, wire({ quote_list: [quoteRow, quoteRow] })), /INVALID_PAGE/);
});

test('book levels retain each exchange, precision and side availability', () => {
  const inputs = { symbol, count: 1 };
  const page = books => wire([{ code: symbol, name: 'Example', books }]);
  const { rows } = project(depth, inputs, page([book, { ...book, exchange: '', order_volume_precision: null }]));
  assert.equal(rows[0].bids[0].volume, '9007199254740.993'); assert.equal(rows[0].bids[0].order_count, 0);
  assert.equal(rows[0].bids[0].price, '344.1000'); assert.deepEqual(rows[0].asks, []);
  assert.equal(rows[1].bids[0].raw_volume, '9007199254740993'); assert.equal(rows[1].bids[0].volume, null);
  assert.throws(() => project(depth, inputs, page([book, book])), /INVALID_PAGE/);
  assert.throws(() => project(depth, inputs, page([{ ...book, bid_list: [level, level] }])), /INVALID_PAGE/);
  assert.throws(() => project(depth, inputs, page([{ ...book, bid_flag: 0 }])), /INVALID_PAGE/);
});

test('tape preserves adjacent wire int64 IDs, session, outcome side and exact scaled quantities', () => {
  const inputs = { symbol, count: 2, period: ['AFTER'] };
  const page = rows => wire({ code: symbol, volume_precision: 3, ticker_list: rows });
  const result = project(tape, inputs, page([tapeRow, { ...tapeRow, sequence: '7647056964060558022', volume: '1.2E4' }])
    .replace(/"(764705696406055802[23])"/g, '$1')).rows;
  assert.deepEqual(result.map(x => x.sequence), ['7647056964060558023', '7647056964060558022']);
  assert.deepEqual(result.map(x => x.volume), ['0.03575', '12']);
  assert.equal(result[0].pred_side, 'NO'); assert.equal(result[0].direction, 'NEUTRAL'); assert.equal(result[0].price_ex, '0.22');
  assert.throws(() => project(tape, inputs, page([{ ...tapeRow, period_type: 'BEFORE' }])), /SESSION_MISMATCH/);
  assert.throws(() => project(tape, inputs, page([tapeRow, tapeRow])), /INVALID_PAGE/);
  assert.throws(() => project(tape, inputs, page([{ ...tapeRow, sequence: '9223372036854775808' }])), /PRECISION_UNKNOWN/);
});

test('candles retain local dates, original OHLC and requested adjustment and interval', () => {
  const inputs = { symbol, count: 1 }, page = row => wire({ kline_list: [row] });
  const result = project(candles, inputs, page(candle));
  assert.deepEqual(result.requested, { ktype: 2, autype: 1, extended_time: 0, pred_side: 0 });
  assert.equal(result.rows[0].market_date, '2024-02-29'); assert.equal(result.rows[0].volume, '0');
  assert.equal(result.rows[0].turnover_rate_pct, null); assert.equal(result.rows[0].change_pct, '-1.230');
  assert.throws(() => project(candles, inputs, page({ ...candle, date: 20260229 })), /INVALID_PAGE/);
  assert.throws(() => project(candles, inputs, page({ ...candle, code: 'US.AAPL' })), /SECURITY_MISMATCH/);
  assert.throws(() => project(candles, inputs, wire({ kline_list: [candle, candle] })), /INVALID_PAGE/);
});

test('malformed, oversize and refused wire results fail before returning rows', () => {
  for (const [input, code] of [['{}', 'INVALID_PAGE'], ['{', 'INVALID_WIRE'], [' '.repeat(480001), 'INVALID_WIRE'],
    ['{"ret_code":-3}', 'INVALID_PARAMETER'], ['{"ret_code":-7}', 'INVALID_SYMBOL'], ['{"ret_code":200}', 'PROVIDER_ERROR']]) {
    assert.throws(() => project(tape, { symbol }, input), new RegExp(code));
  }
});

const history = 'quote_history_kline';
const historical = { symbol: 'US.QQQ', start: '2026-11-09', end: '2026-11-10', ktype: 1 };
const instant = Date.parse('2026-11-09T15:30:00Z');
const historyBar = { time_key: instant, date: 20261109, time_zone: -300, open: '20.00', high: '25.50',
  low: '18.25', close: '24.50', last_close: '19.0', volume: '9007199254740993', turnover: 20, settle_price: '24.50' };
const pageToken = '12345678'.repeat(6);
function historyWire(bars, pagination = { has_more: false }, metadata = {}) {
  return JSON.stringify({ ret_code: 0, data: { kline_list: bars, ...metadata }, pagination });
}

test('historical requests preserve market-local bounds and both documented continuation modes', () => {
  const path = '/api/v1.0/quote/US.QQQ/history-kline?';
  assert.equal(build(history, historical).path, path + 'start=2026-11-09&end=2026-11-10&ktype=1');
  assert.equal(build(history, { symbol: 'US.QQQ', page_token: pageToken, ktype: 115, count: 1 }).path,
    path + 'page_token=' + pageToken + '&ktype=115&num=1');
  assert.equal(build(history, { symbol: 'US.QQQ', next_time: instant }).path, path + 'next_time=' + instant);
  for (const patch of [{ start: '2026-02-29' }, { end: '' }, { extended_time: 1, symbol: 'HK.00700' },
    { autype: 4 }, { ktype: 100 }, { count: 371 }, { next_time: 2.5 }, { page_token: 'short' }])
    assert.throws(() => build(history, { ...historical, ...patch }), /INVALID_PARAMETER/);
});

test('historical bars retain wire precision, optional metadata and independently bounded backward pages', () => {
  const metadata = { volume_precision: 3, next_time: instant };
  const more = { has_more: true, next_page_token: pageToken };
  const wire = historyWire([historyBar], more, metadata).replace('"24.50"', '24.500000000000000001');
  const result = project(history, historical, wire);
  assert.equal(result.rows[0].close, '24.500000000000000001');
  assert.equal(result.rows[0].volume, '9007199254740.993');
  assert.equal(result.rows[0].market_date, '2026-11-09');
  assert.equal(result.rows[0].utc_offset_minutes, -300);
  assert.deepEqual(result.pagination, { has_more: true, next_page_token: pageToken, next_time: instant });
  const missing = project(history, historical, historyWire([{ ...historyBar, date: null, time_zone: null }])).rows[0];
  assert.deepEqual([missing.market_date, missing.utc_offset_minutes, missing.volume], [null, null, null]);
  assert.equal(missing.raw_volume, '9007199254740993');
  assert.equal(project(history, historical, historyWire([historyBar], { has_more: true }, metadata)).pagination.next_time, instant);
  assert.deepEqual(project(history, historical, historyWire([])).rows, []);
  for (const [params, response, reason] of [
    [historical, historyWire([historyBar, historyBar]), /INVALID_PAGE/],
    [historical, historyWire([], more), /INVALID_PAGE/],
    [historical, historyWire([historyBar], { has_more: true }), /INVALID_PAGE/],
    [historical, historyWire([historyBar], { has_more: false }, metadata), /INVALID_PAGE/],
    [historical, historyWire([historyBar], more, { next_time: instant + 1 }), /CURSOR_MISMATCH/],
    [{ ...historical, next_time: instant }, wire, /CURSOR_MISMATCH/],
    [{ ...historical, page_token: pageToken }, wire, /CURSOR_MISMATCH/],
    [{ ...historical, end: '2026-11-09' }, wire, /DATE_RANGE_MISMATCH/],
    [historical, historyWire([{ ...historyBar, code: 'US.OTHER' }]), /SECURITY_MISMATCH/],
  ]) assert.throws(() => project(history, params, response), reason);
  assert.equal(project(history, { ...historical, end: '2026-11-09', ktype: 2 }, wire).rows.length, 1);
  for (const [code, reason] of [[-8, 'UNSUPPORTED'], [-11, 'RATE_LIMITED'], [-12, 'HISTORY_QUOTA_EXCEEDED'], [-13, 'QUOTA_UNAVAILABLE']])
    assert.throws(() => project(history, historical, JSON.stringify({ ret_code: code })), new RegExp(reason));
  assert.throws(() => project(history, historical, '{"ret_code":-3,"error":{"code":"invalid_page_token"}}'), /INVALID_PAGE_TOKEN/);
});

test('historical MCP arguments reuse the REST selector contract and name exact bar fields', () => {
  assert.deepEqual(buildMoomooHistoryArguments(history, historical), historical);
  assert.deepEqual(buildMoomooHistoryArguments(history, { symbol: 'US.QQQ', page_token: pageToken, count: 1 }),
    { symbol: 'US.QQQ', page_token: pageToken, count: 1 });
  assert.deepEqual(describeMoomooHistory().decimalFields.includes('close'), true);
  assert.deepEqual(describeMoomooHistory().integerFields.includes('volume'), true);
  assert.throws(() => buildMoomooHistoryArguments('quote_cur_kline', historical), /UNSUPPORTED/);
  assert.throws(() => buildMoomooHistoryArguments(history, { ...historical, account: 'other' }), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooHistoryArguments(history, { symbol: 'US.QQQ', count: 371 }), /INVALID_PARAMETER/);
});

test('market state binds the entire symbol batch and distinguishes expanded crypto broker rows', () => {
  const tool = 'quote_market_state', stock = 'US.AAPL', crypto = 'CC.BTCUSD';
  const inputs = { symbols: [stock, crypto], is_contain_ba: true, is_contain_overnight: false, is_need_crypto_multi_broker: true };
  assert.deepEqual(build(tool, inputs), { method: 'POST', path: '/api/v1.0/quote/market-state',
    body: { code_list: [stock, crypto], is_contain_ba: true, is_contain_overnight: false, is_need_crypto_multi_broker: true } });
  const equity = { code: stock, market_state: 'AFTER_HOURS_END', stock_name: 'Apple', total_seconds: '014400' };
  const first = { code: crypto, market_state: 'FUTURE_STATE', broker_id: 0, broker_ids: '0,7', time_date: 20261124 };
  const second = { ...first, broker_id: 7, market_state: 'NONE' };
  const page = (items, args = inputs) => project(tool, args, wire({ market_state_list: items })).rows;
  const rows = page([second, equity, first]);
  assert.deepEqual(rows.map(r => [r.symbol, r.market_state, r.broker_id]), [[crypto, 'NONE', 7], [stock, 'AFTER_HOURS_END', null], [crypto, 'FUTURE_STATE', 0]]);
  assert.equal(rows[1].total_seconds, '014400'); assert.equal(rows[1].trade_section, null);
  assert.equal(rows[2].broker_ids, '0,7'); assert.equal(rows[2].time_date, 20261124);
  assert.throws(() => page([equity]), /INCOMPLETE_PAGE/);
  assert.throws(() => page([equity, first, first]), /INVALID_PAGE/);
  assert.throws(() => page([equity, first, second], { ...inputs, is_need_crypto_multi_broker: false }), /INVALID_PAGE/);
  assert.throws(() => page([equity, { ...first, broker_id: undefined }, second]), /INVALID_PAGE/);
  assert.throws(() => page([second, { ...equity, code: 'HK.00700' }]), /SECURITY_MISMATCH/);
  for (const args of [{ symbols: [] }, { symbols: [stock, stock] }, { symbol: stock, is_contain_ba: 'true' }, { symbol: stock, api: 'elsewhere' }])
    assert.throws(() => build(tool, args), /INVALID_PARAMETER/);
});

test('trading days bind inclusive market-local dates and preserve the provider’s session type and seconds independently', () => {
  const tool = 'quote_trading_days', inputs = { market: 'HK', start: '2025-12-22', end: '2025-12-24' };
  assert.deepEqual(build(tool, inputs), { method: 'GET', path: '/api/v1.0/quote/trading-days?market=HK&start=2025-12-22&end=2025-12-24' });
  const whole = { time: inputs.start, trade_date_type: 'WHOLE', trade_second: 14400 };
  const half = { time: inputs.end, trade_date_type: 'MORNING', trade_second: 14400 };
  const result = days => project(tool, inputs, wire({ trading_days: days })).rows;
  assert.deepEqual(result([half, whole]).map(r => [r.market, r.market_date, r.trade_date_type, r.trade_second]),
    [['HK', inputs.end, 'MORNING', 14400], ['HK', inputs.start, 'WHOLE', 14400]]);
  assert.deepEqual(result([]), []);
  for (const delta of [{ start: '2026-02-29' }, { end: '2025-12-21' }, { market: 'UNKNOWN' }, { market: undefined }, { start: 20251222 }])
    assert.throws(() => build(tool, { ...inputs, ...delta }), /INVALID_PARAMETER/);
  assert.throws(() => result([whole, whole]), /INVALID_PAGE/);
  assert.throws(() => result([{ ...whole, time: '2025-12-25' }]), /DATE_RANGE_MISMATCH/);
  assert.throws(() => result([{ ...whole, trade_second: -1 }]), /INVALID_PAGE/);
  assert.throws(() => result([{ ...whole, trade_date_type: 'UNKNOWN' }]), /INVALID_PAGE/);
  assert.throws(() => project(tool, inputs, JSON.stringify({ ret_code: 0, data: { trading_days: [] }, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

test('capital distribution and historical flow retain exact native-currency values and cursor semantics', () => {
  const snapshot = 'quote_capital_distribution', history = 'quote_capital_flow_history';
  const args = { symbol, period_type: 'WEEK', start: '2026-04-23', end: '2026-05-23', count: 3 };
  assert.equal(build(snapshot, { symbol }).path, '/api/v1.0/quote/HK.00700/capital-distribution');
  assert.equal(build(history, args).path, '/api/v1.0/quote/HK.00700/capital-flow/history?period_type=WEEK&start=2026-04-23&end=2026-05-23&count=3');
  const balances = { update_time: 1780531198000 };
  for (const side of ['in', 'out']) for (const size of ['super', 'big', 'mid', 'small']) balances['capital_' + side + '_' + size] = 1;
  const exact = wire(balances).replace('"capital_in_super":1', '"capital_in_super":9007199254740993.1000');
  assert.equal(project(snapshot, { symbol }, exact).rows[0].capital_in_super, '9007199254740993.1000');
  const entry = { capital_flow_item_time: 1776873600000, in_flow: 1, main_in_flow: 1, super_in_flow: 1, big_in_flow: 1, mid_in_flow: 1, sml_in_flow: -2 };
  const page = (more, next, items) => JSON.stringify({ ret_code: 0, data: { flow_list: items, next_time: next }, pagination: { has_more: more } });
  const next = entry.capital_flow_item_time - 1;
  const parsed = project(history, args, page(true, next, [entry]));
  assert.deepEqual(parsed.pagination, { has_more: true, next_time: next });
  assert.equal(parsed.rows[0].sml_in_flow, '-2');
  assert.equal(Object.hasOwn(parsed.rows[0], 'main_deal_ratio'), false);
  assert.throws(() => project(history, { ...args, next_time: next }, page(false, null, [entry])), /INVALID_PAGE/);
  assert.throws(() => project(history, args, page(true, next, [])), /INVALID_PAGE/);
  assert.throws(() => project(history, args, page(false, null, [entry, entry])), /INVALID_PAGE/);
  assert.throws(() => project(snapshot, { symbol }, '{"ret_code":-10}'), /NO_DATA/);
  for (const bad of [{ count: 1001 }, { period_type: 'YEAR' }, { start: '2026-02-30' }, { account: 'private' }])
    assert.throws(() => build(history, { symbol, ...bad }), /INVALID_PARAMETER/);
});

test('analyst consensus binds the requested symbol and preserves the reported rating scale and exact ratios', () => {
  const tool = 'quote_research_analyst_consensus';
  assert.equal(build(tool, { symbol }).path, '/api/v1.0/quote/HK.00700/research/analyst-consensus');
  assert.equal(build(tool, { symbol: 'US.AAPL' }).path, '/api/v1.0/quote/US.AAPL/research/analyst-consensus');
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  const data = { rating: 5, total: 44, strong_buy: 77.273, buy: 22.727, hold: 0, underperform: 0, sell: 0,
    average: 686.71, highest: 794.73, lowest: 560, num_of_target_analysts: 38, update_time: 1780194341, update_time_str: '2026-05-31' };
  const parsed = project(tool, { symbol }, wire(data));
  assert.equal(parsed.rows.length, 1);
  const row = parsed.rows[0];
  assert.equal(row.symbol, symbol);
  assert.equal(row.rating, 5);
  assert.equal(row.total, 44);
  assert.equal(row.num_of_target_analysts, 38);
  assert.equal(row.update_time, 1780194341);
  assert.equal(row.update_time_str, '2026-05-31');
  assert.equal(project(tool, { symbol: 'US.AAPL' }, wire(data)).rows[0].symbol, 'US.AAPL');
  // Exact native decimal tokens survive the JSON number wire without floating-point loss.
  const exact = wire(data).replace('"strong_buy":77.273', '"strong_buy":9007199254740993.1000').replace('"lowest":560', '"lowest":560.00');
  const precise = project(tool, { symbol }, exact).rows[0];
  assert.equal(precise.strong_buy, '9007199254740993.1000');
  assert.equal(precise.lowest, '560.00');
  assert.equal(precise.average, '686.71');
  // num_of_target_analysts is absent when the provider reports no target-price estimates.
  const { num_of_target_analysts, ...noTargets } = data;
  assert.equal(Object.hasOwn(project(tool, { symbol }, wire(noTargets)).rows[0], 'num_of_target_analysts'), false);
  // A single aggregate row per symbol; no pagination is advertised.
  assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

test('analyst consensus rejects out-of-scale ratings, malformed clocks and provider error codes', () => {
  const tool = 'quote_research_analyst_consensus';
  const data = { rating: 4, total: 10, strong_buy: 50, buy: 30, hold: 10, underperform: 5, sell: 5,
    average: 100, highest: 120, lowest: 80, update_time: 1780194341, update_time_str: '2026-05-31' };
  const { rating, ...noRating } = data;
  assert.throws(() => project(tool, { symbol }, wire(noRating)), /INVALID_PAGE/);
  for (const bad of [{ rating: 0 }, { rating: 6 }, { total: -1 }, { update_time: -1 }, { update_time: 1.5 },
    { update_time: 8640000000001 }, { update_time_str: '2026-02-30' }, { strong_buy: null }, { num_of_target_analysts: -1 }])
    assert.throws(() => project(tool, { symbol }, wire({ ...data, ...bad })), /INVALID_PAGE|PRECISION_UNKNOWN/);
  for (const bad of [{ symbol: 'hk.00700' }, { symbol: 'US.AAPL', account: 'private' }, { symbol: 'A'.repeat(33) + '.X' }])
    assert.throws(() => build(tool, bad), /INVALID_PARAMETER/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED']])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('analyst-consensus MCP descriptor and arguments reuse the REST validation and seal the reviewed shape', () => {
  const tool = 'quote_research_analyst_consensus';
  const describe = marketFacade.describeMoomooAnalystConsensus, mcpArgs = marketFacade.buildMoomooAnalystConsensusArguments;
  const shape = describe(tool);
  assert.equal(shape.route, marketRestRoutes[tool]);
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  assert.equal(shape.single_row, true);
  assert.deepEqual(shape.rows_path, []);
  assert.deepEqual(shape.decimal_text, ['strong_buy', 'buy', 'hold', 'underperform', 'sell', 'average', 'highest', 'lowest']);
  assert.deepEqual(shape.integers, ['rating', 'total', 'num_of_target_analysts', 'update_time']);
  assert.deepEqual(shape.nullable, ['num_of_target_analysts']);
  assert.deepEqual(shape.text, ['symbol', 'update_time_str']);
  assert.ok(Object.keys(shape.fields).length > 0);
  shape.text.push('caller_mutation');
  assert.ok(!describe(tool).text.includes('caller_mutation'));
  assert.throws(() => describe('quote_research_rating_summary'), /UNSUPPORTED/);

  assert.deepEqual(mcpArgs(tool, { symbol }), { symbol });
  // The advertised MCP argument round-trips to the identical reviewed REST request.
  assert.equal(build(tool, mcpArgs(tool, { symbol })).path, build(tool, { symbol }).path);
  assert.throws(() => mcpArgs(tool, { symbol, rating: 5 }), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs(tool, { symbol: 'hk.00700' }), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs('quote_research_rating_summary', { symbol }), /UNSUPPORTED/);
});

test('capital-flow MCP descriptors and arguments reuse the REST validation and refuse the unadvertised cursor', () => {
  const snapshot = 'quote_capital_distribution', history = 'quote_capital_flow_history';
  const describe = marketFacade.describeMoomooCapitalFlow, mcpArgs = marketFacade.buildMoomooCapitalFlowArguments;
  for (const tool of [snapshot, history]) {
    const shape = describe(tool);
    assert.equal(shape.route, marketRestRoutes[tool]);
    assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
    assert.ok(Object.keys(shape.fields).length > 0);
    shape.text.push('caller_mutation');
    assert.ok(!describe(tool).text.includes('caller_mutation'));
  }
  assert.equal(describe(snapshot).single_row, true);
  assert.deepEqual(describe(snapshot).decimal_text, ['capital_in_super', 'capital_in_big', 'capital_in_mid', 'capital_in_small',
    'capital_out_super', 'capital_out_big', 'capital_out_mid', 'capital_out_small']);
  assert.deepEqual(describe(history).rows_path, ['flow_list']);
  assert.deepEqual(describe(history).pagination, ['pagination']);
  assert.equal(describe(history).pagination_mode, 'next_time');
  assert.deepEqual(describe(history).nullable, ['main_deal_ratio', 'acc_main_in_flow']);
  assert.throws(() => describe('quote_capital_flow'), /UNSUPPORTED/);

  const args = { symbol, period_type: 'WEEK', start: '2026-04-23', end: '2026-05-23', count: 3 };
  assert.deepEqual(mcpArgs(snapshot, { symbol }), { symbol });
  assert.deepEqual(mcpArgs(history, args), { symbol, period_type: 'WEEK', start: '2026-04-23', end: '2026-05-23', count: 3 });
  assert.deepEqual(mcpArgs(history, { symbol }), { symbol });
  assert.deepEqual(mcpArgs(history, { symbol, start: '', end: '' }), { symbol, start: '', end: '' });
  // The advertised MCP arguments round-trip to the identical reviewed REST request.
  for (const [tool, inputs] of [[snapshot, { symbol }], [history, args], [history, { symbol, start: '', end: '' }]])
    assert.equal(build(tool, mcpArgs(tool, inputs)).path, build(tool, inputs).path);

  // The MCP directory does not advertise the REST-only backward cursor next_time.
  assert.throws(() => mcpArgs(history, { symbol, next_time: 1776873600000 }), /INVALID_PARAMETER/);
  assert.equal(build(history, { symbol, next_time: 1776873600000 }).path,
    '/api/v1.0/quote/HK.00700/capital-flow/history?next_time=1776873600000');
  assert.throws(() => mcpArgs(snapshot, { symbol, period_type: 'DAY' }), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs('quote_capital_flow', { symbol }), /UNSUPPORTED/);
  for (const bad of [{ count: 1001 }, { period_type: 'YEAR' }, { start: '2026-02-30' }, { account: 'private' }])
    assert.throws(() => mcpArgs(history, { symbol, ...bad }), /INVALID_PARAMETER/);
});

const splitItem = {
  dir_deci_pub_date: 1395158400, dir_deci_pub_date_str: '2014-03-19', reform_type: 'SPLIT', rate: '1->5',
  ex_date: 1400083200, ex_date_str: '2014-05-15', sm_deci_date: 1399996800, sm_deci_date_str: '2014-05-14',
  event_status: 'Plan Implementation', scheme_statement: 'Each existing share split into five subdivided shares.',
  new_par_value: 0.00002, temp_share_code: '02988', temp_share_abbr_name: 'Tencent', new_trade_unit: 100,
  shares_after_effect: 9319999970, temp_trade_begin_date: 1400083200, temp_trade_begin_date_str: '2014-05-15',
  simul_trade_begin_date: 1400083200, simul_trade_begin_date_str: '2014-05-15',
  simul_trade_end_date: 1400169600, simul_trade_end_date_str: '2014-05-16' };

const hkBuyback = {
  publ_date: 1767225600000, publ_date_str: '2026-01-01', end_date: 1769904000000, end_date_str: '2026-02-01',
  currency: 'HKD', share_type: 'Ordinary Shares', buy_back_sum: 1200, cumulative_sum: 3400,
  buy_back_money: '123456789.1000', percentage: '0.123400', high_price: '345.6700', low_price: '320.0100',
  cumulative_percentage: '0.456700' };
const aBuyback = {
  change_reg_date: 1767225600000, change_reg_date_str: '2026-01-01', change_date: 1767312000000, change_date_str: '2026-01-02',
  advance_date: 1767398400000, advance_date_str: '2026-01-03', meet_pass_date: 1767484800000, meet_pass_date_str: '2026-01-04',
  start_date: 1767571200000, start_date_str: '2026-01-05', end_date: 1767657600000, end_date_str: '2026-01-06',
  pay_date: 1767744000000, pay_date_str: '2026-01-07', event_proce_desc: 'Repurchase for employee incentives.',
  seller: 'Example Issuer', buy_back_mode: 'Centralized bidding', share_type: 'A Shares', buy_back_sum: 5000,
  volume_floor: 100, volume_ceiling: 10000, buy_back_money: '987654321.0000', percentage: '0.250000',
  value_floor: '1000000.00', value_ceiling: '9000000.00', price_floor: '10.0000', price_ceiling: '12.5000' };
const buybackData = { hk_buy_back_list: [hkBuyback], a_buy_back_list: [aBuyback] };
const buybackPage = (pagination = { has_more: false, next_key: null }) => JSON.stringify({ ret_code: 0, data: buybackData, pagination });

test('stock splits bind the requested symbol and preserve the reported event fields and exact decimals', () => {
  const tool = 'quote_corporate_actions_stock_splits';
  assert.equal(build(tool, { symbol }).path, '/api/v1.0/quote/HK.00700/corporate-actions/splits');
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  const parsed = project(tool, { symbol }, wire({ split_list: [splitItem] }));
  assert.equal(parsed.rows.length, 1);
  const row = parsed.rows[0];
  assert.equal(row.symbol, symbol);
  assert.equal(row.reform_type, 'SPLIT');
  assert.equal(row.rate, '1->5');
  assert.equal(row.ex_date, 1400083200);
  assert.equal(row.ex_date_str, '2014-05-15');
  assert.equal(row.new_trade_unit, 100);
  assert.equal(row.temp_share_code, '02988');
  assert.equal(row.simul_trade_end_date_str, '2014-05-16');
  assert.equal(project(tool, { symbol: 'HK.00005' }, wire({ split_list: [splitItem] })).rows[0].symbol, 'HK.00005');
  // Exact native decimal tokens survive the JSON number wire without floating-point loss.
  const exact = wire({ split_list: [splitItem] }).replace('"new_par_value":0.00002', '"new_par_value":2e-05')
    .replace('"shares_after_effect":9319999970', '"shares_after_effect":9007199254740993.1000');
  const precise = project(tool, { symbol }, exact).rows[0];
  assert.equal(precise.new_par_value, '2e-05');
  assert.equal(precise.shares_after_effect, '9007199254740993.1000');
  // The temporary-code and parallel-trading dates are absent for many events.
  const { temp_trade_begin_date, temp_trade_begin_date_str, simul_trade_begin_date, simul_trade_begin_date_str,
    simul_trade_end_date, simul_trade_end_date_str, ...core } = splitItem;
  const sparse = project(tool, { symbol }, wire({ split_list: [core] })).rows[0];
  assert.equal(Object.hasOwn(sparse, 'temp_trade_begin_date'), false);
  assert.equal(Object.hasOwn(sparse, 'simul_trade_end_date_str'), false);
  assert.equal(sparse.ex_date_str, '2014-05-15');
  // HK symbols with no events return an empty list; no request cursor is advertised.
  assert.deepEqual(project(tool, { symbol }, wire({ split_list: [] })).rows, []);
  assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data: { split_list: [splitItem] }, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

test('stock splits reject malformed events, unknown reform types and provider error codes', () => {
  const tool = 'quote_corporate_actions_stock_splits';
  const { reform_type, ...noType } = splitItem;
  assert.throws(() => project(tool, { symbol }, wire({ split_list: [noType] })), /INVALID_PAGE/);
  for (const bad of [{ reform_type: 'MERGER' }, { ex_date: -1 }, { ex_date: 1.5 }, { ex_date_str: '2014-02-30' },
    { dir_deci_pub_date: 8640000000001 }, { new_trade_unit: -1 }, { new_par_value: null }, { rate: 5 }])
    assert.throws(() => project(tool, { symbol }, wire({ split_list: [{ ...splitItem, ...bad }] })), /INVALID_PAGE|PRECISION_UNKNOWN/);
  // An optional date integer requires its paired market-date string.
  const { simul_trade_end_date_str, ...missingStr } = splitItem;
  assert.throws(() => project(tool, { symbol }, wire({ split_list: [missingStr] })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol }, wire({ split_list: null })), /INVALID_PAGE/);
  for (const bad of [{ symbol: 'hk.00700' }, { symbol: 'HK.00700', account: 'private' }, { symbol: 'A'.repeat(33) + '.X' }])
    assert.throws(() => build(tool, bad), /INVALID_PARAMETER/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-2, 'PROVIDER_ERROR'],
    [-4, 'PROVIDER_ERROR'], [-6, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('stock-splits MCP descriptor and arguments reuse the REST validation and seal the reviewed shape', () => {
  const tool = 'quote_corporate_actions_stock_splits';
  const describe = marketFacade.describeMoomooCorporateActions, mcpArgs = marketFacade.buildMoomooCorporateActionsArguments;
  const shape = describe(tool);
  assert.equal(shape.route, marketRestRoutes[tool]);
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  assert.deepEqual(shape.rows_path, ['split_list']);
  assert.deepEqual(shape.decimal_text, ['new_par_value', 'shares_after_effect']);
  assert.deepEqual(shape.integers, ['dir_deci_pub_date', 'ex_date', 'sm_deci_date', 'temp_trade_begin_date',
    'simul_trade_begin_date', 'simul_trade_end_date', 'new_trade_unit']);
  assert.deepEqual(shape.nullable, ['temp_trade_begin_date', 'simul_trade_begin_date', 'simul_trade_end_date',
    'temp_trade_begin_date_str', 'simul_trade_begin_date_str', 'simul_trade_end_date_str']);
  assert.ok(shape.text.includes('symbol') && shape.text.includes('reform_type') && shape.text.includes('ex_date_str'));
  assert.ok(Object.keys(shape.fields).length > 0);
  shape.text.push('caller_mutation');
  assert.ok(!describe(tool).text.includes('caller_mutation'));
  assert.throws(() => describe('quote_corporate_actions_dividends'), /UNSUPPORTED/);

  assert.deepEqual(mcpArgs(tool, { symbol }), { symbol });
  assert.equal(build(tool, mcpArgs(tool, { symbol })).path, build(tool, { symbol }).path);
  assert.throws(() => mcpArgs(tool, { symbol, limit: 10 }), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs(tool, { symbol: 'hk.00700' }), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs('quote_corporate_actions_dividends', { symbol }), /UNSUPPORTED/);
});

test('stock buybacks bind symbol and cursor selectors and preserve HK and A-share rows exactly', () => {
  const tool = 'quote_corporate_actions_buybacks';
  assert.equal(build(tool, { symbol }).path, '/api/v1.0/quote/HK.00700/corporate-actions/buybacks');
  assert.equal(build(tool, { symbol: 'SH.600000', next_key: 'opaque/+=', limit: 2 }).path,
    '/api/v1.0/quote/SH.600000/corporate-actions/buybacks?next_key=opaque%2F%2B%3D&limit=2');
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  const parsed = project(tool, { symbol, limit: 2 }, buybackPage({ has_more: true, next_key: 'next/+=' }));
  assert.equal(parsed.rows.length, 2);
  assert.deepEqual(parsed.pagination, { has_more: true, next_page_token: 'next/+=' });
  const [hk, a] = parsed.rows;
  assert.equal(hk.symbol, symbol);
  assert.equal(hk.publ_date, 1767225600000);
  assert.equal(hk.publ_date_str, '2026-01-01');
  assert.equal(hk.buy_back_sum, 1200);
  assert.equal(hk.buy_back_money, '123456789.1000');
  assert.equal(hk.high_price, '345.6700');
  assert.equal(a.symbol, symbol);
  assert.equal(a.change_reg_date, 1767225600000);
  assert.equal(a.pay_date_str, '2026-01-07');
  assert.equal(a.volume_ceiling, 10000);
  assert.equal(a.price_ceiling, '12.5000');
  assert.equal(project(tool, { symbol: 'SZ.000001' }, buybackPage()).rows[0].symbol, 'SZ.000001');
  const exact = buybackPage().replace('"buy_back_money":"123456789.1000"', '"buy_back_money":9007199254740993.1000')
    .replace('"percentage":"0.123400"', '"percentage":0.123400')
    .replace('"price_ceiling":"12.5000"', '"price_ceiling":9007199254740993.1000');
  const precise = project(tool, { symbol }, exact).rows;
  assert.equal(precise[0].buy_back_money, '9007199254740993.1000');
  assert.equal(precise[0].percentage, '0.123400');
  assert.equal(precise[1].price_ceiling, '9007199254740993.1000');
  const emptyWire = JSON.stringify({ ret_code: 0, data: { hk_buy_back_list: [], a_buy_back_list: [] },
    pagination: { has_more: false, next_key: null } });
  const empty = project(tool, { symbol }, emptyWire);
  assert.deepEqual(empty, { rows: [], pagination: { has_more: false, next_page_token: null } });
});

test('stock buybacks reject malformed rows, unpaired millisecond clocks and invalid opaque pagination', () => {
  const tool = 'quote_corporate_actions_buybacks';
  for (const bad of [{ publ_date: -1 }, { publ_date: 1.5 }, { publ_date: 8640000000000001 },
    { publ_date_str: '2026-02-30' }, { buy_back_sum: -1 }, { cumulative_sum: 1.5 },
    { buy_back_money: null }, { percentage: 'NaN' }, { currency: 7 }])
    assert.throws(() => project(tool, { symbol }, wire({ ...buybackData, hk_buy_back_list: [{ ...hkBuyback, ...bad }] })),
      /INVALID_PAGE|PRECISION_UNKNOWN/);
  for (const bad of [{ volume_floor: -1 }, { volume_ceiling: 2.5 }, { value_floor: null }, { seller: null }])
    assert.throws(() => project(tool, { symbol }, wire({ ...buybackData, a_buy_back_list: [{ ...aBuyback, ...bad }] })),
      /INVALID_PAGE|PRECISION_UNKNOWN/);
  const { publ_date_str, ...missingPair } = hkBuyback;
  assert.throws(() => project(tool, { symbol }, wire({ ...buybackData, hk_buy_back_list: [missingPair] })), /INVALID_PAGE/);
  const { pay_date, ...missingClock } = aBuyback;
  assert.throws(() => project(tool, { symbol }, wire({ ...buybackData, a_buy_back_list: [missingClock] })), /INVALID_PAGE/);
  for (const data of [{ hk_buy_back_list: null, a_buy_back_list: [] }, { hk_buy_back_list: [] },
    { hk_buy_back_list: [], a_buy_back_list: null }])
    assert.throws(() => project(tool, { symbol }, wire(data)), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol, limit: 1 }, buybackPage()), /INVALID_PAGE/);
  for (const pagination of [undefined, {}, { has_more: 'false', next_key: null }, { has_more: true, next_key: null },
    { has_more: true, next_key: '' }, { has_more: true, next_key: 'x\n' }, { has_more: false, next_key: 'leftover' }])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data: buybackData, pagination })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol, next_key: 'same' }, buybackPage({ has_more: true, next_key: 'same' })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data: { hk_buy_back_list: [], a_buy_back_list: [] },
    pagination: { has_more: true, next_key: 'next' } })), /INVALID_PAGE/);
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, account: 'private' }, { symbol, next_key: null },
    { symbol, next_key: 'x'.repeat(1001) }, { symbol, next_key: 'x\n' }, { symbol, limit: 0 },
    { symbol, limit: 51 }, { symbol, limit: 1.5 }])
    assert.throws(() => build(tool, bad), /INVALID_PARAMETER/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-2, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('stock-buybacks MCP descriptor and arguments preserve the reviewed two-list paged shape', () => {
  const tool = 'quote_corporate_actions_buybacks';
  const describe = marketFacade.describeMoomooCorporateActions, mcpArgs = marketFacade.buildMoomooCorporateActionsArguments;
  const shape = describe(tool);
  assert.equal(shape.route, marketRestRoutes[tool]);
  assert.deepEqual(shape.rows_path, ['hk_buy_back_list', 'a_buy_back_list']);
  assert.deepEqual(shape.pagination, ['pagination']);
  assert.equal(shape.pagination_mode, 'next_key');
  assert.equal(shape.cursor_limit, 1000);
  assert.deepEqual(shape.row_limit, { input: 'limit', fallback: 10 });
  assert.deepEqual(shape.params.limit.integer, [1, 50]);
  assert.deepEqual(shape.params.next_key.length, [0, 1000]);
  assert.deepEqual(shape.decimal_text, ['buy_back_money', 'percentage', 'high_price', 'low_price', 'cumulative_percentage',
    'value_floor', 'value_ceiling', 'price_floor', 'price_ceiling']);
  assert.ok(shape.integers.includes('publ_date') && shape.integers.includes('pay_date') && shape.integers.includes('buy_back_sum'));
  assert.ok(shape.text.includes('currency') && shape.text.includes('buy_back_mode') && shape.text.includes('end_date_str'));
  assert.ok(Object.hasOwn(shape.fields, 'hkBuyBackList') === false && Object.hasOwn(shape.fields, 'buy_back_money'));
  shape.text.push('caller_mutation');
  shape.params.limit.integer.push(999);
  assert.ok(!describe(tool).text.includes('caller_mutation'));
  assert.deepEqual(describe(tool).params.limit.integer, [1, 50]);
  assert.deepEqual(mcpArgs(tool, { symbol }), { symbol });
  const args = { symbol, next_key: 'opaque/+=', limit: 20 };
  assert.deepEqual(mcpArgs(tool, args), args);
  assert.equal(build(tool, mcpArgs(tool, args)).path, build(tool, args).path);
  for (const bad of [{ symbol, next_key: 'x'.repeat(1001) }, { symbol, limit: 51 }, { symbol, page: 2 }])
    assert.throws(() => mcpArgs(tool, bad), /INVALID_PARAMETER/);
});

const recentDividend = { statement: 'USD 0.2500 per share', ex_date: '2026-11-10', payable_date: '2026-11-20',
  pub_date: '2026-10-30', ex_date_timestamp: 1794806400 };
const nextDividend = { statement: 'USD 0.2750 per share', ex_date: '2027-02-10', payable_date: '2027-02-20',
  pub_date: '2027-01-30' };
const dividendStatisticsData = { dividend_count: 42, dividend_yield_ttm: 1.2345678901234567, payout_ratio_lfy: 25.5,
  distribution_frequency: 4, recent_dividend: recentDividend, next_dividend: nextDividend,
  annual_dividends: [
    { year: '2026', annual_dividend_per_share: 1.25, annual_dividend_yield: 2.5, currency: 'USD' },
    { year: '2025', annual_dividend_per_share: 1.125, annual_dividend_yield: 2.25, currency: 'USD' },
  ] };

test('dividend statistics bind annual_count and preserve summary, event and exact annual values', () => {
  const tool = 'quote_corporate_actions_dividend_statistics';
  assert.equal(build(tool, { symbol }).path, '/api/v1.0/quote/HK.00700/corporate-actions/dividend-statistics');
  assert.equal(build(tool, { symbol: 'US.AAPL', annual_count: 1 }).path,
    '/api/v1.0/quote/US.AAPL/corporate-actions/dividend-statistics?annual_count=1');
  assert.equal(catalog.tools.some(row => row.name === tool), false);
  const parsed = project(tool, { symbol }, wire(dividendStatisticsData));
  assert.equal(parsed.rows.length, 1);
  const [row] = parsed.rows;
  assert.equal(row.symbol, symbol);
  assert.equal(row.dividend_count, 42);
  assert.equal(row.dividend_yield_ttm, '1.2345678901234567');
  assert.equal(row.payout_ratio_lfy, '25.5');
  assert.equal(row.distribution_frequency, 4);
  assert.equal(row.recent_statement, recentDividend.statement);
  assert.equal(row.recent_ex_date, '2026-11-10');
  assert.equal(row.recent_ex_date_timestamp, 1794806400);
  assert.equal(row.next_payable_date, '2027-02-20');
  assert.deepEqual(row.annual_dividends, [
    { year: '2026', annual_dividend_per_share: '1.25', annual_dividend_yield: '2.5', currency: 'USD' },
    { year: '2025', annual_dividend_per_share: '1.125', annual_dividend_yield: '2.25', currency: 'USD' },
  ]);
  const exact = wire(dividendStatisticsData)
    .replace('"dividend_yield_ttm":1.2345678901234567', '"dividend_yield_ttm":9007199254740993.1000')
    .replace('"annual_dividend_per_share":1.25', '"annual_dividend_per_share":2e-05');
  const precise = project(tool, { symbol }, exact).rows[0];
  assert.equal(precise.dividend_yield_ttm, '9007199254740993.1000');
  assert.equal(precise.annual_dividends[0].annual_dividend_per_share, '2e-05');
  const noNext = project(tool, { symbol }, wire({ ...dividendStatisticsData, next_dividend: {} })).rows[0];
  assert.equal(Object.keys(noNext).some(key => key.startsWith('next_')), false);
  assert.deepEqual(project(tool, { symbol }, wire({ ...dividendStatisticsData, annual_dividends: [] })).rows[0].annual_dividends, []);
});

test('dividend statistics reject invalid selectors, malformed summaries and incomplete events', () => {
  const tool = 'quote_corporate_actions_dividend_statistics';
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, annual_count: 0 }, { symbol, annual_count: 31 },
    { symbol, annual_count: 1.5 }, { symbol, annual_count: '5' }, { symbol, annual_count: null }, { symbol, limit: 5 }])
    assert.throws(() => build(tool, bad), /INVALID_PARAMETER/);
  for (const bad of [{ dividend_count: -1 }, { dividend_count: 1.5 }, { distribution_frequency: -1 },
    { dividend_yield_ttm: null }, { payout_ratio_lfy: 'NaN' }, { recent_dividend: null },
    { next_dividend: { statement: 'partial' } }, { annual_dividends: null }])
    assert.throws(() => project(tool, { symbol }, wire({ ...dividendStatisticsData, ...bad })), /INVALID_PAGE|PRECISION_UNKNOWN/);
  for (const bad of [{ ex_date: '2026-02-30' }, { payable_date: 7 }, { pub_date: '' }, { ex_date_timestamp: 1.5 }])
    assert.throws(() => project(tool, { symbol }, wire({ ...dividendStatisticsData,
      recent_dividend: { ...recentDividend, ...bad } })), /INVALID_PAGE/);
  for (const annual of [
    { year: '26', annual_dividend_per_share: 1, annual_dividend_yield: 2, currency: 'USD' },
    { year: '2025', annual_dividend_per_share: null, annual_dividend_yield: 2, currency: 'USD' },
    { year: '2025', annual_dividend_per_share: 1, annual_dividend_yield: 'NaN', currency: 'USD' },
    { year: '2025', annual_dividend_per_share: 1, annual_dividend_yield: 2, currency: 7 },
  ]) assert.throws(() => project(tool, { symbol }, wire({ ...dividendStatisticsData, annual_dividends: [annual] })), /INVALID_PAGE|PRECISION_UNKNOWN/);
  assert.throws(() => project(tool, { symbol, annual_count: 1 }, wire(dividendStatisticsData)), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol }, wire({ ...dividendStatisticsData,
    annual_dividends: [...dividendStatisticsData.annual_dividends].reverse() })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol }, wire({ ...dividendStatisticsData,
    annual_dividends: [dividendStatisticsData.annual_dividends[0], dividendStatisticsData.annual_dividends[0]] })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data: dividendStatisticsData,
    pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
  assert.throws(() => marketFacade.describeMoomooCorporateActions(tool), /UNSUPPORTED/);
  assert.throws(() => marketFacade.buildMoomooCorporateActionsArguments(tool, { symbol }), /UNSUPPORTED/);
});

test('dividend statistics map documented provider refusals without fabricating rows', () => {
  const tool = 'quote_corporate_actions_dividend_statistics';
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-2, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

const revenueBreakdownData = { period: '2025/FY', currency_code: 'CNY',
  breakdown_list: [
    { type: 1, item_list: [
      { name: '增值服务', main_oper_income: 369281000000, ratio: 49.1218 },
      { name: '金融科技及企业服务', main_oper_income: '229435000000.0000', ratio: '30.5194' },
    ] },
    { type: 4, item_list: [{ name: '中国内地', main_oper_income: 662119000000, ratio: 88.0751 }] },
  ],
  screen_date_list: [
    { date: 1767110400, period_text: '2025/FY', financial_type: 7 },
    { date: 1751212800, period_text: '2025/H1', financial_type: 5 },
  ] };

test('revenue breakdown binds fiscal selectors and preserves nested rows and exact amount tokens', () => {
  const tool = 'quote_financials_revenue_breakdown';
  assert.equal(build(tool, { symbol }).path, '/api/v1.0/quote/HK.00700/financials/revenue-breakdown');
  assert.equal(build(tool, { symbol, date: 1767110400, financial_type: 7, currency_code: 'CNY' }).path,
    '/api/v1.0/quote/HK.00700/financials/revenue-breakdown?date=1767110400&financial_type=7&currency_code=CNY');
  assert.equal(build(tool, { symbol, currency_code: '' }).path, build(tool, { symbol }).path);
  assert.equal(catalog.tools.find(row => row.name === tool).http, marketRestRoutes[tool]);
  const parsed = project(tool, { symbol }, wire(revenueBreakdownData));
  assert.deepEqual(parsed.rows, [{ symbol, ...revenueBreakdownData,
    breakdown_list: [
      { type: 1, item_list: [
        { name: '增值服务', main_oper_income: '369281000000', ratio: '49.1218' },
        { name: '金融科技及企业服务', main_oper_income: '229435000000.0000', ratio: '30.5194' },
      ] },
      { type: 4, item_list: [{ name: '中国内地', main_oper_income: '662119000000', ratio: '88.0751' }] },
    ] }]);
  const exact = wire(revenueBreakdownData).replace('"main_oper_income":369281000000', '"main_oper_income":9007199254740993.1000')
    .replace('"ratio":49.1218', '"ratio":2e-05');
  const row = project(tool, { symbol }, exact).rows[0];
  assert.equal(row.breakdown_list[0].item_list[0].main_oper_income, '9007199254740993.1000');
  assert.equal(row.breakdown_list[0].item_list[0].ratio, '2e-05');
  assert.equal(project(tool, { symbol, date: 1767110400, financial_type: 7, currency_code: 'CNY' },
    wire(revenueBreakdownData)).rows[0].period, '2025/FY');
  assert.deepEqual(project(tool, { symbol }, wire({ ...revenueBreakdownData, breakdown_list: [], screen_date_list: [] })).rows[0]
    .breakdown_list, []);
});

test('revenue breakdown refuses invalid selectors, malformed nested rows and mismatched periods', () => {
  const tool = 'quote_financials_revenue_breakdown';
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, date: -1 }, { symbol, date: 100000000000 },
    { symbol, date: 1.5 }, { symbol, financial_type: 9 }, { symbol, financial_type: '7' },
    { symbol, currency_code: 'Cny' }, { symbol, currency_code: 'X'.repeat(11) }, { symbol, limit: 5 }])
    assert.throws(() => build(tool, bad), /INVALID_PARAMETER/);
  for (const bad of [
    { period: '' }, { currency_code: 'cny' }, { breakdown_list: null }, { screen_date_list: null },
    { breakdown_list: [{ type: 3, item_list: revenueBreakdownData.breakdown_list[0].item_list }] },
    { breakdown_list: [{ type: 1, item_list: [] }] },
    { breakdown_list: [revenueBreakdownData.breakdown_list[0], revenueBreakdownData.breakdown_list[0]] },
    { breakdown_list: [{ type: 1, item_list: [revenueBreakdownData.breakdown_list[0].item_list[0],
      revenueBreakdownData.breakdown_list[0].item_list[0]] }] },
    { breakdown_list: [{ type: 1, item_list: [{ name: 'x', main_oper_income: 1, ratio: 100.1 }] }] },
    { screen_date_list: [revenueBreakdownData.screen_date_list[0], revenueBreakdownData.screen_date_list[0]] },
    { screen_date_list: [{ date: 1767110400, period_text: '2025/FY', financial_type: 9 }] },
  ]) assert.throws(() => project(tool, { symbol }, wire({ ...revenueBreakdownData, ...bad })), /INVALID_PAGE/);
  assert.throws(() => project(tool, { symbol, date: 1 }, wire(revenueBreakdownData)), /PERIOD_MISMATCH/);
  assert.throws(() => project(tool, { symbol, financial_type: 1 }, wire(revenueBreakdownData)), /PERIOD_MISMATCH/);
  assert.throws(() => project(tool, { symbol, currency_code: 'USD' }, wire(revenueBreakdownData)), /CURRENCY_MISMATCH/);
  assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: 0, data: revenueBreakdownData,
    pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-5, 'PROVIDER_ERROR']])
    assert.throws(() => project(tool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('revenue-breakdown MCP descriptor and arguments reuse the REST validation and seal nested limits', () => {
  const tool = 'quote_financials_revenue_breakdown';
  const describe = marketFacade.describeMoomooFinancials, mcpArgs = marketFacade.buildMoomooFinancialsArguments;
  const shape = describe(tool);
  assert.equal(shape.route, marketRestRoutes[tool]);
  assert.equal(shape.single_row, true);
  assert.deepEqual(shape.rows_path, []);
  assert.deepEqual(shape.params.date.integer, [0, 99999999999]);
  assert.deepEqual(shape.params.financial_type.enum, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(shape.nested.breakdown_list.row_limit, 4);
  assert.equal(shape.nested.breakdown_list.nested.item_list.row_limit, 600);
  assert.equal(shape.nested.screen_date_list.row_limit, 600);
  assert.deepEqual(shape.nested.breakdown_list.nested.item_list.decimal_text, ['main_oper_income', 'ratio']);
  shape.nested.breakdown_list.nested.item_list.text.push('caller_mutation');
  assert.ok(!describe(tool).nested.breakdown_list.nested.item_list.text.includes('caller_mutation'));
  assert.throws(() => describe('quote_financials_statements'), /UNSUPPORTED/);
  for (const inputs of [{ symbol }, { symbol, date: 1767110400, financial_type: 7, currency_code: 'CNY' },
    { symbol, currency_code: '' }]) {
    assert.deepEqual(mcpArgs(tool, inputs), inputs);
    assert.equal(build(tool, mcpArgs(tool, inputs)).path, build(tool, inputs).path);
  }
  for (const bad of [{ symbol, date: -1 }, { symbol, financial_type: 9 }, { symbol, currency_code: 'usd' },
    { symbol, annual_count: 2 }]) assert.throws(() => mcpArgs(tool, bad), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs('quote_financials_statements', { symbol }), /UNSUPPORTED/);
});

const estimateTool = 'quote_financials_estimate';
const estimateBase = { fiscal_year: 2025, fiscal_quarter: 4, period_str: '2025/Q4', actual_value: '1.2500',
  consensus_mean: '1.2300', num_analysts: 18, currency: 'USD' };
const estimateData = { period_type: 'QUARTERLY', currency: 'USD',
  historical_estimates: [estimateBase, { ...estimateBase, fiscal_quarter: 3, period_str: '2025/Q3',
    actual_value: '1.1000', consensus_mean: '1.0800', num_analysts: 21 }],
  future_estimates: [{ ...estimateBase, fiscal_year: 2026, period_str: '2026/Q1', fiscal_quarter: 1,
    actual_value: '0', consensus_mean: '1.5000', num_analysts: 24 }] };

test('financial estimates preserve exact values and separate historical and future periods', () => {
  assert.equal(build(estimateTool, { symbol }).path, '/api/v1.0/quote/HK.00700/financials/estimate');
  assert.equal(build(estimateTool, { symbol, estimate_type: 'REVENUE', period_type: 'ANNUAL', hist_count: 20, fut_count: 0 }).path,
    '/api/v1.0/quote/HK.00700/financials/estimate?estimate_type=REVENUE&period_type=ANNUAL&hist_count=20&fut_count=0');
  assert.equal(marketRestRoutes[estimateTool], 'GET /api/v1.0/quote/{symbol}/financials/estimate');
  const parsed = project(estimateTool, { symbol }, wire(estimateData));
  assert.deepEqual(parsed, { rows: [{ symbol, ...estimateData }] });
  const exact = wire(estimateData).replace('"actual_value":"1.2500"', '"actual_value":9007199254740993.1000')
    .replace('"consensus_mean":"1.2300"', '"consensus_mean":2e-05');
  const row = project(estimateTool, { symbol }, exact).rows[0];
  assert.equal(row.historical_estimates[0].actual_value, '9007199254740993.1000');
  assert.equal(row.historical_estimates[0].consensus_mean, '2e-05');
  assert.deepEqual(project(estimateTool, { symbol }, wire({ ...estimateData,
    historical_estimates: [], future_estimates: [] })).rows[0].historical_estimates, []);
  const annual = project(estimateTool, { symbol, period_type: 'ANNUAL' }, wire({ period_type: 'ANNUAL', currency: 'USD',
    historical_estimates: [{ ...estimateBase, period_str: '2025/FY' }],
    future_estimates: [{ ...estimateBase, fiscal_year: 2026, period_str: '2026/FY' }] }));
  assert.equal(annual.rows[0].historical_estimates[0].period_str, '2025/FY');
  const semiAnnual = project(estimateTool, { symbol, period_type: 'SEMI_ANNUAL' }, wire({ period_type: 'SEMI_ANNUAL', currency: 'USD',
    historical_estimates: [{ ...estimateBase, period_str: '2025/H2' }], future_estimates: [] }));
  assert.equal(semiAnnual.rows[0].historical_estimates[0].period_str, '2025/H2');
});

test('financial estimates refuse invalid selectors, malformed periods and inconsistent summaries', () => {
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, estimate_type: 'EPS' }, { symbol, period_type: 'MONTHLY' },
    { symbol, hist_count: -1 }, { symbol, hist_count: 21 }, { symbol, hist_count: 1.5 },
    { symbol, fut_count: '4' }, { symbol, fut_count: 21 }, { symbol, count: 4 }])
    assert.throws(() => build(estimateTool, bad), /INVALID_PARAMETER/);
  for (const bad of [
    { period_type: 'MONTHLY' }, { currency: 'usd' }, { historical_estimates: null }, { future_estimates: null },
    { historical_estimates: Array.from({ length: 9 }, (_, index) => ({ ...estimateBase,
      period_str: `2025/Q${index % 4 + 1}`, fiscal_quarter: index % 4 + 1 })) },
    { future_estimates: Array.from({ length: 5 }, (_, index) => ({ ...estimateBase,
      period_str: `202${6 + Math.floor(index / 4)}/Q${index % 4 + 1}`, fiscal_year: 2026 + Math.floor(index / 4),
      fiscal_quarter: index % 4 + 1 })) },
    { historical_estimates: [{ ...estimateBase, fiscal_year: 2024 }] },
    { historical_estimates: [{ ...estimateBase, fiscal_quarter: 1 }] },
    { historical_estimates: [{ ...estimateBase, fiscal_quarter: 5 }] },
    { historical_estimates: [{ ...estimateBase, period_str: '2025/H2' }] },
    { historical_estimates: [{ ...estimateBase, currency: 'HKD' }] },
    { historical_estimates: [{ ...estimateBase, actual_value: 'NaN' }] },
    { historical_estimates: [{ ...estimateBase, consensus_mean: null }] },
    { historical_estimates: [{ ...estimateBase, num_analysts: -1 }] },
    { historical_estimates: [{ ...estimateBase, num_analysts: 9007199254740993 }] },
    { historical_estimates: [estimateBase, estimateBase] },
    { future_estimates: [estimateBase] },
  ]) assert.throws(() => project(estimateTool, { symbol }, wire({ ...estimateData, ...bad })), /INVALID_PAGE|PRECISION_UNKNOWN|CURRENCY_MISMATCH/);
  assert.throws(() => project(estimateTool, { symbol, hist_count: 1 }, wire(estimateData)), /INVALID_PAGE/);
  assert.throws(() => project(estimateTool, { symbol, fut_count: 0 }, wire(estimateData)), /INVALID_PAGE/);
  assert.throws(() => project(estimateTool, { symbol }, JSON.stringify({ ret_code: 0,
    data: estimateData, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
  for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-5, 'PROVIDER_ERROR']])
    assert.throws(() => project(estimateTool, { symbol }, JSON.stringify({ ret_code: code })), new RegExp(reason));
});

test('financial estimate descriptors seal nested limits, exact decimals and selector defaults', () => {
  const describe = marketFacade.describeMoomooFinancials, mcpArgs = marketFacade.buildMoomooFinancialsArguments;
  const shape = describe(estimateTool);
  assert.equal(shape.route, marketRestRoutes[estimateTool]);
  assert.equal(shape.single_row, true);
  assert.deepEqual(shape.rows_path, []);
  assert.deepEqual(shape.params.estimate_type.enum, ['EPS_GAAP', 'REVENUE', 'EBIT', 'NET_INCOME_GAAP']);
  assert.deepEqual(shape.params.period_type.enum, ['AUTO', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL']);
  assert.deepEqual(shape.params.hist_count.integer, [0, 20]);
  assert.deepEqual(shape.params.fut_count.integer, [0, 20]);
  assert.equal(shape.nested.historical_estimates.row_limit, 20);
  assert.equal(shape.nested.future_estimates.row_limit, 20);
  assert.deepEqual(shape.nested.historical_estimates.decimal_text, ['actual_value', 'consensus_mean']);
  shape.nested.future_estimates.integers.push('caller_mutation');
  assert.ok(!describe(estimateTool).nested.future_estimates.integers.includes('caller_mutation'));
  for (const inputs of [{ symbol }, { symbol, estimate_type: 'EBIT', period_type: 'SEMI_ANNUAL', hist_count: 8, fut_count: 4 }]) {
    assert.deepEqual(mcpArgs(estimateTool, inputs), inputs);
    assert.equal(build(estimateTool, mcpArgs(estimateTool, inputs)).path, build(estimateTool, inputs).path);
  }
  assert.throws(() => mcpArgs(estimateTool, { symbol, hist_count: 21 }), /INVALID_PARAMETER/);
});

const historyTool = 'quote_financials_earnings_price_history';
const historyBase = {
  financial_type: 4, is_current: false, pub_trading_day: 1773763200000, pub_trading_day_str: '2026-03-18',
  pub_time: 1773838800, pub_time_str: '2026-03-18 21:00:00', pub_type: 2,
  predict_vola_ratio_newest: 3.347, predict_vola_ratio_highest: 4.664,
  predict_vola_val_newest: 18.4635, predict_vola_val_highest: 25.7935,
  option_iv_crush: 2.569, option_strike_date_iv_crush: 24.661,
  trading_day: 1773849600000, trading_day_str: '2026-03-19',
  open_price: 522.7, close_price: 507.7, highest_price: 524.2, lowest_price: 506.7,
  last_close_price: 545.2, volume: 59432769,
};
function historyGroup(year, current = false) {
  return Array.from({ length: 30 }, (_, index) => ({ ...historyBase, fiscal_year: year,
    period_text: year + '/Q4', is_current: current, schedule_delta: index - 15,
    schedule_close_price: (500 + index / 10).toFixed(4),
    ...(year === 2024 && { pub_trading_day: 1700000000000, pub_trading_day_str: '2023-11-14',
      pub_time: 1700003600, pub_time_str: '2023-11-14 21:00:00', trading_day: 1700086400000,
      trading_day_str: '2023-11-15' }) }));
}
const earningsPriceHistoryData = { records: [...historyGroup(2025, true), ...historyGroup(2024)] };

test('earnings price history preserves flat schedule rows, source decimals and disclosure clocks', () => {
  assert.equal(build(historyTool, { symbol }).path,
    '/api/v1.0/quote/HK.00700/financials/earnings-price-history');
  assert.equal(catalog.tools.find(row => row.name === historyTool).http, marketRestRoutes[historyTool]);
  const parsed = project(historyTool, { symbol }, wire(earningsPriceHistoryData));
  assert.equal(parsed.rows.length, 60);
  assert.equal(parsed.rows[0].symbol, symbol);
  assert.equal(parsed.rows[0].schedule_delta, -15);
  assert.equal(parsed.rows[29].schedule_delta, 14);
  assert.equal(parsed.rows[30].fiscal_year, 2024);
  assert.equal(parsed.rows[0].schedule_close_price, '500.0000');
  const exact = wire(earningsPriceHistoryData)
    .replace('"open_price":522.7', '"open_price":9007199254740993.1000')
    .replace('"option_iv_crush":2.569', '"option_iv_crush":2e-05');
  const row = project(historyTool, { symbol }, exact).rows[0];
  assert.equal(row.open_price, '9007199254740993.1000');
  assert.equal(row.option_iv_crush, '2e-05');
  assert.deepEqual(project(historyTool, { symbol }, wire({ records: [] })), { rows: [] });
});

test('earnings price history refuses selectors, unsafe clocks and incomplete or mixed schedules', () => {
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, count: 1 }, { symbol, date: 20260318 }])
    assert.throws(() => build(historyTool, bad), /INVALID_PARAMETER/);
  const first = earningsPriceHistoryData.records[0], secondPeriod = earningsPriceHistoryData.records[30];
  for (const bad of [
    { records: null }, { records: earningsPriceHistoryData.records.slice(0, 29) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, schedule_delta: -16 } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, schedule_delta: -14 } : row) },
    { records: [...historyGroup(2025, true), ...historyGroup(2025, true)] },
    { records: [first, secondPeriod, ...earningsPriceHistoryData.records.slice(1, 30),
      ...earningsPriceHistoryData.records.slice(31)] },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, is_current: 'false' } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, pub_type: 3 } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, financial_type: 9 } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, fiscal_year: 9007199254740993 } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, pub_trading_day_str: '2026-02-30' } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, pub_time_str: '2026-03-18 25:00:00' } : row) },
    { records: earningsPriceHistoryData.records.map((row, index) => index === 0 ? { ...row, volume: -1 } : row) },
    { records: [...historyGroup(2025, true), ...historyGroup(2024, true)] },
  ]) assert.throws(() => project(historyTool, { symbol }, wire({ ...earningsPriceHistoryData, ...bad })), /INVALID_PAGE/);
  assert.throws(() => project(historyTool, { symbol }, JSON.stringify({ ret_code: 0,
    data: earningsPriceHistoryData, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

const moveTool = 'quote_financials_earnings_price_move';
function moveGroup(year) {
  const publication = Date.UTC(year, 0, 22) / 1000;
  return [-1, 0, 1].map(offset => ({ fiscal_year: year, financial_type: 1, period_text: year + '/Q1',
    pub_trading_day: publication, pub_trading_day_str: new Date(publication * 1000).toISOString().slice(0, 10),
    pub_type: 1, price_info_index: 1, day_offset: offset,
    trading_day: publication + offset * 86400,
    trading_day_str: new Date((publication + offset * 86400) * 1000).toISOString().slice(0, 10),
    open_price: 248.238789331, close_price: 247.190736542, highest_price: 251.093485501,
    lowest_price: 244.725317122, last_close_price: 246.242498303, option_iv: 31.095, option_hv: 15.588,
    volume: 54641725, volume_precision: 0 }));
}
const earningsPriceMoveData = { records: [...moveGroup(2026), ...moveGroup(2025)],
  overview_recent_period_count: 2, overview_avg_earnings_day_change_pct: 1.1529 };

test('earnings price move binds period selectors and separates exact rows from overview summary', () => {
  assert.equal(build(moveTool, { symbol }).path, '/api/v1.0/quote/HK.00700/financials/earnings-price-move');
  assert.equal(build(moveTool, { symbol, count: 20, overview_count: 8 }).path,
    '/api/v1.0/quote/HK.00700/financials/earnings-price-move?count=20&overview_count=8');
  assert.equal(catalog.tools.find(row => row.name === moveTool).http, marketRestRoutes[moveTool]);
  const parsed = project(moveTool, { symbol }, wire(earningsPriceMoveData));
  assert.equal(parsed.rows.length, 6);
  assert.equal(parsed.rows[0].symbol, symbol);
  assert.equal(parsed.rows[1].day_offset, 0);
  assert.deepEqual(parsed.summary, { overview_recent_period_count: 2,
    overview_avg_earnings_day_change_pct: '1.1529' });
  const exact = wire(earningsPriceMoveData)
    .replace('"close_price":247.190736542', '"close_price":9007199254740993.1000')
    .replace('"overview_avg_earnings_day_change_pct":1.1529',
      '"overview_avg_earnings_day_change_pct":-2.5000e-03');
  const page = project(moveTool, { symbol }, exact);
  assert.equal(page.rows[0].close_price, '9007199254740993.1000');
  assert.equal(page.summary.overview_avg_earnings_day_change_pct, '-2.5000e-03');
  assert.deepEqual(project(moveTool, { symbol }, wire({ records: [], overview_recent_period_count: 0,
    overview_avg_earnings_day_change_pct: 0 })), { rows: [], summary: {
      overview_recent_period_count: 0, overview_avg_earnings_day_change_pct: '0' } });
});

test('earnings price move refuses invalid selectors, mixed periods and inconsistent disclosure indexes', () => {
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, count: 0 }, { symbol, count: 51 },
    { symbol, count: 1.5 }, { symbol, overview_count: 0 }, { symbol, overview_count: 51 }, { symbol, limit: 5 }])
    assert.throws(() => build(moveTool, bad), /INVALID_PARAMETER/);
  const first = earningsPriceMoveData.records[0], secondPeriod = earningsPriceMoveData.records[3];
  for (const bad of [
    { records: null },
    { records: earningsPriceMoveData.records.map((row, index) => index === 1 ? { ...row, day_offset: -2 } : row) },
    { records: earningsPriceMoveData.records.map((row, index) => index === 2 ? { ...row, day_offset: 0 } : row) },
    { records: earningsPriceMoveData.records.map((row, index) => index === 0 ? { ...row, price_info_index: 2 } : row) },
    { records: [first, secondPeriod, ...earningsPriceMoveData.records.slice(1, 3),
      ...earningsPriceMoveData.records.slice(4)] },
    { records: earningsPriceMoveData.records.map((row, index) => index === 0 ? { ...row, pub_type: 3 } : row) },
    { records: earningsPriceMoveData.records.map((row, index) => index === 0 ? { ...row, financial_type: 9 } : row) },
    { records: earningsPriceMoveData.records.map((row, index) => index === 0 ? { ...row, pub_trading_day_str: '2026-02-30' } : row) },
    { records: earningsPriceMoveData.records.map((row, index) => index === 0 ? { ...row, volume: -1 } : row) },
    { records: earningsPriceMoveData.records.map((row, index) => index === 0 ? { ...row, volume_precision: 0.5 } : row) },
    { overview_recent_period_count: 3 }, { overview_avg_earnings_day_change_pct: 'NaN' },
  ]) assert.throws(() => project(moveTool, { symbol }, wire({ ...earningsPriceMoveData, ...bad })), /INVALID_PAGE|PRECISION_UNKNOWN/);
  assert.throws(() => project(moveTool, { symbol, count: 1 }, wire(earningsPriceMoveData)), /INVALID_PAGE/);
  assert.throws(() => project(moveTool, { symbol, count: 5, overview_count: 1 }, wire(earningsPriceMoveData)), /INVALID_PAGE/);
  assert.throws(() => project(moveTool, { symbol }, wire({ records: [], overview_recent_period_count: 1,
    overview_avg_earnings_day_change_pct: 0 })), /INVALID_PAGE/);
  assert.throws(() => project(moveTool, { symbol }, JSON.stringify({ ret_code: 0, data: earningsPriceMoveData,
    pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

test('earnings financial MCP descriptors seal flat rows, signed offsets, summaries and argument defaults', () => {
  const describe = marketFacade.describeMoomooFinancials, mcpArgs = marketFacade.buildMoomooFinancialsArguments;
  const history = describe(historyTool), move = describe(moveTool);
  assert.equal(history.route, marketRestRoutes[historyTool]);
  assert.deepEqual(history.rows_path, ['records']);
  assert.equal(history.series_limit, 5000);
  assert.deepEqual(history.params, {});
  assert.deepEqual(history.signed_integers, ['schedule_delta']);
  assert.deepEqual(history.booleans, ['is_current']);
  assert.ok(history.decimal_text.includes('schedule_close_price'));
  assert.equal(move.route, marketRestRoutes[moveTool]);
  assert.deepEqual(move.rows_path, ['records']);
  assert.equal(move.series_limit, 5000);
  assert.deepEqual(move.signed_integers, ['day_offset']);
  assert.deepEqual(move.params.count.integer, [1, 50]);
  assert.deepEqual(move.params.overview_count.integer, [1, 50]);
  assert.deepEqual(move.summary_fields, ['overview_recent_period_count', 'overview_avg_earnings_day_change_pct']);
  assert.ok(move.decimal_text.includes('overview_avg_earnings_day_change_pct'));
  history.fields.symbol.path.push('caller_mutation');
  move.summary_fields.push('caller_mutation');
  assert.ok(!describe(historyTool).fields.symbol.path.includes('caller_mutation'));
  assert.ok(!describe(moveTool).summary_fields.includes('caller_mutation'));
  for (const inputs of [{ symbol }, { symbol, count: 20 }, { symbol, overview_count: 4 },
    { symbol, count: 20, overview_count: 8 }]) {
    assert.deepEqual(mcpArgs(moveTool, inputs), inputs);
    assert.equal(build(moveTool, mcpArgs(moveTool, inputs)).path, build(moveTool, inputs).path);
  }
  assert.deepEqual(mcpArgs(historyTool, { symbol }), { symbol });
  for (const bad of [{ symbol, count: 0 }, { symbol, overview_count: 51 }, { symbol, annual_count: 2 }])
    assert.throws(() => mcpArgs(moveTool, bad), /INVALID_PARAMETER/);
  assert.throws(() => mcpArgs(historyTool, { symbol, count: 2 }), /INVALID_PARAMETER/);
  assert.throws(() => describe('quote_financials_statements'), /UNSUPPORTED/);
  assert.throws(() => mcpArgs('quote_financials_statements', { symbol }), /UNSUPPORTED/);
});

test('earnings financial tools preserve empty success and map documented provider refusals', () => {
  for (const [tool, inputs, data] of [
    [historyTool, { symbol }, { records: [] }],
    [moveTool, { symbol }, { records: [], overview_recent_period_count: 0,
      overview_avg_earnings_day_change_pct: 0 }],
  ]) {
    assert.deepEqual(project(tool, inputs, wire(data)).rows, []);
    for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
      [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-6, 'PROVIDER_ERROR']])
      assert.throws(() => project(tool, inputs, JSON.stringify({ ret_code: code })), new RegExp(reason));
  }
});

const earningsCardTool = 'quote_financials_earnings_card';
const earningsCardData = {
  fiscal_year: 2026, period: 'FY', currency_code: 'USD', publish_time: 1795421270000,
  publish_type: 'AFTER_HOURS', scheme: 'https://example.test/earnings?symbol=US.AAPL',
  highlights_content: 'Revenue accelerated\nMargins improved.', performance_insights: ['Revenue beat estimates', 'Margins expanded'],
  indicators: [{ indicator_type: 'OPERATING_REVENUE', actual_value: '123.4500', actual_yoy: 12.345,
    predict_value: '120.0000', predict_yoy: 10, last_year_actual_value: '109.8700', surprise_diff: '3.4500',
    surprise_pct: 2.875, surprise_label: 'BEAT', is_only_predict: false },
  { indicator_type: 'BASIC_EPS', actual_value: '1.2500', actual_yoy: -2.5, predict_value: '1.2000',
    predict_yoy: 0, last_year_actual_value: '1.2800', surprise_diff: '0.0500', surprise_pct: 4.1667,
    surprise_label: 'BEAT', is_only_predict: false }],
};

test('earnings card preserves source amounts, exact percentage tokens and bounded insights', () => {
  assert.equal(build(earningsCardTool, { symbol }).path, '/api/v1.0/quote/HK.00700/financials/earnings-card');
  assert.equal(build(earningsCardTool, { symbol, currency_code: 'CNY' }).path,
    '/api/v1.0/quote/HK.00700/financials/earnings-card?currency_code=CNY');
  assert.equal(build(earningsCardTool, { symbol, currency_code: '' }).path, build(earningsCardTool, { symbol }).path);
  const expected = structuredClone(earningsCardData);
  expected.indicators = expected.indicators.map(item => ({ ...item, actual_yoy: String(item.actual_yoy),
    predict_yoy: String(item.predict_yoy), surprise_pct: String(item.surprise_pct) }));
  assert.deepEqual(project(earningsCardTool, { symbol }, wire(earningsCardData)), { rows: [{ symbol, ...expected }] });
  const exact = wire(earningsCardData).replace('"actual_yoy":12.345', '"actual_yoy":9007199254740993.1000')
    .replace('"predict_yoy":10', '"predict_yoy":-1.2500e-03')
    .replace('"surprise_pct":2.875', '"surprise_pct":2.875000000000000001');
  const row = project(earningsCardTool, { symbol }, exact).rows[0];
  assert.equal(row.indicators[0].actual_yoy, '9007199254740993.1000');
  assert.equal(row.indicators[0].predict_yoy, '-1.2500e-03');
  assert.equal(row.indicators[0].surprise_pct, '2.875000000000000001');
  assert.equal(row.indicators[0].actual_value, '123.4500');
});

test('earnings card refuses invalid selectors, malformed content, duplicates and partial pages', () => {
  for (const bad of [{ symbol: 'hk.00700' }, { symbol, currency_code: 'Cny' },
    { symbol, currency_code: 'X'.repeat(11) }, { symbol, count: 1 }])
    assert.throws(() => build(earningsCardTool, bad), /INVALID_PARAMETER/);
  const first = earningsCardData.indicators[0];
  for (const bad of [
    { fiscal_year: 10000 }, { fiscal_year: 999 }, { period: 'Q5' }, { currency_code: 'usd' },
    { publish_time: -1 }, { publish_time: 1.5 }, { publish_type: 'CLOSED' }, { scheme: 'javascript:alert(1)' },
    { scheme: 'https://user:secret@example.test/earnings' }, { highlights_content: 'bad\u0000content' },
    { performance_insights: Array.from({ length: 101 }, () => 'insight') },
    { performance_insights: ['bad\u0000insight'] }, { indicators: Array.from({ length: 5 }, () => first) },
    { indicators: [first, first] }, { indicators: [{ ...first, indicator_type: 'OTHER' }] },
    { indicators: [{ ...first, surprise_label: 'UNKNOWN' }] }, { indicators: [{ ...first, is_only_predict: 'false' }] },
    { indicators: [{ ...first, actual_value: 123.45 }] }, { indicators: [{ ...first, actual_yoy: null }] },
    { indicators: [{ ...first, surprise_pct: 'NaN' }] },
  ]) assert.throws(() => project(earningsCardTool, { symbol }, wire({ ...earningsCardData, ...bad })),
    /INVALID_PAGE|PRECISION_UNKNOWN/);
  assert.throws(() => project(earningsCardTool, { symbol, currency_code: 'CNY' }, wire(earningsCardData)),
    /CURRENCY_MISMATCH/);
  assert.throws(() => project(earningsCardTool, { symbol }, JSON.stringify({ ret_code: 0,
    data: earningsCardData, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

const jpSymbol = 'JP.7203';
const jpProgressTool = 'quote_financials_jp_performance_progress';
const jpProgressItem = { fy_end: 202603, period_type: 1, actual_value: '1,200.00', progress_rate: 60.1234,
  initial_company_forecast: '1,000.00', latest_company_forecast: '1,150.00', analyst_consensus: '1,180.00' };
const jpProgressData = { currency_code: 'JPY',
  overview: { fy_end: 202603, ordinary_profit: '1,234.50', performance_rate: 62.5, announcement_date: '2026-05-12' },
  current_progress_rate: { fy_end: 202603, sales_progress_rate: 60.1234, op_progress_rate: 65.5,
    rp_progress_rate: 62.5, np_progress_rate: 58.25 },
  sales_items: [jpProgressItem], operating_profit_items: [{ ...jpProgressItem, actual_value: '123.40' }],
  ordinary_profit_items: [{ ...jpProgressItem, actual_value: '120.00' }],
  net_profit_items: [{ ...jpProgressItem, actual_value: '80.00' }] };

test('JP performance progress binds JP symbols and preserves nested objects with exact rates', () => {
  assert.equal(build(jpProgressTool, { symbol: jpSymbol }).path,
    '/api/v1.0/quote/JP.7203/financials/jp-performance-progress');
  const expected = structuredClone(jpProgressData);
  expected.overview.performance_rate = String(expected.overview.performance_rate);
  expected.current_progress_rate = Object.fromEntries(Object.entries(expected.current_progress_rate)
    .map(([key, value]) => [key, key === 'fy_end' ? value : String(value)]));
  for (const key of ['sales_items', 'operating_profit_items', 'ordinary_profit_items', 'net_profit_items'])
    expected[key] = expected[key].map(item => ({ ...item, progress_rate: String(item.progress_rate) }));
  assert.deepEqual(project(jpProgressTool, { symbol: jpSymbol }, wire(jpProgressData)), { rows: [{ symbol: jpSymbol, ...expected }] });
  const exact = wire(jpProgressData).replace('"performance_rate":62.5', '"performance_rate":62.500000000000000001')
    .replace('"progress_rate":60.1234', '"progress_rate":1e-05')
    .replace('"sales_progress_rate":60.1234', '"sales_progress_rate":60.123400000000000001')
    .replace('"op_progress_rate":65.5', '"op_progress_rate":65.500000000000000001')
    .replace('"rp_progress_rate":62.5', '"rp_progress_rate":62.500000000000000001')
    .replace('"np_progress_rate":58.25', '"np_progress_rate":58.250000000000000001');
  const row = project(jpProgressTool, { symbol: jpSymbol }, exact).rows[0];
  assert.equal(row.overview.performance_rate, '62.500000000000000001');
  assert.equal(row.sales_items[0].progress_rate, '1e-05');
  assert.equal(row.current_progress_rate.sales_progress_rate, '60.123400000000000001');
  assert.equal(row.current_progress_rate.op_progress_rate, '65.500000000000000001');
  assert.equal(row.current_progress_rate.rp_progress_rate, '62.500000000000000001');
  assert.equal(row.current_progress_rate.np_progress_rate, '58.250000000000000001');
  assert.equal(row.sales_items[0].actual_value, '1,200.00');
});

test('JP performance progress refuses other markets, malformed periods and unbounded metric rows', () => {
  for (const bad of [{ symbol }, { symbol: 'jp.7203' }, { symbol: jpSymbol, currency_code: 'JPY' }])
    assert.throws(() => build(jpProgressTool, bad), /INVALID_PARAMETER/);
  for (const bad of [
    { currency_code: 'jpy' }, { overview: null },
    { overview: { ...jpProgressData.overview, fy_end: 202613 } },
    { overview: { ...jpProgressData.overview, fy_end: 10001 } },
    { overview: { ...jpProgressData.overview, announcement_date: '2026-02-30' } },
    { overview: { ...jpProgressData.overview, performance_rate: null } },
    { current_progress_rate: { ...jpProgressData.current_progress_rate, sales_progress_rate: 'NaN' } },
    { sales_items: null }, { sales_items: [jpProgressItem, jpProgressItem] },
    { sales_items: Array.from({ length: 101 }, (_, index) => ({ ...jpProgressItem, period_type: index })) },
    { sales_items: [{ ...jpProgressItem, fy_end: 202600 }] },
    { sales_items: [{ ...jpProgressItem, fy_end: 10001 }] },
    { sales_items: [{ ...jpProgressItem, period_type: '1' }] },
    { sales_items: [{ ...jpProgressItem, actual_value: 1200 }] },
    { sales_items: [{ ...jpProgressItem, progress_rate: null }] },
  ]) assert.throws(() => project(jpProgressTool, { symbol: jpSymbol }, wire({ ...jpProgressData, ...bad })),
    /INVALID_PAGE|PRECISION_UNKNOWN/);
  assert.throws(() => project(jpProgressTool, { symbol: jpSymbol }, JSON.stringify({ ret_code: 0,
    data: jpProgressData, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

const jpRevisedTool = 'quote_financials_jp_performance_revised';
const jpRevision = { announcement_date: '2026-05-12', fy_end: 202603, data_type: 'COMPANY_FORECAST',
  sales_value: '1,200.00', sales_revised_type: 'UP', op_value: '123.40', op_revised_type: 'UP',
  rp_value: '120.00', rp_revised_type: 'NOT_REVISED', np_value: '80.00', np_revised_type: 'DOWN' };
const jpRevisedData = { currency_code: 'JPY', items: [jpRevision,
  { ...jpRevision, announcement_date: '2026-02-12', data_type: 'COMPANY_ACTUAL', sales_revised_type: 'FIRST',
    op_revised_type: 'FIRST', rp_revised_type: 'FIRST', np_revised_type: 'FIRST' }] };

test('JP performance revised preserves source statements and unique revision identities', () => {
  assert.equal(build(jpRevisedTool, { symbol: jpSymbol }).path,
    '/api/v1.0/quote/JP.7203/financials/jp-performance-revised');
  assert.deepEqual(project(jpRevisedTool, { symbol: jpSymbol }, wire(jpRevisedData)),
    { rows: jpRevisedData.items.map(item => ({ symbol: jpSymbol, currency_code: 'JPY', ...item })) });
  assert.deepEqual(project(jpRevisedTool, { symbol: jpSymbol }, wire({ currency_code: 'JPY', items: [] })), { rows: [] });
});

test('JP performance revised refuses other markets, malformed enums, duplicate identities and partial pages', () => {
  for (const bad of [{ symbol }, { symbol: 'jp.7203' }, { symbol: jpSymbol, count: 1 }])
    assert.throws(() => build(jpRevisedTool, bad), /INVALID_PARAMETER/);
  for (const bad of [
    { currency_code: 'jpy' }, { items: null }, { items: [jpRevision, jpRevision] },
    { items: Array.from({ length: 201 }, (_, index) => ({ ...jpRevision, fy_end: 202001 + index })) },
    { items: [{ ...jpRevision, announcement_date: '2026-02-30' }] },
    { items: [{ ...jpRevision, fy_end: 202613 }] }, { items: [{ ...jpRevision, fy_end: 10001 }] },
    { items: [{ ...jpRevision, data_type: 'ANALYST_FORECAST' }] },
    { items: [{ ...jpRevision, sales_revised_type: 'FLAT' }] }, { items: [{ ...jpRevision, op_revised_type: null }] },
    { items: [{ ...jpRevision, sales_value: 1200 }] },
  ]) assert.throws(() => project(jpRevisedTool, { symbol: jpSymbol }, wire({ ...jpRevisedData, ...bad })), /INVALID_PAGE/);
  assert.throws(() => project(jpRevisedTool, { symbol: jpSymbol }, JSON.stringify({ ret_code: 0,
    data: jpRevisedData, pagination: { has_more: true } })), /INCOMPLETE_PAGE/);
});

test('earnings card and JP descriptors seal nested contracts while remaining REST-only', () => {
  const describe = marketFacade.describeMoomooFinancials, mcpArgs = marketFacade.buildMoomooFinancialsArguments;
  const card = describe(earningsCardTool);
  assert.equal(card.single_row, true);
  assert.deepEqual(card.rows_path, []);
  assert.deepEqual(card.enums.period, ['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'Q9', 'FY']);
  assert.deepEqual(card.enums.publish_type, ['PRE_MARKET', 'AFTER_HOURS', 'REGULAR']);
  assert.deepEqual(card.text_arrays, ['performance_insights']);
  assert.equal(card.text_array_limits.performance_insights, 100);
  assert.equal(card.nested.indicators.row_limit, 4);
  assert.deepEqual(card.nested.indicators.decimal_text, ['actual_yoy', 'predict_yoy', 'surprise_pct']);
  assert.ok(!card.nested.indicators.decimal_text.includes('actual_value'));
  const progress = describe(jpProgressTool);
  assert.equal(progress.single_row, true);
  assert.deepEqual(progress.objects.overview.decimal_text, ['performance_rate']);
  assert.deepEqual(progress.objects.current_progress_rate.decimal_text,
    ['sales_progress_rate', 'op_progress_rate', 'rp_progress_rate', 'np_progress_rate']);
  assert.equal(progress.nested.overview, undefined);
  assert.equal(progress.nested.current_progress_rate, undefined);
  assert.equal(progress.nested.sales_items.row_limit, 100);
  const revised = describe(jpRevisedTool);
  assert.deepEqual(revised.rows_path, ['items']);
  assert.equal(revised.series_limit, 200);
  assert.deepEqual(revised.enums.data_type, ['COMPANY_FORECAST', 'COMPANY_ACTUAL']);
  card.fields.symbol.path.push('caller_mutation');
  progress.nested.sales_items.integers.push('caller_mutation');
  revised.enums.data_type.push('caller_mutation');
  assert.ok(!describe(earningsCardTool).fields.symbol.path.includes('caller_mutation'));
  assert.ok(!describe(jpProgressTool).nested.sales_items.integers.includes('caller_mutation'));
  assert.ok(!describe(jpRevisedTool).enums.data_type.includes('caller_mutation'));
  for (const [tool, inputs] of [[earningsCardTool, { symbol }], [jpProgressTool, { symbol: jpSymbol }],
    [jpRevisedTool, { symbol: jpSymbol }]]) assert.throws(() => mcpArgs(tool, inputs), /INVALID_MAPPING/);
});

test('earnings card and JP financial reads map documented provider refusals without fabricated rows', () => {
  for (const [tool, inputs] of [[earningsCardTool, { symbol }], [jpProgressTool, { symbol: jpSymbol }],
    [jpRevisedTool, { symbol: jpSymbol }]]) {
    for (const [code, reason] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
      [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-6, 'PROVIDER_ERROR']])
      assert.throws(() => project(tool, inputs, JSON.stringify({ ret_code: code })), new RegExp(reason));
  }
});

test('dividend dates and cursor bindings follow the requested market day and preserve source statements', () => {
  const op = 'rest_dividend_calendar', args = { market: 'US', date: '2026-10-16', page_size: 1, page_flag: 'a/b+1' };
  assert.equal(build(op, args).path, '/api/v1.0/quote/dividend-calendar?market=US&date=2026-10-16&page_size=1&page_flag=a%2Fb%2B1');
  const item = { code: 'US.AAPL', name: 'example', statement: 'USD 0.1000 per share', record_date: '', ex_date: args.date, dividend_payable_date: '2026-11-05' };
  const page = (row, flag = 'b/2') => JSON.stringify({ ret_code: 0, data: { items: [row] }, pagination: { total: 2, completed: false, page_flag: flag } });
  assert.deepEqual(project(op, args, page(item)), { rows: [item], pagination: { completed: false, next_cursor: 'b/2', total: 2 } });
  assert.throws(() => project(op, args, page({ ...item, code: 'HK.00700' })), /SECURITY_MISMATCH/);
  assert.throws(() => project(op, args, page({ ...item, ex_date: '2026-10-17' })), /DATE_RANGE_MISMATCH/);
  assert.throws(() => project(op, args, page(item, args.page_flag)), /INVALID_PAGE/);
  for (const bad of [{ market: 'all' }, { page_size: 201 }, { date: '2026-02-30' }, { date: 20261016 }, { page_flag: 'x'.repeat(65) }, { offset: 2 }])
    assert.throws(() => build(op, { ...args, ...bad }), /INVALID_PARAMETER/);
});

test('economic events preserve source type and second precision across UTC+8 midnight, filters and empty pages', () => {
  const op = 'rest_economic_calendar_list';
  const at = Date.parse('2026-10-15T16:00:00Z') / 1000;
  const args = { begin_date: '2026-10-16', end_date: '', tab_type: 'ECONOMIC_DATA', market: 'ALL', star: 5, only_focus: true };
  assert.equal(build(op, args).path, '/api/v1.0/quote/economic-calendar/list?begin_date=2026-10-16&end_date=&tab_type=ECONOMIC_DATA&market=ALL&star=5&only_focus=true');
  const item = { article_id: '9007199254740993', item_type: 'ECONOMIC_DATA', timestamp: at, star: 5, country: 'US',
    title: 'Release', previous: '0.1000%', consensus: '', actual: '0.1200%', detail_url: '', is_focus: true };
  const page = items => JSON.stringify({ ret_code: 0, data: { items }, pagination: { total: items.length, completed: true, page_flag: '' } });
  assert.deepEqual(project(op, args, page([item])), { rows: [item], pagination: { completed: true, next_cursor: null, total: 1 } });
  assert.deepEqual(project(op, args, page([])).rows, []);
  assert.throws(() => project(op, args, page([{ ...item, timestamp: at - 1 }])), /DATE_RANGE_MISMATCH/);
  for (const override of [{ star: 2 }, { is_focus: false }, { actual: 0.12 }, { timestamp: at * 1000 }])
    assert.throws(() => project(op, args, page([{ ...item, ...override }])));
  for (const bad of [{ end_date: '2026-10-15' }, { tab_type: 'OTHER' }, { star: 6 }, { only_focus: 'true' }, { page_size: 101 }])
    assert.throws(() => build(op, { ...args, ...bad }), /INVALID_PARAMETER/);
  for (const [code, error] of [[-9, /PERMISSION_DENIED/], [-10, /NO_DATA/], [-11, /RATE_LIMITED/]])
    assert.throws(() => project(op, args, JSON.stringify({ ret_code: code })), error);
});

test('ranking reads honor each endpoint’s market, page limits and documented selectors', () => {
  const profiles = [
    ['top-movers', { market: 'US' }, 200], ['period-change', { market: 'SH', period_type: '5MIN' }, 200],
    ['us-pre-market', {}, 200], ['us-after-hours', {}, 200], ['us-overnight', {}, 200],
    ['earnings-beat', { market: 'HK', beat_type: 'EPS' }, 300], ['dividend', { market: 'SG', rank_type: 'HIGH_YIELD' }, 200],
    ['high-dividend-soe', {}, 300], ['short-selling', { market: 'US' }, 35],
  ];
  for (const [name, args, maximum] of profiles) {
    const tool = 'rest_rank_' + name.replaceAll('-', '_');
    const shape = marketFacade.describeMoomooRanking(tool);
    assert.equal(shape.maxPageSize, maximum);
    assert.equal(shape.maxCursorLength, 64);
    const market = args.market ?? (name === 'high-dividend-soe' ? 'HK' : 'US');
    const row = Object.fromEntries([...shape.textFields.map(key => [key, '0.01']),
      ...shape.decimalFields.map(key => [key, 1.25]), ...shape.integerFields.map(key => [key, 3])]);
    row.code = market + '.ABC';
    const response = { ret_code: 0, data: { items: [row] }, pagination: { page_flag: '', completed: true, total: 1 } };
    const projected = project(tool, args, JSON.stringify(response)).rows[0];
    assert.deepEqual(projected, Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value)])));
    shape.textFields.push('foreign');
    assert.ok(!marketFacade.describeMoomooRanking(tool).textFields.includes('foreign'));
    const request = build(tool, { ...args, page_size: maximum, page_flag: 'next/?+1' });
    const url = new URL(request.path, 'https://example.test');
    assert.equal(request.method, 'GET'); assert.equal(url.pathname, '/api/v1.0/quote/rank/' + name);
    assert.equal(url.searchParams.get('page_flag'), 'next/?+1');
    assert.equal(url.searchParams.get('page_size'), String(maximum));
    assert.throws(() => build(tool, { ...args, page_size: maximum + 1 }), /INVALID_PARAMETER/);
    assert.throws(() => build(tool, { ...args, provider_override: 'other' }), /INVALID_PARAMETER/);
    const page = { ret_code: 0, data: { items: [] }, pagination: { completed: true, total: 0, page_flag: '' } };
    assert.deepEqual(project(tool, args, JSON.stringify(page)), { rows: [], pagination: { completed: true, total: 0, next_cursor: null } });
    assert.throws(() => project(tool, args, JSON.stringify({ ret_code: -10 })), /NO_DATA/);
  }
  const short = 'rest_rank_short_selling';
  assert.throws(() => marketFacade.describeMoomooRanking('toString'), /UNSUPPORTED/);
  assert.deepEqual(new URL(build(short, { market: 'HK', plate_code: ['BK1', 'BK2'] }).path, 'https://example.test').searchParams.getAll('plate_code'), ['BK1', 'BK2']);
  assert.throws(() => build(short, { market: 'HK', plate_code: Array(21).fill('BK') }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_rank_us_overnight', { market: 'US' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_rank_earnings_beat', { market: 'US' }), /INVALID_PARAMETER/);
  assert.throws(() => build('rest_rank_period_change', { market: 'US', period_type: '1YEAR' }), /INVALID_PARAMETER/);
  const rank = 'rest_rank_top_movers', args = { market: 'US', market_cap_min: '9007199254740993.0001', market_cap_max: '9007199254740993.0002', pe_min: '-1.20e1', pe_max: -7 };
  assert.match(build(rank, args).path, /market_cap_min=9007199254740993\.0001/);
  for (const overrides of [{ market_cap_max: '9007199254740993.0000' }, { pe_max: '-12.01' }, { market_cap_min: -1 }, { price_filter: 'INVALID' }])
    assert.throws(() => build(rank, { ...args, ...overrides }), /INVALID_PARAMETER/);
});

test('ranked rows preserve provider text, exact numeric tokens, row order and opaque cursors', () => {
  const tool = 'rest_rank_top_movers';
  const example = { code: 'US.AAPL', name: 'Example', cur_price: '100.0100', change_ratio: '3.00', change_amount: '3.01',
    turnover: '19809.000', volume: '9007199254740993', turnover_ratio: '0.000', pe_ttm: 111, amplitude: 222 };
  function sample(items, flag = 'b/2') {
    return JSON.stringify({ ret_code: 0, data: { items }, pagination: { completed: false, page_flag: flag, total: 20 } })
      .replaceAll('"pe_ttm":111', '"pe_ttm":9007199254740993.0001').replaceAll('"amplitude":222', '"amplitude":-2.000e-1');
  }
  const args = { market: 'US', page_flag: 'a/1', page_size: 2 };
  const result = project(tool, args, sample([example, { ...example, code: 'US.MSFT' }]));
  assert.deepEqual(result.rows.map(row => row.code), ['US.AAPL', 'US.MSFT']);
  assert.deepEqual(result.rows[0], { ...example, pe_ttm: '9007199254740993.0001', amplitude: '-2.000e-1' });
  assert.deepEqual(result.pagination, { completed: false, next_cursor: 'b/2', total: 20 });
  assert.throws(() => project(tool, args, sample([{ ...example, code: 'HK.00700' }])), /SECURITY_MISMATCH/);
  assert.throws(() => project(tool, args, sample([example], 'a/1')), /INVALID_PAGE/);
  assert.throws(() => project(tool, args, sample([{ ...example, pe_ttm: 'example' }])), /INVALID_PAGE/);
  assert.throws(() => project(tool, args, sample([example, example, example])), /INVALID_PAGE/);
});

test('Hong Kong state-owned dividend ranking requires a Hong Kong result', () => {
  const op = 'rest_rank_high_dividend_soe';
  const row = { code: 'HK.00001', name: 'Fixture', industry: 'Example', cur_price: '11.20', change_ratio: '0.0',
    market_cap: 1, pe_ttm: 2, pb: 3, dividend_yield_ttm: 4, change_rate_5d: 5, change_rate_10d: 6,
    change_rate_20d: 7, change_rate_60d: 8, change_rate_120d: 9, change_rate_250d: 10 };
  const page = code => JSON.stringify({ ret_code: 0, data: { items: [{ ...row, code }] },
    pagination: { total: 1, completed: true, page_flag: '' } });
  assert.equal(project(op, {}, page(row.code)).rows[0].change_rate_250d, '10');
  assert.throws(() => project(op, {}, page('US.AAPL')), /SECURITY_MISMATCH/);
});
