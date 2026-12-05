import { check, integer, marketDate, only, root } from './moomoo-rest-wire.mjs';
import { capitalFlowRoutes, flowRequest } from './moomoo-capital-flow.mjs';
import { analystConsensusRoutes, consensusRequest } from './moomoo-analyst-consensus.mjs';
import { corporateActionsRoutes, buybacksRequest, splitsRequest } from './moomoo-corporate-actions.mjs';
import { calendarRoutes, calendarRequest } from './moomoo-calendar.mjs';
import { valuationRoutes, valuationRequest } from './moomoo-valuation.mjs';
import { rankRoutes } from './moomoo-rank.mjs';
import { ipoRoutes, ipoRequest } from './moomoo-ipo.mjs';
import { researchRestRoutes } from './moomoo-research.mjs';
import { financialsRoutes, revenueBreakdownRequest, estimateRequest,
  earningsPriceHistoryRequest, earningsPriceMoveRequest } from './moomoo-financials.mjs';
import { arkRestRoutes } from './moomoo-ark.mjs';
import { companyRoutes, ownerPlateRoute, symbol, distinct } from './moomoo-company.mjs';
import { indicatorRoutes } from './moomoo-indicators.mjs';
import { rtDataRoutes } from './moomoo-rt-data.mjs';
import { marketSnapshotRoutes } from './moomoo-market-snapshot.mjs';

export const marketRestRoutes = Object.freeze({
  ...capitalFlowRoutes,
  ...analystConsensusRoutes,
  ...corporateActionsRoutes,
  ...calendarRoutes,
  ...valuationRoutes,
  ...rankRoutes,
  ...ipoRoutes,
  ...researchRestRoutes,
  ...financialsRoutes,
  ...arkRestRoutes,
  ...companyRoutes,
  ...indicatorRoutes,
  ...rtDataRoutes,
  ...marketSnapshotRoutes,
  quote_stock_quote: 'POST ' + root + 'stock-quote',
  quote_order_book: 'POST ' + root + 'order-book',
  quote_rt_ticker: 'GET ' + root + '{symbol}/rt-ticker',
  quote_cur_kline: 'GET ' + root + '{symbol}/cur-kline',
  quote_market_state: 'POST ' + root + 'market-state',
  quote_trading_days: 'GET ' + root + 'trading-days',
  quote_history_kline: 'GET ' + root + '{symbol}/history-kline',
  quote_owner_plate: ownerPlateRoute,
});

const stateFlags = ['is_contain_ba', 'is_contain_overnight', 'is_need_crypto_multi_broker'];
const calendarMarkets = new Set(['HK', 'US', 'SH', 'SZ', 'BJ', 'SG', 'JP', 'KR', 'CA', 'AU', 'JP_FUTURE', 'SG_FUTURE', 'BMD', 'FX']);

export function codeList(inputs, flags, limit) {
  only(inputs, ['symbol', 'symbols', ...flags]);
  check(Object.hasOwn(inputs, 'symbol') !== Object.hasOwn(inputs, 'symbols'));
  const values = Object.hasOwn(inputs, 'symbol') ? [inputs.symbol] : inputs.symbols;
  check(Array.isArray(values) && values.length > 0 && values.length <= 400);
  const codes = Array.from(values, value => symbol(value, limit));
  distinct(codes);
  return codes;
}

export function buildMoomooSessionArguments(tool, inputs) {
  if (tool === 'quote_market_state') {
    const args = { code_list: codeList(inputs, stateFlags, 128) };
    for (const flag of stateFlags) {
      if (!Object.hasOwn(inputs, flag)) continue;
      check(typeof inputs[flag] === 'boolean'); args[flag] = inputs[flag];
    }
    return args;
  }
  check(tool === 'quote_trading_days', 'UNSUPPORTED');
  only(inputs, ['market', 'start', 'end']);
  check(calendarMarkets.has(inputs.market));
  for (const date of [inputs.start, inputs.end]) {
    check(typeof date === 'string'); marketDate(date, 'INVALID_PARAMETER');
  }
  check(inputs.start <= inputs.end);
  return { market: inputs.market, start: inputs.start, end: inputs.end };
}

// Advertised MCP arguments for the capital-flow tools. Reuse the REST flowRequest validation verbatim
// and emit the registered query parameters as a typed object. The MCP directory does not advertise the
// REST-only backward cursor next_time, so it is refused here while remaining valid for the REST request.
const capitalMcpInputs = Object.freeze({
  quote_capital_distribution: Object.freeze(['symbol']),
  quote_capital_flow_history: Object.freeze(['symbol', 'period_type', 'start', 'end', 'count']),
});
export function buildMoomooCapitalFlowArguments(tool, inputs) {
  const allowed = capitalMcpInputs[tool]; check(allowed, 'UNSUPPORTED');
  only(inputs, allowed);
  const request = flowRequest(tool, inputs, capitalFlowRoutes[tool].split(' ')[1], symbol);
  const args = { symbol: inputs.symbol };
  for (const [key, value] of new URLSearchParams(request.path.split('?')[1] ?? '')) {
    args[key] = key === 'count' ? Number(value) : value;
  }
  return args;
}

// Advertised MCP arguments for the analyst-consensus tool. Reuse the REST consensusRequest validation
// verbatim; the aggregate is keyed only by the registered symbol parameter and carries no query cursor.
const consensusMcpInputs = Object.freeze({ quote_research_analyst_consensus: Object.freeze(['symbol']) });
export function buildMoomooAnalystConsensusArguments(tool, inputs) {
  const allowed = consensusMcpInputs[tool]; check(allowed, 'UNSUPPORTED');
  only(inputs, allowed);
  consensusRequest(inputs, analystConsensusRoutes[tool].split(' ')[1], symbol);
  return { symbol: inputs.symbol };
}

const ipoMcpInputs = Object.freeze({
  quote_ipo_list_cn: Object.freeze(['request_type']),
  quote_ipo_list_us: Object.freeze(['request_type']),
  quote_ipo_list_sg: Object.freeze(['request_type']),
  quote_ipo_list_my: Object.freeze(['request_type']),
});
export function buildMoomooIpoArguments(tool, inputs) {
  const allowed = ipoMcpInputs[tool]; check(allowed, 'UNSUPPORTED');
  ipoRequest(tool, inputs, ipoRoutes[tool].split(' ')[1]);
  return Object.hasOwn(inputs, 'request_type') ? { request_type: inputs.request_type } : {};
}

export function describeMoomooHistory() {
  return {
    decimalFields: Object.freeze(['open', 'high', 'low', 'close', 'last_close', 'turnover', 'turnover_rate', 'change_rate', 'pe_ratio', 'settle_price', 'implied_volatility']),
    integerFields: Object.freeze(['time_key', 'volume', 'open_interest', 'time_zone', 'volume_precision', 'next_time']),
  };
}

const corporateMcpInputs = Object.freeze({
  quote_corporate_actions_stock_splits: Object.freeze(['symbol']),
  quote_corporate_actions_buybacks: Object.freeze(['symbol', 'next_key', 'limit']),
});
export function buildMoomooCorporateActionsArguments(tool, inputs) {
  const allowed = corporateMcpInputs[tool]; check(allowed, 'UNSUPPORTED');
  only(inputs, allowed);
  const path = corporateActionsRoutes[tool].split(' ')[1];
  if (tool === 'quote_corporate_actions_buybacks') {
    buybacksRequest(inputs, path, symbol);
    return { symbol: inputs.symbol,
      ...(Object.hasOwn(inputs, 'next_key') && { next_key: inputs.next_key }),
      ...(Object.hasOwn(inputs, 'limit') && { limit: inputs.limit }) };
  }
  splitsRequest(inputs, path, symbol);
  return { symbol: inputs.symbol };
}

const calendarMcpInputs = Object.freeze({
  quote_economic_calendar_hot: Object.freeze(['limit', 'next_key', 'date', 'timezone']),
  quote_economic_calendar_search: Object.freeze(['keyword', 'search_type', 'limit', 'next_key', 'time_order_type']),
});
export function buildMoomooCalendarArguments(tool, inputs) {
  const allowed = calendarMcpInputs[tool]; check(allowed, 'UNSUPPORTED');
  only(inputs, allowed);
  calendarRequest(tool, inputs, calendarRoutes[tool].split(' ')[1]);
  return { ...inputs };
}

const valuationMcpInputs = Object.freeze({
  quote_valuation_plate_stock_list: Object.freeze(['symbol', 'valuation_type', 'next_key', 'limit', 'sort_type', 'sort_id']),
});
export function buildMoomooValuationArguments(tool, inputs) {
  const allowed = valuationMcpInputs[tool]; check(allowed, 'UNSUPPORTED');
  only(inputs, allowed);
  valuationRequest(inputs, valuationRoutes[tool].split(' ')[1]);
  return { ...inputs };
}

export function buildMoomooFinancialsArguments(tool, inputs) {
  check(Object.hasOwn(financialsRoutes, tool), 'UNSUPPORTED');
  check(!['quote_financials_earnings_card', 'quote_financials_jp_performance_progress',
    'quote_financials_jp_performance_revised'].includes(tool), 'INVALID_MAPPING');
  const path = financialsRoutes[tool].split(' ')[1];
  if (tool === 'quote_financials_revenue_breakdown') {
    only(inputs, ['symbol', 'date', 'financial_type', 'currency_code']);
    revenueBreakdownRequest(inputs, path, symbol);
    return { symbol: inputs.symbol,
      ...(Object.hasOwn(inputs, 'date') && { date: inputs.date }),
      ...(Object.hasOwn(inputs, 'financial_type') && { financial_type: inputs.financial_type }),
      ...(Object.hasOwn(inputs, 'currency_code') && { currency_code: inputs.currency_code }) };
  }
  if (tool === 'quote_financials_estimate') {
    estimateRequest(inputs, path, symbol);
    return { symbol: inputs.symbol,
      ...(Object.hasOwn(inputs, 'estimate_type') && { estimate_type: inputs.estimate_type }),
      ...(Object.hasOwn(inputs, 'period_type') && { period_type: inputs.period_type }),
      ...(Object.hasOwn(inputs, 'hist_count') && { hist_count: inputs.hist_count }),
      ...(Object.hasOwn(inputs, 'fut_count') && { fut_count: inputs.fut_count }) };
  }
  if (tool === 'quote_financials_earnings_price_history') {
    earningsPriceHistoryRequest(inputs, path, symbol);
    return { symbol: inputs.symbol };
  }
  earningsPriceMoveRequest(inputs, path, symbol);
  return { symbol: inputs.symbol,
    ...(Object.hasOwn(inputs, 'count') && { count: inputs.count }),
    ...(Object.hasOwn(inputs, 'overview_count') && { overview_count: inputs.overview_count }) };
}
