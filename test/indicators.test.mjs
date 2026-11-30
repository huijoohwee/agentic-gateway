import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMoomooIndicatorRequest,
  describeMoomooIndicators,
  indicatorRoutes,
  projectMoomooIndicatorResponse,
} from 'agentic-gateway/connectors/moomoo-indicators';
import { buildMoomooMarketRequest, projectMoomooMarketResponse } from 'agentic-gateway/connectors/moomoo-market-rest';

const wire = value => JSON.stringify(value);
const page = (tool, inputs, value) => projectMoomooIndicatorResponse(tool, inputs, wire(value));
const backtest = 'rest_indicator_backtest';
const polarity = 'rest_indicator_polarity';
const backtestData = {
  occurs_total: 12, occurs_up: 7, occurs_down: 4,
  probability_up: '58.333333333333333333', probability_down: '33.333333333333333333',
  avg_change_pct: '1.234567890123456789', max_up_pct: '9.876543210987654321', max_down_pct: '-4.321098765432109876',
};
const indicatorItem = (indicator_id, values = ['1.25']) => ({
  indicator_id, indicator_name: 'RSI', polarity: 'OVER_SOLD', values,
});
const polarityData = {
  overall_score: '-12.34567890123456789', update_time: 1799999999000,
  items: [indicatorItem(1), indicatorItem(2, ['-0.000000000000000000123456789', '2.5'])],
};

test('indicator routes and requests preserve documented string enums and defaults', () => {
  assert.deepEqual(indicatorRoutes, {
    rest_indicator_backtest: 'GET /api/v1.0/quote/{symbol}/indicator-backtest',
    rest_indicator_polarity: 'GET /api/v1.0/quote/{symbol}/indicator-polarity',
  });
  assert.deepEqual(buildMoomooIndicatorRequest(backtest, {
    symbol: 'US.AAPL', indicator_id: 1, polarity: 'OVER_SOLD', period: 'DAY_1',
  }), {
    method: 'GET', path: '/api/v1.0/quote/US.AAPL/indicator-backtest?indicator_id=1&polarity=OVER_SOLD&period=DAY_1',
  });
  assert.deepEqual(buildMoomooIndicatorRequest(backtest, { symbol: 'HK.00700', indicator_id: 15 }), {
    method: 'GET', path: '/api/v1.0/quote/HK.00700/indicator-backtest?indicator_id=15',
  });
  assert.deepEqual(buildMoomooIndicatorRequest(polarity, { symbol: 'US.TSLA', period: 'MINUTE_1' }), {
    method: 'GET', path: '/api/v1.0/quote/US.TSLA/indicator-polarity?period=MINUTE_1',
  });
  assert.deepEqual(buildMoomooIndicatorRequest(polarity, { symbol: 'US.TSLA' }), {
    method: 'GET', path: '/api/v1.0/quote/US.TSLA/indicator-polarity',
  });
});

test('indicator requests reject unknown, malformed, numeric-enum and unbounded inputs', () => {
  for (const inputs of [
    {}, { symbol: 'US.AAPL' }, { symbol: 'us.AAPL', indicator_id: 1 }, { symbol: 'US.AAPL', indicator_id: 0 },
    { symbol: 'US.AAPL', indicator_id: 16 }, { symbol: 'US.AAPL', indicator_id: 1.5 },
    { symbol: 'US.AAPL', indicator_id: '1' }, { symbol: 'US.AAPL', indicator_id: 1, polarity: 1 },
    { symbol: 'US.AAPL', indicator_id: 1, polarity: 'HOT' }, { symbol: 'US.AAPL', indicator_id: 1, period: 1 },
    { symbol: 'US.AAPL', indicator_id: 1, period: 'DAY' }, { symbol: 'US.AAPL', indicator_id: 1, extra: true },
  ]) assert.throws(() => buildMoomooIndicatorRequest(backtest, inputs), /INVALID_PARAMETER/);
  for (const inputs of [
    {}, { symbol: 'US.AAPL', period: 1 }, { symbol: 'US.AAPL', period: 'DAY' },
    { symbol: 'US.AAPL', polarity: 'OVER_SOLD' }, { symbol: 'US.AAPL', extra: true },
  ]) assert.throws(() => buildMoomooIndicatorRequest(polarity, inputs), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooIndicatorRequest('toString', {}), /UNSUPPORTED/);
  assert.throws(() => describeMoomooIndicators('toString'), /UNSUPPORTED/);
});

test('backtest preserves counts, effective selectors and exact decimal number tokens', () => {
  const raw = wire({ ret_code: 0, data: {
    ...backtestData, probability_up: 'upToken', avg_change_pct: 'changeToken',
  } }).replace('"upToken"', '58.333333333333333333').replace('"changeToken"', '1.234567890123456789');
  assert.deepEqual(projectMoomooIndicatorResponse(backtest, { symbol: 'US.AAPL', indicator_id: 1 }, raw).rows, [{
    symbol: 'US.AAPL', indicator_id: 1, polarity: 'OVER_SOLD', period: 'DAY_1', ...backtestData,
  }]);
  const explicit = page(backtest, { symbol: 'HK.00700', indicator_id: 15, polarity: 'SEVERELY_OVER_BOUGHT', period: 'HOUR_1' },
    { ret_code: 0, data: backtestData }).rows[0];
  assert.equal(explicit.polarity, 'SEVERELY_OVER_BOUGHT');
  assert.equal(explicit.period, 'HOUR_1');
  assert.equal(explicit.symbol, 'HK.00700');
});

test('backtest refuses inconsistent counts, invalid probabilities and incomplete pages', () => {
  for (const data of [
    { ...backtestData, occurs_total: -1 }, { ...backtestData, occurs_up: 1.5 },
    { ...backtestData, occurs_total: '12' }, { ...backtestData, occurs_up: 9 },
    { ...backtestData, occurs_up: Number.MAX_SAFE_INTEGER, occurs_total: Number.MAX_SAFE_INTEGER },
    { ...backtestData, probability_up: '100.0001' },
    { ...backtestData, probability_down: '-0.1' }, { ...backtestData, avg_change_pct: 'NaN' },
  ]) assert.throws(() => page(backtest, { symbol: 'US.AAPL', indicator_id: 1 }, { ret_code: 0, data }), /INVALID_PAGE|PRECISION_UNKNOWN/);
  assert.throws(() => page(backtest, { symbol: 'US.AAPL', indicator_id: 1 },
    { ret_code: 0, data: backtestData, pagination: { has_more: true } }), /INCOMPLETE_PAGE/);
});

test('polarity preserves aggregate fields, unique indicators and exact decimal value arrays', () => {
  const raw = wire({ ret_code: 0, data: {
    ...polarityData, overall_score: 'scoreToken',
    items: [indicatorItem(1, ['valueToken']), indicatorItem(2)],
  } }).replace('"scoreToken"', '9007199254740993.123456789012345678')
    .replace('"valueToken"', '-0.000000000000000000123456789');
  assert.deepEqual(projectMoomooIndicatorResponse(polarity, { symbol: 'US.AAPL' }, raw).rows, [{
    symbol: 'US.AAPL', period: 'DAY_1', overall_score: '9007199254740993.123456789012345678',
    update_time: 1799999999000,
    items: [indicatorItem(1, ['-0.000000000000000000123456789']), indicatorItem(2)],
  }]);
  const explicit = page(polarity, { symbol: 'HK.00700', period: 'HOUR_1' }, { ret_code: 0, data: polarityData }).rows[0];
  assert.equal(explicit.symbol, 'HK.00700');
  assert.equal(explicit.period, 'HOUR_1');
});

test('polarity enforces local item and value bounds, unique IDs and documented field shapes', () => {
  const inputs = { symbol: 'US.AAPL' };
  assert.deepEqual(page(polarity, inputs, { ret_code: 0, data: { ...polarityData, items: [] } }).rows[0].items, []);
  assert.equal(page(polarity, inputs, { ret_code: 0, data: {
    ...polarityData, items: Array.from({ length: 15 }, (_, index) => indicatorItem(index + 1)),
  } }).rows[0].items.length, 15);
  for (const data of [
    { ...polarityData, update_time: -1 }, { ...polarityData, update_time: 1.5 },
    { ...polarityData, items: Array.from({ length: 16 }, (_, index) => indicatorItem(index + 1)) },
    { ...polarityData, items: [indicatorItem(1), indicatorItem(1)] },
    { ...polarityData, items: [indicatorItem(0)] }, { ...polarityData, items: [indicatorItem(16)] },
    { ...polarityData, items: [{ ...indicatorItem(1), indicator_name: '' }] },
    { ...polarityData, items: [{ ...indicatorItem(1), polarity: 'HOT' }] },
    { ...polarityData, items: [indicatorItem(1, Array(601).fill('1'))] },
    { ...polarityData, items: [indicatorItem(1, ['NaN'])] },
  ]) assert.throws(() => page(polarity, inputs, { ret_code: 0, data }), /INVALID_PAGE|PRECISION_UNKNOWN/);
});

test('indicator provider errors map to typed refusals and malformed wires fail closed', () => {
  const cases = new Map([
    [-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-8, 'UNSUPPORTED'],
    [-9, 'PERMISSION_DENIED'], [-10, 'NO_DATA'], [-11, 'RATE_LIMITED'], [-2, 'PROVIDER_ERROR'],
  ]);
  for (const [ret_code, code] of cases) {
    assert.throws(() => page(backtest, { symbol: 'US.AAPL', indicator_id: 1 }, { ret_code }), error => error.code === code);
    assert.throws(() => page(polarity, { symbol: 'US.AAPL' }, { ret_code }), error => error.code === code);
  }
  assert.throws(() => projectMoomooIndicatorResponse(backtest, { symbol: 'US.AAPL', indicator_id: 1 }, '{'), /INVALID_WIRE/);
  assert.throws(() => page(polarity, { symbol: 'US.AAPL' }, { ret_code: '0' }), /INVALID_PAGE/);
});

test('indicator descriptors expose immutable saved-result contracts', () => {
  const backtestShape = describeMoomooIndicators(backtest);
  assert.deepEqual(backtestShape.rows_path, ['data']);
  assert.equal(backtestShape.single_row, true);
  assert.deepEqual(backtestShape.params.indicator_id.integer, [1, 15]);
  assert.deepEqual(backtestShape.params.period.enum, ['DAY_1', 'HOUR_1', 'MINUTE_1']);
  assert.deepEqual(backtestShape.decimal_text, ['probability_up', 'probability_down', 'avg_change_pct', 'max_up_pct', 'max_down_pct']);
  const polarityShape = describeMoomooIndicators(polarity);
  assert.deepEqual(polarityShape.nested.items.decimal_arrays, ['values']);
  assert.equal(polarityShape.nested.items.series_limit, 15);
  assert.equal(polarityShape.nested.items.value_limit, 600);
  for (const tool of [backtest, polarity]) {
    const shape = describeMoomooIndicators(tool);
    shape.fields.symbol.path.push('caller_mutation');
    assert.deepEqual(describeMoomooIndicators(tool).fields.symbol.path, ['symbol']);
  }
});

test('market REST dispatch uses the reviewed indicator readers', () => {
  assert.deepEqual(buildMoomooMarketRequest(backtest, { symbol: 'US.AAPL', indicator_id: 1 }),
    buildMoomooIndicatorRequest(backtest, { symbol: 'US.AAPL', indicator_id: 1 }));
  assert.deepEqual(projectMoomooMarketResponse(polarity, { symbol: 'US.AAPL' }, wire({ ret_code: 0, data: polarityData })),
    projectMoomooIndicatorResponse(polarity, { symbol: 'US.AAPL' }, wire({ ret_code: 0, data: polarityData })));
});
