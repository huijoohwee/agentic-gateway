import { check, completePage, decimal, integer, marketDate, only, opaqueCursor, root, string } from './moomoo-rest-wire.mjs';

export const corporateActionsRoutes = Object.freeze({
  quote_corporate_actions_stock_splits: 'GET ' + root + '{symbol}/corporate-actions/splits',
  quote_corporate_actions_buybacks: 'GET ' + root + '{symbol}/corporate-actions/buybacks',
  quote_corporate_actions_dividend_statistics: 'GET ' + root + '{symbol}/corporate-actions/dividend-statistics',
});
const seconds = (n, code) => integer(n, 0, 8640000000000, code);
const dates = ['dir_deci_pub_date', 'ex_date', 'sm_deci_date'];
const optionalDates = ['temp_trade_begin_date', 'simul_trade_begin_date', 'simul_trade_end_date'];
const text = ['reform_type', 'rate', 'event_status', 'scheme_statement', 'temp_share_code', 'temp_share_abbr_name'];
const decimals = ['new_par_value', 'shares_after_effect'];
export const splitNumbers = new Set(decimals);
const reformTypes = new Set(['SPLIT', 'CONSOLIDATION', 'CONSOLIDATION_THEN_SPLIT', 'SPLIT_THEN_CONSOLIDATION']);

export function splitsRequest(inputs, path, symbol) {
  only(inputs, ['symbol']);
  return { method: 'GET', path: path.replace('{symbol}', encodeURIComponent(symbol(inputs.symbol))) };
}

export function splitsPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(Array.isArray(data.split_list), 'INVALID_PAGE');
  const rows = data.split_list.map(item => {
    check(item && typeof item === 'object', 'INVALID_PAGE');
    const row = { symbol: inputs.symbol };
    for (const key of dates) { row[key] = seconds(item[key], 'INVALID_PAGE'); row[key + '_str'] = marketDate(item[key + '_str']); }
    check(reformTypes.has(item.reform_type), 'INVALID_PAGE');
    for (const key of text) row[key] = string(item[key]);
    row.new_trade_unit = integer(item.new_trade_unit, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
    for (const key of decimals) row[key] = decimal(item[key]);
    for (const key of optionalDates) if (Object.hasOwn(item, key)) {
      row[key] = seconds(item[key], 'INVALID_PAGE'); row[key + '_str'] = marketDate(item[key + '_str']);
    }
    return row;
  });
  return { rows };
}

const milliseconds = (n, code) => integer(n, 0, 8640000000000000, code);
const hkDates = ['publ_date', 'end_date'];
const aDates = ['change_reg_date', 'change_date', 'advance_date', 'meet_pass_date', 'start_date', 'end_date', 'pay_date'];
const buybackDates = [...new Set([...hkDates, ...aDates])];
const buybackDateStrs = buybackDates.map(key => key + '_str');
const hkText = ['currency', 'share_type'];
const aText = ['event_proce_desc', 'seller', 'buy_back_mode', 'share_type'];
const buybackText = [...new Set([...hkText, ...aText])];
const hkQuantities = ['buy_back_sum', 'cumulative_sum'];
const aQuantities = ['buy_back_sum', 'volume_floor', 'volume_ceiling'];
const buybackQuantities = [...new Set([...hkQuantities, ...aQuantities])];
const hkAmounts = ['buy_back_money', 'percentage', 'high_price', 'low_price', 'cumulative_percentage'];
const aAmounts = ['buy_back_money', 'percentage', 'value_floor', 'value_ceiling', 'price_floor', 'price_ceiling'];
const buybackAmounts = [...new Set([...hkAmounts, ...aAmounts])];
export const buybackNumbers = new Set(buybackAmounts);

export function buybacksRequest(inputs, path, symbol) {
  only(inputs, ['symbol', 'next_key', 'limit']);
  const query = new URLSearchParams();
  if (Object.hasOwn(inputs, 'next_key')) {
    check(opaqueCursor(inputs.next_key, 1000));
    if (inputs.next_key) query.set('next_key', inputs.next_key);
  }
  if (Object.hasOwn(inputs, 'limit')) query.set('limit', integer(inputs.limit, 1, 50));
  const requestPath = path.replace('{symbol}', encodeURIComponent(symbol(inputs.symbol)));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

function buybackRow(item, inputs, dates, textFields, quantities, amounts) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const row = { symbol: inputs.symbol };
  for (const key of dates) {
    check(Object.hasOwn(item, key) === Object.hasOwn(item, key + '_str'), 'INVALID_PAGE');
    row[key] = milliseconds(item[key], 'INVALID_PAGE');
    row[key + '_str'] = marketDate(item[key + '_str']);
  }
  for (const key of textFields) row[key] = string(item[key]);
  for (const key of quantities) row[key] = integer(item[key], 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  for (const key of amounts) row[key] = decimal(item[key]);
  return row;
}

export function buybacksPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  check(Array.isArray(data.hk_buy_back_list) && Array.isArray(data.a_buy_back_list), 'INVALID_PAGE');
  const rows = [
    ...data.hk_buy_back_list.map(item => buybackRow(item, inputs, hkDates, hkText, hkQuantities, hkAmounts)),
    ...data.a_buy_back_list.map(item => buybackRow(item, inputs, aDates, aText, aQuantities, aAmounts)),
  ];
  check(rows.length <= (inputs.limit ?? 10), 'INVALID_PAGE');
  const page = response.pagination;
  check(page && typeof page.has_more === 'boolean', 'INVALID_PAGE');
  const cursor = page.next_key == null ? '' : string(page.next_key);
  check(opaqueCursor(cursor, 1000), 'INVALID_PAGE');
  check(page.has_more ? cursor.length > 0 && cursor !== (inputs.next_key ?? '') && rows.length > 0 : cursor === '', 'INVALID_PAGE');
  return { rows, pagination: { has_more: page.has_more, next_page_token: page.has_more ? cursor : null } };
}

const dividendSummaryNumbers = ['dividend_yield_ttm', 'payout_ratio_lfy'];
const annualDividendNumbers = ['annual_dividend_per_share', 'annual_dividend_yield'];
export const dividendStatisticsNumbers = new Set([...dividendSummaryNumbers, ...annualDividendNumbers]);
const dividendEventDates = ['ex_date', 'payable_date', 'pub_date'];

export function dividendStatisticsRequest(inputs, path, symbol) {
  only(inputs, ['symbol', 'annual_count']);
  const query = new URLSearchParams();
  if (Object.hasOwn(inputs, 'annual_count')) query.set('annual_count', integer(inputs.annual_count, 1, 30));
  const requestPath = path.replace('{symbol}', encodeURIComponent(symbol(inputs.symbol)));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

function dividendEvent(event, prefix, withTimestamp) {
  check(event && typeof event === 'object' && !Array.isArray(event), 'INVALID_PAGE');
  if (prefix === 'next' && Object.keys(event).length === 0) return {};
  const row = { statement: string(event.statement) };
  for (const key of dividendEventDates) row[key] = marketDate(event[key]);
  if (withTimestamp) row.ex_date_timestamp = seconds(event.ex_date_timestamp, 'INVALID_PAGE');
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [prefix + '_' + key, value]));
}

export function dividendStatisticsPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(Array.isArray(data.annual_dividends), 'INVALID_PAGE');
  const annualDividends = data.annual_dividends.map(item => {
    check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
    check(typeof item.year === 'string' && /^\d{4}$/.test(item.year) && item.year !== '0000', 'INVALID_PAGE');
    return { year: item.year, annual_dividend_per_share: decimal(item.annual_dividend_per_share),
      annual_dividend_yield: decimal(item.annual_dividend_yield), currency: string(item.currency) };
  });
  check(annualDividends.length <= (inputs.annual_count ?? 5), 'INVALID_PAGE');
  for (let i = 1; i < annualDividends.length; i += 1)
    check(annualDividends[i].year < annualDividends[i - 1].year, 'INVALID_PAGE');
  const row = { symbol: inputs.symbol,
    dividend_count: integer(data.dividend_count, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    ...Object.fromEntries(dividendSummaryNumbers.map(key => [key, decimal(data[key])])),
    distribution_frequency: integer(data.distribution_frequency, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    ...dividendEvent(data.recent_dividend, 'recent', true),
    ...dividendEvent(data.next_dividend, 'next', false),
    annual_dividends: annualDividends };
  return { rows: [row] };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
const allDates = [...dates, ...optionalDates];
const dateStrs = allDates.map(key => key + '_str');
const buybackFields = [...buybackDates, ...buybackDateStrs, ...buybackText, ...buybackQuantities, ...buybackAmounts];
const corporateShapes = Object.freeze({
  quote_corporate_actions_stock_splits: Object.freeze({ rows_path: Object.freeze(['split_list']),
    fields: Object.freeze({ symbol: inputField('symbol'), ...rowFields([...allDates, ...dateStrs, ...text, 'new_trade_unit', ...decimals]) }),
    text: Object.freeze(['symbol', ...text, ...dateStrs]), integers: Object.freeze([...allDates, 'new_trade_unit']),
    decimal_text: Object.freeze([...decimals]), nullable: Object.freeze([...optionalDates, ...optionalDates.map(key => key + '_str')]),
    params: Object.freeze({}) }),
  quote_corporate_actions_buybacks: Object.freeze({
    rows_path: Object.freeze(['hk_buy_back_list', 'a_buy_back_list']),
    fields: Object.freeze({ symbol: inputField('symbol'), ...rowFields(buybackFields) }),
    text: Object.freeze(['symbol', ...buybackText, ...buybackDateStrs]),
    integers: Object.freeze([...buybackDates, ...buybackQuantities]),
    decimal_text: Object.freeze([...buybackAmounts]), nullable: Object.freeze(buybackFields),
    params: Object.freeze({ next_key: Object.freeze({ length: Object.freeze([0, 1000]) }),
      limit: Object.freeze({ integer: Object.freeze([1, 50]) }) }),
    default_page_size: 10, pagination: Object.freeze(['pagination']), pagination_mode: 'next_key', cursor_limit: 1000,
    row_limit: Object.freeze({ input: 'limit', fallback: 10 }) }),
});
export function describeMoomooCorporateActions(tool) {
  const shape = corporateShapes[tool]; check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: corporateActionsRoutes[tool], ...shape });
}