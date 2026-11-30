import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMoomooRtDataArguments,
  buildMoomooRtDataRequest,
  describeMoomooRtData,
  projectMoomooRtDataResponse,
  rtDataRoutes,
} from 'agentic-gateway/connectors/moomoo-rt-data';
import { buildMoomooMarketRequest, marketRestRoutes, projectMoomooMarketResponse } from 'agentic-gateway/connectors/moomoo-market-rest';

const tool = 'quote_rt_data';
const wire = value => JSON.stringify(value);
const page = (inputs, value) => projectMoomooRtDataResponse(tool, inputs, wire(value));
const point = (time = 1799999999000, volume = 1355500) => ({
  time, open: '484.000000000000000001', high: 485.25, low: 483.5, cur_price: 484.125,
  volume, turnover: '656062000.123456789012345678',
});
const section = (tradeSection = 'MORNING', points = [point()]) => ({
  code: 'HK.00700', name: 'TENCENT', sc_name: '腾讯控股', tc_name: '騰訊控股',
  trade_section: tradeSection, last_close: 481.6, point_list: points,
});
const response = (sections = [section()], volumePrecision = 0) => ({
  ret_code: 0, data: { section_list: sections, volume_precision: volumePrecision },
});

test('rt-data route and REST requests preserve the documented session selectors and default', () => {
  assert.deepEqual(rtDataRoutes, { quote_rt_data: 'GET /api/v1.0/quote/{symbol}/rt-data' });
  assert.equal(marketRestRoutes[tool], rtDataRoutes[tool]);
  assert.deepEqual(buildMoomooRtDataRequest(tool, { symbol: 'US.AAPL' }), {
    method: 'GET', path: '/api/v1.0/quote/US.AAPL/rt-data',
  });
  assert.deepEqual(buildMoomooRtDataRequest(tool, { symbol: 'HK.00700', request_section: 'FULL' }), {
    method: 'GET', path: '/api/v1.0/quote/HK.00700/rt-data?request_section=FULL',
  });
  for (const requestSection of ['NORMAL', 'FULL', 'PREMARKET', 'AFTERHOURS', 'HK_DARK', 'OVERNIGHT'])
    assert.deepEqual(buildMoomooRtDataRequest(tool, { symbol: 'US.AAPL', request_section: requestSection }), {
      method: 'GET', path: `/api/v1.0/quote/US.AAPL/rt-data?request_section=${requestSection}`,
    });
});

test('rt-data MCP arguments omit the default selector but retain an explicit selector', () => {
  assert.deepEqual(buildMoomooRtDataArguments(tool, { symbol: 'US.AAPL' }), { symbol: 'US.AAPL' });
  assert.deepEqual(buildMoomooRtDataArguments(tool, { symbol: 'US.AAPL', request_section: 'NORMAL' }), {
    symbol: 'US.AAPL', request_section: 'NORMAL',
  });
  assert.deepEqual(buildMoomooRtDataArguments(tool, { symbol: 'US.AAPL', request_section: 'PREMARKET' }), {
    symbol: 'US.AAPL', request_section: 'PREMARKET',
  });
});

test('rt-data refuses malformed symbols, selectors, unknown tools and extra inputs', () => {
  for (const inputs of [
    {}, { symbol: 'us.AAPL' }, { symbol: '../US.AAPL' }, { symbol: 'A'.repeat(33) + '.X' },
    { symbol: 'US.AAPL', request_section: 'DAY' }, { symbol: 'US.AAPL', request_section: 1 },
    { symbol: 'US.AAPL', extra: true },
  ]) assert.throws(() => buildMoomooRtDataRequest(tool, inputs), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooRtDataRequest('toString', { symbol: 'US.AAPL' }), /UNSUPPORTED/);
  assert.throws(() => buildMoomooRtDataArguments('toString', { symbol: 'US.AAPL' }), /UNSUPPORTED/);
});

test('rt-data preserves session sections, empty sections, optional translations and exact decimals', () => {
  const body = response();
  body.data.section_list[0].last_close = 'lastCloseToken';
  const raw = wire(body).replace('"lastCloseToken"', '481.600000000000000001');
  const result = projectMoomooRtDataResponse(tool, { symbol: 'HK.00700' }, raw);
  assert.deepEqual(result.rows, [{
    symbol: 'HK.00700', request_section: 'NORMAL', code: 'HK.00700', name: 'TENCENT',
    sc_name: '腾讯控股', tc_name: '騰訊控股', trade_section: 'MORNING',
    last_close: '481.600000000000000001',
    point_list: [{
      time: 1799999999000, open: '484.000000000000000001', high: '485.25', low: '483.5',
      cur_price: '484.125', raw_volume: 1355500, volume: '1355500',
      turnover: '656062000.123456789012345678',
    }],
    volume_precision: 0,
  }]);
  const explicit = page({ symbol: 'HK.00700', request_section: 'AFTERHOURS' }, response([section('AFTERNOON', [])])).rows[0];
  assert.equal(explicit.request_section, 'AFTERHOURS');
  assert.deepEqual(explicit.point_list, []);
  assert.deepEqual(page({ symbol: 'HK.00700' }, response([])).rows, []);
  const { sc_name, tc_name, ...minimal } = section();
  assert.deepEqual(page({ symbol: 'HK.00700' }, response([minimal])).rows[0], {
    symbol: 'HK.00700', request_section: 'NORMAL', code: 'HK.00700', name: 'TENCENT',
    trade_section: 'MORNING', last_close: '481.6', point_list: [{
      time: 1799999999000, open: '484.000000000000000001', high: '485.25', low: '483.5',
      cur_price: '484.125', raw_volume: 1355500, volume: '1355500', turnover: '656062000.123456789012345678',
    }], volume_precision: 0,
  });
});

test('rt-data preserves raw integer volume and computes exact scaled volume without floating point', () => {
  const result = page({ symbol: 'HK.00700' }, response([section('MORNING', [point(1, 1355500), point(2, 1)])], 2));
  assert.deepEqual(result.rows[0].point_list.map(item => [item.raw_volume, item.volume]), [
    [1355500, '13555.00'], [1, '0.01'],
  ]);
  assert.equal(result.rows[0].volume_precision, 2);
  const maxSafe = page({ symbol: 'HK.00700' }, response([section('MORNING', [point(1, Number.MAX_SAFE_INTEGER)])], 3));
  assert.equal(maxSafe.rows[0].point_list[0].volume, '9007199254740.991');
});

test('rt-data enforces local section, point, total-point and uniqueness bounds', () => {
  const sessionNames = ['AUCTION', 'MORNING', 'AFTERNOON', 'NIGHT', 'US_PREMARKET', 'US_AFTERHOURS', 'HK_DARK',
    'FUT_PART1', 'FUT_PART2', 'STIB_AFTERHOURS', 'US_OVERNIGHT', 'US_REGULAR', 'DEFAULT', 'REGULAR',
    'US_INDEX_OPT_REGULAR', 'US_INDEX_OPT_GLOBAL', 'US_INDEX_OPT_CURB', 'JP_INDEX_OPT_NIGHT', 'JP_INDEX_OPT_REGULAR'];
  assert.equal(page({ symbol: 'HK.00700' }, response(sessionNames.map(value => section(value, [])))).rows.length, 19);
  assert.throws(() => page({ symbol: 'HK.00700' }, response([...sessionNames.map(value => section(value, [])), section('MORNING', [])])), /INVALID_PAGE/);
  const points = count => Array.from({ length: count }, (_, index) => point(index + 1));
  assert.equal(page({ symbol: 'HK.00700' }, response([section('MORNING', points(5000))])).rows[0].point_list.length, 5000);
  assert.throws(() => page({ symbol: 'HK.00700' }, response([section('MORNING', points(5001))])), /INVALID_PAGE/);
  const sessions = ['MORNING', 'AFTERNOON', 'NIGHT', 'AUCTION'];
  assert.equal(page({ symbol: 'HK.00700' }, response(sessions.slice(0, 3).map((value, index) =>
    section(value, points(4000).map(item => ({ ...item, time: item.time + index * 10000 })))))).rows.reduce((sum, row) => sum + row.point_list.length, 0), 12000);
  assert.throws(() => page({ symbol: 'HK.00700' }, response(sessions.map((value, index) =>
    section(value, points(3001).map(item => ({ ...item, time: item.time + index * 10000 })))))), /INVALID_PAGE/);
  assert.throws(() => page({ symbol: 'HK.00700' }, response([section(), section()])), /INVALID_PAGE/);
  assert.throws(() => page({ symbol: 'HK.00700' }, response([section('MORNING', [point(1), point(1)])])), /INVALID_PAGE/);
});

test('rt-data rejects inconsistent symbols, invalid precision and malformed section or point shapes', () => {
  for (const value of [
    response([{ ...section(), code: 'US.AAPL' }]),
    response([{ ...section(), trade_section: 'HOT' }]),
    response([{ ...section(), name: null }]),
    response([{ ...section(), point_list: null }]),
    response([section('MORNING', [{ ...point(), time: -1 }])]),
    response([section('MORNING', [{ ...point(), time: 1.5 }])]),
    response([section('MORNING', [{ ...point(), volume: -1 }])]),
    response([section('MORNING', [{ ...point(), cur_price: 'NaN' }])]),
    response([section()], -1), response([section()], 19),
    { ret_code: 0, data: { section_list: null, volume_precision: 0 } },
  ]) assert.throws(() => page({ symbol: 'HK.00700' }, value), /INVALID_PAGE|PRECISION_UNKNOWN|SECURITY_MISMATCH/);
  assert.throws(() => page({ symbol: 'HK.00700' }, { ret_code: '0', data: { section_list: [], volume_precision: 0 } }), /INVALID_PAGE/);
});

test('rt-data maps provider failures to typed refusals and fails closed on malformed or incomplete wires', () => {
  for (const [retCode, code] of [[-3, 'INVALID_PARAMETER'], [-4, 'PROVIDER_ERROR'], [-5, 'PROVIDER_ERROR'], [-6, 'PROVIDER_ERROR'], [7, 'PROVIDER_ERROR']])
    assert.throws(() => page({ symbol: 'HK.00700' }, { ret_code: retCode }), error => error.code === code);
  assert.throws(() => projectMoomooRtDataResponse(tool, { symbol: 'HK.00700' }, '{'), /INVALID_WIRE/);
  assert.throws(() => page({ symbol: 'HK.00700' }, { ...response(), pagination: { has_more: true } }), /INCOMPLETE_PAGE/);
});

test('rt-data descriptors expose immutable saved-result and nested point contracts', () => {
  const shape = describeMoomooRtData();
  assert.deepEqual(shape.rows_path, ['data', 'section_list']);
  assert.deepEqual(shape.params.request_section.enum, ['NORMAL', 'FULL', 'PREMARKET', 'AFTERHOURS', 'HK_DARK', 'OVERNIGHT']);
  assert.deepEqual(shape.optional, ['sc_name', 'tc_name']);
  assert.deepEqual(shape.decimal_text, ['last_close']);
  assert.deepEqual(shape.integers, ['volume_precision']);
  assert.equal(shape.series_limit, 24);
  assert.equal(shape.nested.point_list.series_limit, 5000);
  assert.deepEqual(shape.nested.point_list.integers, ['time', 'raw_volume']);
  assert.deepEqual(shape.nested.point_list.decimal_text, ['open', 'high', 'low', 'cur_price', 'volume', 'turnover']);
  shape.fields.symbol.path.push('caller_mutation');
  shape.nested.point_list.fields.time.path.push('caller_mutation');
  assert.deepEqual(describeMoomooRtData().fields.symbol.path, ['symbol']);
  assert.deepEqual(describeMoomooRtData().nested.point_list.fields.time.path, ['time']);
});

test('market REST facade dispatches rt-data requests and projections to the reviewed reader', () => {
  const inputs = { symbol: 'US.AAPL', request_section: 'OVERNIGHT' };
  assert.deepEqual(buildMoomooMarketRequest(tool, inputs), buildMoomooRtDataRequest(tool, inputs));
  const body = response([{ ...section(), code: 'US.AAPL', trade_section: 'US_OVERNIGHT' }]);
  assert.deepEqual(projectMoomooMarketResponse(tool, inputs, wire(body)), projectMoomooRtDataResponse(tool, inputs, wire(body)));
});
