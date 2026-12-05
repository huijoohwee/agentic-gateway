import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMoomooMarketRequest as build, projectMoomooMarketResponse as project, marketRestRoutes, describeMoomooCompany,
  describeMoomooOwnerPlate, describeMoomooResearch, buildMoomooHistoryArguments, describeMoomooHistory } from 'agentic-gateway/connectors/moomoo-market-rest';
import { publicRoutes } from 'agentic-gateway/connectors/moomoo-coverage';
import catalog from 'agentic-gateway/connectors/moomoo-catalog.json' with { type: 'json' };
import * as marketFacade from 'agentic-gateway/connectors/moomoo-market-rest';

const symbol = 'HK.00700';
const wire = data => JSON.stringify({ ret_code: 0, data });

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
