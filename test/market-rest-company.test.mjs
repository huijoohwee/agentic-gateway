import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMoomooMarketRequest as build, projectMoomooMarketResponse as project, marketRestRoutes, describeMoomooCompany,
  describeMoomooOwnerPlate, describeMoomooResearch, buildMoomooHistoryArguments, describeMoomooHistory } from 'agentic-gateway/connectors/moomoo-market-rest';
import { publicRoutes } from 'agentic-gateway/connectors/moomoo-coverage';
import catalog from 'agentic-gateway/connectors/moomoo-catalog.json' with { type: 'json' };
import * as marketFacade from 'agentic-gateway/connectors/moomoo-market-rest';

const symbol = 'HK.00700';
const wire = data => JSON.stringify({ ret_code: 0, data });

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
