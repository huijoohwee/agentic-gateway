import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMoomooMarketRequest as build, projectMoomooMarketResponse as project, marketRestRoutes, describeMoomooCompany,
  describeMoomooOwnerPlate, describeMoomooResearch, buildMoomooHistoryArguments, describeMoomooHistory } from 'agentic-gateway/connectors/moomoo-market-rest';
import { publicRoutes } from 'agentic-gateway/connectors/moomoo-coverage';
import catalog from 'agentic-gateway/connectors/moomoo-catalog.json' with { type: 'json' };
import * as marketFacade from 'agentic-gateway/connectors/moomoo-market-rest';

const symbol = 'HK.00700';
const wire = data => JSON.stringify({ ret_code: 0, data });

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
