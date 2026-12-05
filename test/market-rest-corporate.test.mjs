import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMoomooMarketRequest as build, projectMoomooMarketResponse as project, marketRestRoutes, describeMoomooCompany,
  describeMoomooOwnerPlate, describeMoomooResearch, buildMoomooHistoryArguments, describeMoomooHistory } from 'agentic-gateway/connectors/moomoo-market-rest';
import { publicRoutes } from 'agentic-gateway/connectors/moomoo-coverage';
import catalog from 'agentic-gateway/connectors/moomoo-catalog.json' with { type: 'json' };
import * as marketFacade from 'agentic-gateway/connectors/moomoo-market-rest';

const symbol = 'HK.00700';
const wire = data => JSON.stringify({ ret_code: 0, data });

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
