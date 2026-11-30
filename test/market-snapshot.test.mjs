import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMoomooMarketSnapshotArguments,
  buildMoomooMarketSnapshotRequest,
  describeMoomooMarketSnapshot,
  marketSnapshotRoutes,
  projectMoomooMarketSnapshotResponse,
} from 'agentic-gateway/connectors/moomoo-market-snapshot';
import { buildMoomooMarketRequest, marketRestRoutes, projectMoomooMarketResponse } from 'agentic-gateway/connectors/moomoo-market-rest';

const tool = 'quote_market_snapshot';
const wire = value => JSON.stringify(value);
const row = (overrides = {}) => ({
  code: 'HK.00700', name: 'TENCENT', update_time: 1799999999000, data_date: '2026-11-30',
  last_price: '484.125', open_price: '483.5', high_price: '485.25', low_price: '483',
  prev_close_price: '481.6', volume: '1355500', turnover: '656062000.123456789012345678',
  suspension: false, ...overrides,
});
const response = (rows = [row()]) => ({ ret_code: 0, data: { snapshot_list: rows } });
const page = (inputs, value) => projectMoomooMarketSnapshotResponse(tool, inputs, wire(value));

test('snapshot route and REST/MCP arguments preserve the reviewed code_list contract', () => {
  assert.deepEqual(marketSnapshotRoutes, { quote_market_snapshot: 'POST /api/v1.0/quote/snapshot' });
  assert.equal(marketRestRoutes[tool], marketSnapshotRoutes[tool]);
  const inputs = { code_list: ['HK.00700', 'US.AAPL', 'BMD.FCPOmain'] };
  assert.deepEqual(buildMoomooMarketSnapshotArguments(tool, inputs), inputs);
  assert.deepEqual(buildMoomooMarketSnapshotRequest(tool, inputs), {
    method: 'POST', path: '/api/v1.0/quote/snapshot', body: inputs,
  });
  assert.deepEqual(buildMoomooMarketRequest(tool, inputs), buildMoomooMarketSnapshotRequest(tool, inputs));
});

test('snapshot accepts one and 400 unique symbols and refuses 401, duplicates and malformed inputs', () => {
  const codes = count => Array.from({ length: count }, (_, index) => `US.AAPL${index}`);
  assert.deepEqual(buildMoomooMarketSnapshotRequest(tool, { code_list: ['US.AAPL'] }).body.code_list, ['US.AAPL']);
  assert.equal(buildMoomooMarketSnapshotRequest(tool, { code_list: codes(400) }).body.code_list.length, 400);
  for (const inputs of [
    {}, { code_list: [] }, { code_list: codes(401) }, { code_list: ['US.AAPL', 'US.AAPL'] },
    { code_list: ['us.AAPL'] }, { code_list: ['../US.AAPL'] }, { code_list: ['A'.repeat(33) + '.X'] },
    { code_list: ['US.AAPL'], extra: true }, { code_list: 'US.AAPL' },
  ]) assert.throws(() => buildMoomooMarketSnapshotRequest(tool, inputs), /INVALID_PARAMETER/);
  assert.throws(() => buildMoomooMarketSnapshotArguments('toString', { code_list: ['US.AAPL'] }), /UNSUPPORTED/);
});

test('snapshot preserves every documented field family with exact decimal and integer text', () => {
  const shape = describeMoomooMarketSnapshot();
  const fixture = row();
  for (const key of shape.decimal_text) fixture[key] = '123.4500';
  for (const key of shape.integer_text) fixture[key] = '9007199254740993';
  for (const key of shape.integers) fixture[key] = 123;
  for (const key of shape.booleans) fixture[key] = true;
  for (const key of ['sc_name', 'tc_name', 'sec_status', 'dark_status', 'option_type', 'option_area_type', 'trust_assetClass'])
    fixture[key] = key + '-text';
  fixture.future_ex_data = { last_settle_price: '4537.000000000000000001', position: '9007199254740993', position_change: '-2' };
  fixture.event_contract_ex_data = {
    settle_result: 1, settle_value: '9.000000000000000001', settle_time: 1799999999,
    open_interest: '9007199254740993', liquidity: '12',
  };
  const result = page({ code_list: ['HK.00700'] }, response([fixture])).rows[0];
  assert.equal(result.symbol, 'HK.00700');
  assert.equal(result.data_date, '2026-11-30');
  assert.equal(result.sc_name, 'sc_name-text');
  for (const key of shape.decimal_text) assert.equal(result[key], fixture[key], key);
  for (const key of shape.integer_text) assert.equal(result[key], fixture[key], key);
  for (const key of shape.integers) assert.equal(result[key], fixture[key], key);
  for (const key of shape.booleans) assert.equal(result[key], fixture[key], key);
  assert.deepEqual(result.future_ex_data, fixture.future_ex_data);
  assert.deepEqual(result.event_contract_ex_data, fixture.event_contract_ex_data);
  assert.equal(result.future_last_settle_price, '123.4500');
  assert.equal(result.future_position, '9007199254740993');
  assert.equal(result.future_position_change, '9007199254740993');
});

test('snapshot preserves exact JSON number tokens beyond floating-point precision', () => {
  const raw = wire(response([row({ last_price: 'lastToken', volume: 'volumeToken', turnover: 'turnoverToken' })]))
    .replace('"lastToken"', '484.000000000000000001')
    .replace('"volumeToken"', '9007199254740993')
    .replace('"turnoverToken"', '656062000.123456789012345678');
  const result = projectMoomooMarketSnapshotResponse(tool, { code_list: ['HK.00700'] }, raw).rows[0];
  assert.equal(result.last_price, '484.000000000000000001');
  assert.equal(result.volume, '9007199254740993');
  assert.equal(result.turnover, '656062000.123456789012345678');
});

test('snapshot permits empty and documented partial results without synthesizing missing symbols', () => {
  assert.deepEqual(page({ code_list: ['HK.00700', 'US.AAPL'] }, response([])).rows, []);
  const result = page({ code_list: ['HK.00700', 'US.AAPL', 'BMD.FCPOmain'] }, response([row()]));
  assert.deepEqual(result.rows.map(item => item.code), ['HK.00700']);
  const codes = Array.from({ length: 400 }, (_, index) => `US.AAPL${index}`);
  const rows = codes.map(code => row({ code }));
  assert.equal(page({ code_list: codes }, response(rows)).rows.length, 400);
  assert.throws(() => page({ code_list: codes }, response([...rows, row({ code: 'US.EXTRA' })])), /INVALID_PAGE/);
});

test('snapshot rejects duplicate, unrequested, malformed and oversized rows', () => {
  for (const value of [
    response([row(), row()]),
    response([row({ code: 'US.AAPL' })]),
    response([row({ code: 'us.AAPL' })]),
    response([row({ data_date: '2026-02-29' })]),
    response([row({ volume: '-1' })]),
    response([row({ last_price: 'NaN' })]),
    response([row({ suspension: 0 })]),
    response([row({ future_ex_data: { last_settle_price: '1', position: '2' } })]),
    response([row({ event_contract_ex_data: { settle_result: 1, settle_value: '2', settle_time: 3, open_interest: '4' } })]),
    { ret_code: 0, data: { snapshot_list: null } },
    { ret_code: '0', data: { snapshot_list: [] } },
  ]) assert.throws(() => page({ code_list: ['HK.00700'] }, value), /INVALID_PAGE|PRECISION_UNKNOWN|SECURITY_MISMATCH/);
  const missing = row();
  delete missing.last_price;
  assert.throws(() => page({ code_list: ['HK.00700'] }, response([missing])), /INVALID_PAGE/);
  const unsafeTime = wire(response([row({ update_time: 'timeToken' })])).replace('"timeToken"', '9007199254740993');
  assert.throws(() => projectMoomooMarketSnapshotResponse(tool, { code_list: ['HK.00700'] }, unsafeTime), /PRECISION_UNKNOWN/);
});

test('snapshot maps documented provider failures and rejects malformed or incomplete wires', () => {
  for (const [retCode, code] of [[-3, 'INVALID_PARAMETER'], [-7, 'INVALID_SYMBOL'], [-4, 'PROVIDER_ERROR'], [-6, 'PROVIDER_ERROR'], [7, 'PROVIDER_ERROR']])
    assert.throws(() => page({ code_list: ['HK.00700'] }, { ret_code: retCode }), error => error.code === code);
  assert.throws(() => projectMoomooMarketSnapshotResponse(tool, { code_list: ['HK.00700'] }, '{'), /INVALID_WIRE/);
  assert.throws(() => page({ code_list: ['HK.00700'] }, { ...response(), pagination: { has_more: true } }), /INCOMPLETE_PAGE/);
});

test('snapshot descriptor exposes immutable saved-row and nested contracts', () => {
  const shape = describeMoomooMarketSnapshot();
  assert.deepEqual(shape.rows_path, ['snapshot_list']);
  assert.deepEqual(shape.params.code_list.string_array, { min: 1, max: 400 });
  assert.equal(shape.series_limit, 400);
  assert.ok(shape.decimal_text.includes('last_price'));
  assert.ok(shape.decimal_text.includes('close_price_3year'));
  assert.ok(shape.integer_text.includes('volume'));
  assert.deepEqual(shape.nested.future_ex_data.integer_text, ['position', 'position_change']);
  assert.deepEqual(shape.nested.event_contract_ex_data.decimal_text, ['settle_value']);
  shape.fields.code.path.push('caller_mutation');
  shape.nested.future_ex_data.fields.position.path.push('caller_mutation');
  assert.deepEqual(describeMoomooMarketSnapshot().fields.code.path, ['code']);
  assert.deepEqual(describeMoomooMarketSnapshot().nested.future_ex_data.fields.position.path, ['position']);
});

test('market REST facade dispatches snapshot requests and projections to the reviewed reader', () => {
  const inputs = { code_list: ['HK.00700'] };
  const body = response([row({ future_ex_data: { last_settle_price: '1', position: '2', position_change: '0' } })]);
  assert.deepEqual(buildMoomooMarketRequest(tool, inputs), buildMoomooMarketSnapshotRequest(tool, inputs));
  assert.deepEqual(projectMoomooMarketResponse(tool, inputs, wire(body)), projectMoomooMarketSnapshotResponse(tool, inputs, wire(body)));
});
