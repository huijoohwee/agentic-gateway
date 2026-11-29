import { WireNumber, check, completePage, decimal, integer, marketDate, only, root, string } from './moomoo-rest-wire.mjs';

export const financialsRoutes = Object.freeze({
  quote_financials_revenue_breakdown: 'GET ' + root + '{symbol}/financials/revenue-breakdown',
  quote_financials_estimate: 'GET ' + root + '{symbol}/financials/estimate',
  quote_financials_earnings_price_history: 'GET ' + root + '{symbol}/financials/earnings-price-history',
  quote_financials_earnings_price_move: 'GET ' + root + '{symbol}/financials/earnings-price-move',
});
const financialTypes = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8]);
const breakdownTypes = new Set([1, 2, 4, 8]);
const estimateTypes = Object.freeze(['EPS_GAAP', 'REVENUE', 'EBIT', 'NET_INCOME_GAAP']);
const estimatePeriodTypes = Object.freeze(['AUTO', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL']);
export const estimateNumbers = new Set(['actual_value', 'consensus_mean']);
export const revenueBreakdownNumbers = new Set(['main_oper_income', 'ratio']);
export const earningsPriceHistoryNumbers = new Set([
  'predict_vola_ratio_newest', 'predict_vola_ratio_highest', 'predict_vola_val_newest', 'predict_vola_val_highest',
  'option_iv_crush', 'option_strike_date_iv_crush', 'open_price', 'close_price', 'highest_price', 'lowest_price',
  'last_close_price', 'schedule_close_price',
]);
export const earningsPriceMoveNumbers = new Set([
  'open_price', 'close_price', 'highest_price', 'lowest_price', 'last_close_price', 'option_iv', 'option_hv',
  'overview_avg_earnings_day_change_pct',
]);
const breakdownLimit = 4, itemLimit = 600, screenDateLimit = 600;
const estimateLimit = 20;
const earningsSeriesLimit = 5000, historyScheduleLimit = 30;
const publicationTypes = new Set([0, 1, 2]);
const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;

export function financialNumberKeys(tool) {
  if (tool === 'quote_financials_revenue_breakdown') return revenueBreakdownNumbers;
  if (tool === 'quote_financials_estimate') return estimateNumbers;
  if (tool === 'quote_financials_earnings_price_history') return earningsPriceHistoryNumbers;
  check(tool === 'quote_financials_earnings_price_move', 'UNSUPPORTED');
  return earningsPriceMoveNumbers;
}

function symbol(value) {
  check(typeof value === 'string' && value.length <= 32 && symbolPattern.test(value));
  return value;
}
function periodText(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 64 &&
    !/[\u0000-\u001f\u007f]/u.test(value) && value.isWellFormed(), 'INVALID_PAGE');
  return value;
}
function currency(value) {
  check(typeof value === 'string' && /^[A-Z]{1,10}$/.test(value), 'INVALID_PAGE');
  return value;
}
function whole(value, min, max) {
  const text = value instanceof WireNumber ? value.source : value;
  check((typeof text === 'number' && Number.isSafeInteger(text)) ||
    typeof text === 'string' && /^\d+$/.test(text) && Number.isSafeInteger(Number(text)), 'INVALID_PAGE');
  const number = Number(text);
  check(number >= min && number <= max, 'INVALID_PAGE');
  return number;
}
function signed(value, min, max) {
  return integer(value, min, max, 'INVALID_PAGE');
}
function dateTime(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value), 'INVALID_PAGE');
  const millis = Date.parse(value.replace(' ', 'T') + 'Z');
  check(Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 19).replace('T', ' ') === value,
    'INVALID_PAGE');
  return value;
}
function earningsRecord(value) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_PAGE');
  return value;
}

export function revenueBreakdownRequest(inputs, path, validateSymbol) {
  only(inputs, ['symbol', 'date', 'financial_type', 'currency_code']);
  const query = new URLSearchParams();
  if (Object.hasOwn(inputs, 'date')) query.set('date', integer(inputs.date, 0, 99999999999));
  if (Object.hasOwn(inputs, 'financial_type')) {
    check(financialTypes.includes(inputs.financial_type));
    query.set('financial_type', inputs.financial_type);
  }
  if (Object.hasOwn(inputs, 'currency_code')) {
    check(typeof inputs.currency_code === 'string' && inputs.currency_code.length <= 10 && /^[A-Z]*$/.test(inputs.currency_code));
    if (inputs.currency_code) query.set('currency_code', inputs.currency_code);
  }
  const requestPath = path.replace('{symbol}', encodeURIComponent(validateSymbol(inputs.symbol)));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

export function earningsPriceHistoryRequest(inputs, path, validateSymbol) {
  only(inputs, ['symbol']);
  return { method: 'GET', path: path.replace('{symbol}', encodeURIComponent(validateSymbol(inputs.symbol))) };
}

export function earningsPriceMoveRequest(inputs, path, validateSymbol) {
  only(inputs, ['symbol', 'count', 'overview_count']);
  const query = new URLSearchParams();
  if (Object.hasOwn(inputs, 'count')) query.set('count', integer(inputs.count, 1, 50));
  if (Object.hasOwn(inputs, 'overview_count')) query.set('overview_count', integer(inputs.overview_count, 1, 50));
  const requestPath = path.replace('{symbol}', encodeURIComponent(validateSymbol(inputs.symbol)));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

function revenueItem(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const name = string(item.name);
  check(name.length > 0 && name.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(name) && name.isWellFormed(), 'INVALID_PAGE');
  const ratio = decimal(item.ratio);
  check(Number(ratio) >= 0 && Number(ratio) <= 100, 'INVALID_PAGE');
  return { name, main_oper_income: decimal(item.main_oper_income), ratio };
}

function breakdown(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  check(breakdownTypes.has(item.type), 'INVALID_PAGE');
  check(Array.isArray(item.item_list) && item.item_list.length > 0 && item.item_list.length <= itemLimit, 'INVALID_PAGE');
  const items = item.item_list.map(revenueItem);
  check(new Set(items.map(row => row.name)).size === items.length, 'INVALID_PAGE');
  return { type: item.type, item_list: items };
}

function screenDate(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  check(financialTypes.includes(item.financial_type), 'INVALID_PAGE');
  return { date: whole(item.date, 0, 99999999999), period_text: periodText(item.period_text),
    financial_type: item.financial_type };
}

export function revenueBreakdownPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(Array.isArray(data.breakdown_list) && data.breakdown_list.length <= breakdownLimit, 'INVALID_PAGE');
  check(Array.isArray(data.screen_date_list) && data.screen_date_list.length <= screenDateLimit, 'INVALID_PAGE');
  const breakdownList = data.breakdown_list.map(breakdown);
  check(new Set(breakdownList.map(row => row.type)).size === breakdownList.length, 'INVALID_PAGE');
  const screenDateList = data.screen_date_list.map(screenDate);
  check(new Set(screenDateList.map(row => row.date + ':' + row.financial_type)).size === screenDateList.length, 'INVALID_PAGE');
  if (inputs.date) check(screenDateList.some(row => row.date === inputs.date), 'PERIOD_MISMATCH');
  if (inputs.financial_type) check(screenDateList.some(row => row.financial_type === inputs.financial_type), 'PERIOD_MISMATCH');
  const reportedCurrency = currency(data.currency_code);
  if (inputs.currency_code) check(reportedCurrency === inputs.currency_code, 'CURRENCY_MISMATCH');
  return { rows: [{ symbol: inputs.symbol, period: periodText(data.period), currency_code: reportedCurrency,
    breakdown_list: breakdownList, screen_date_list: screenDateList }] };
}

export function estimateRequest(inputs, path, validateSymbol) {
  only(inputs, ['symbol', 'estimate_type', 'period_type', 'hist_count', 'fut_count']);
  const query = new URLSearchParams();
  if (Object.hasOwn(inputs, 'estimate_type')) {
    check(estimateTypes.includes(inputs.estimate_type));
    query.set('estimate_type', inputs.estimate_type);
  }
  if (Object.hasOwn(inputs, 'period_type')) {
    check(estimatePeriodTypes.includes(inputs.period_type));
    query.set('period_type', inputs.period_type);
  }
  if (Object.hasOwn(inputs, 'hist_count')) query.set('hist_count', integer(inputs.hist_count, 0, estimateLimit));
  if (Object.hasOwn(inputs, 'fut_count')) query.set('fut_count', integer(inputs.fut_count, 0, estimateLimit));
  const requestPath = path.replace('{symbol}', encodeURIComponent(validateSymbol(inputs.symbol)));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

function estimateRecord(item, reportedCurrency, periodType) {
  earningsRecord(item);
  const fiscalYear = whole(item.fiscal_year, 1000, 9999);
  const fiscalQuarter = whole(item.fiscal_quarter, 1, 4);
  const period = periodText(item.period_str);
  const match = /^(\d{4})\/(Q[1-4]|H[12]|FY)$/.exec(period);
  check(match && Number(match[1]) === fiscalYear, 'INVALID_PAGE');
  const suffixes = { QUARTERLY: /^Q[1-4]$/, SEMI_ANNUAL: /^H[12]$/, ANNUAL: /^FY$/ };
  if (periodType !== 'AUTO') check(suffixes[periodType].test(match[2]), 'INVALID_PAGE');
  if (match[2].startsWith('Q')) check(Number(match[2].slice(1)) === fiscalQuarter, 'INVALID_PAGE');
  const rowCurrency = currency(item.currency);
  check(rowCurrency === reportedCurrency, 'CURRENCY_MISMATCH');
  return { fiscal_year: fiscalYear, fiscal_quarter: fiscalQuarter, period_str: period,
    actual_value: decimal(item.actual_value), consensus_mean: decimal(item.consensus_mean),
    num_analysts: whole(item.num_analysts, 0, Number.MAX_SAFE_INTEGER), currency: rowCurrency };
}

export function estimatePage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(estimatePeriodTypes.includes(data.period_type), 'INVALID_PAGE');
  const reportedCurrency = currency(data.currency);
  check(Array.isArray(data.historical_estimates) && data.historical_estimates.length <= estimateLimit, 'INVALID_PAGE');
  check(Array.isArray(data.future_estimates) && data.future_estimates.length <= estimateLimit, 'INVALID_PAGE');
  const historical = data.historical_estimates.map(item => estimateRecord(item, reportedCurrency, data.period_type));
  const future = data.future_estimates.map(item => estimateRecord(item, reportedCurrency, data.period_type));
  check(historical.length <= (inputs.hist_count ?? 8) && future.length <= (inputs.fut_count ?? 4), 'INVALID_PAGE');
  check(new Set([...historical, ...future].map(row => row.period_str)).size === historical.length + future.length, 'INVALID_PAGE');
  return { rows: [{ symbol: inputs.symbol, period_type: data.period_type, currency: reportedCurrency,
    historical_estimates: historical, future_estimates: future }] };
}

function historyRecord(item) {
  earningsRecord(item);
  check(financialTypes.includes(item.financial_type), 'INVALID_PAGE');
  check(typeof item.is_current === 'boolean', 'INVALID_PAGE');
  check(publicationTypes.has(item.pub_type), 'INVALID_PAGE');
  return {
    fiscal_year: whole(item.fiscal_year, 0, 9999), financial_type: item.financial_type,
    period_text: periodText(item.period_text), is_current: item.is_current,
    pub_trading_day: whole(item.pub_trading_day, 0, 8640000000000000),
    pub_trading_day_str: marketDate(item.pub_trading_day_str),
    pub_time: whole(item.pub_time, 0, 8640000000000), pub_time_str: dateTime(item.pub_time_str),
    pub_type: item.pub_type,
    predict_vola_ratio_newest: decimal(item.predict_vola_ratio_newest),
    predict_vola_ratio_highest: decimal(item.predict_vola_ratio_highest),
    predict_vola_val_newest: decimal(item.predict_vola_val_newest),
    predict_vola_val_highest: decimal(item.predict_vola_val_highest),
    option_iv_crush: decimal(item.option_iv_crush), option_strike_date_iv_crush: decimal(item.option_strike_date_iv_crush),
    trading_day: whole(item.trading_day, 0, 8640000000000000), trading_day_str: marketDate(item.trading_day_str),
    open_price: decimal(item.open_price), close_price: decimal(item.close_price),
    highest_price: decimal(item.highest_price), lowest_price: decimal(item.lowest_price),
    last_close_price: decimal(item.last_close_price), volume: whole(item.volume, 0, Number.MAX_SAFE_INTEGER),
    schedule_delta: signed(item.schedule_delta, -15, 14), schedule_close_price: decimal(item.schedule_close_price),
  };
}

export function earningsPriceHistoryPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(Array.isArray(data.records) && data.records.length <= earningsSeriesLimit, 'INVALID_PAGE');
  const rows = data.records.map(item => ({ symbol: inputs.symbol, ...historyRecord(item) }));
  const stableFields = ['fiscal_year', 'financial_type', 'period_text', 'is_current', 'pub_trading_day',
    'pub_trading_day_str', 'pub_time', 'pub_time_str', 'pub_type', 'trading_day', 'trading_day_str'];
  const seen = new Set();
  let currentCount = 0;
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    while (end < rows.length && stableFields.every(key => Object.is(rows[end][key], rows[start][key]))) end += 1;
    const group = rows.slice(start, end);
    const key = [group[0].fiscal_year, group[0].financial_type, group[0].period_text, group[0].pub_trading_day].join(':');
    check(!seen.has(key) && group.length === historyScheduleLimit, 'INVALID_PAGE');
    check(group.every((row, index) => row.schedule_delta === index - 15), 'INVALID_PAGE');
    if (group[0].is_current) currentCount += 1;
    seen.add(key);
    start = end;
  }
  check(currentCount <= 1, 'INVALID_PAGE');
  return { rows };
}

function moveRecord(item) {
  earningsRecord(item);
  check(financialTypes.includes(item.financial_type), 'INVALID_PAGE');
  check(publicationTypes.has(item.pub_type), 'INVALID_PAGE');
  return {
    fiscal_year: whole(item.fiscal_year, 0, 9999), financial_type: item.financial_type,
    period_text: periodText(item.period_text),
    pub_trading_day: whole(item.pub_trading_day, 0, 8640000000000),
    pub_trading_day_str: marketDate(item.pub_trading_day_str), pub_type: item.pub_type,
    price_info_index: whole(item.price_info_index, 0, earningsSeriesLimit - 1),
    day_offset: signed(item.day_offset, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    trading_day: whole(item.trading_day, 0, 8640000000000), trading_day_str: marketDate(item.trading_day_str),
    open_price: decimal(item.open_price), close_price: decimal(item.close_price),
    highest_price: decimal(item.highest_price), lowest_price: decimal(item.lowest_price),
    last_close_price: decimal(item.last_close_price), option_iv: decimal(item.option_iv), option_hv: decimal(item.option_hv),
    volume: whole(item.volume, 0, Number.MAX_SAFE_INTEGER),
    volume_precision: whole(item.volume_precision, 0, Number.MAX_SAFE_INTEGER),
  };
}

export function earningsPriceMovePage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(Array.isArray(data.records) && data.records.length <= earningsSeriesLimit, 'INVALID_PAGE');
  const rows = data.records.map(item => ({ symbol: inputs.symbol, ...moveRecord(item) }));
  const stableFields = ['fiscal_year', 'financial_type', 'period_text', 'pub_trading_day', 'pub_trading_day_str',
    'pub_type', 'price_info_index'];
  const seen = new Set();
  const periods = [];
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    while (end < rows.length && stableFields.every(key => Object.is(rows[end][key], rows[start][key]))) end += 1;
    const group = rows.slice(start, end);
    const key = [group[0].fiscal_year, group[0].financial_type, group[0].period_text, group[0].pub_trading_day].join(':');
    check(!seen.has(key), 'INVALID_PAGE');
    check(group.filter(row => row.day_offset === 0).length === 1, 'INVALID_PAGE');
    check(group.findIndex(row => row.day_offset === 0) === group[0].price_info_index, 'INVALID_PAGE');
    check(new Set(group.map(row => row.day_offset)).size === group.length, 'INVALID_PAGE');
    seen.add(key);
    periods.push(key);
    start = end;
  }
  const count = inputs.count ?? 10;
  const overviewLimit = Math.min(inputs.overview_count ?? 8, count);
  check(periods.length <= count, 'INVALID_PAGE');
  const overviewCount = whole(data.overview_recent_period_count, 0, 50);
  check(overviewCount <= overviewLimit && overviewCount <= periods.length, 'INVALID_PAGE');
  return { rows, summary: {
    overview_recent_period_count: overviewCount,
    overview_avg_earnings_day_change_pct: decimal(data.overview_avg_earnings_day_change_pct),
  } };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const recordFields = names => Object.freeze(Object.fromEntries(names.map(name => [name, rowField(name)])));
const itemFields = Object.freeze({ name: rowField('name'), main_oper_income: rowField('main_oper_income'), ratio: rowField('ratio') });
const revenueShape = Object.freeze({
  rows_path: Object.freeze([]), single_row: true,
  fields: Object.freeze({ symbol: inputField('symbol'), period: rowField('period'), currency_code: rowField('currency_code'),
    breakdown_list: rowField('breakdown_list'), screen_date_list: rowField('screen_date_list') }),
  text: Object.freeze(['symbol', 'period', 'currency_code']),
  nested: Object.freeze({
    breakdown_list: Object.freeze({ fields: Object.freeze({ type: rowField('type'), item_list: rowField('item_list') }),
      integers: Object.freeze(['type']), row_limit: breakdownLimit,
      nested: Object.freeze({ item_list: Object.freeze({ fields: itemFields, text: Object.freeze(['name']),
        decimal_text: Object.freeze(['main_oper_income', 'ratio']), row_limit: itemLimit }) }) }),
    screen_date_list: Object.freeze({ fields: Object.freeze({ date: rowField('date'), period_text: rowField('period_text'),
      financial_type: rowField('financial_type') }), integers: Object.freeze(['date', 'financial_type']),
      text: Object.freeze(['period_text']), row_limit: screenDateLimit })
  }),
  params: Object.freeze({ date: Object.freeze({ integer: Object.freeze([0, 99999999999]) }),
    financial_type: Object.freeze({ enum: financialTypes }),
    currency_code: Object.freeze({ currency: true, allow_empty: true }) })
});
const historyDecimalFields = Object.freeze(['predict_vola_ratio_newest', 'predict_vola_ratio_highest',
  'predict_vola_val_newest', 'predict_vola_val_highest', 'option_iv_crush', 'option_strike_date_iv_crush',
  'open_price', 'close_price', 'highest_price', 'lowest_price', 'last_close_price', 'schedule_close_price']);
const historyIntegerFields = Object.freeze(['fiscal_year', 'financial_type', 'pub_trading_day', 'pub_time', 'pub_type',
  'trading_day', 'volume', 'schedule_delta']);
const historyShape = Object.freeze({
  rows_path: Object.freeze(['records']), series_limit: earningsSeriesLimit,
  fields: Object.freeze({ symbol: inputField('symbol'), ...recordFields(['fiscal_year', 'financial_type', 'period_text',
    'is_current', 'pub_trading_day', 'pub_trading_day_str', 'pub_time', 'pub_time_str', 'pub_type',
    'predict_vola_ratio_newest', 'predict_vola_ratio_highest', 'predict_vola_val_newest', 'predict_vola_val_highest',
    'option_iv_crush', 'option_strike_date_iv_crush', 'trading_day', 'trading_day_str', 'open_price', 'close_price',
    'highest_price', 'lowest_price', 'last_close_price', 'volume', 'schedule_delta', 'schedule_close_price']) }),
  text: Object.freeze(['symbol', 'period_text', 'pub_trading_day_str', 'pub_time_str', 'trading_day_str']),
  integers: historyIntegerFields, signed_integers: Object.freeze(['schedule_delta']), booleans: Object.freeze(['is_current']),
  decimal_text: historyDecimalFields, params: Object.freeze({}),
});
const moveDecimalFields = Object.freeze(['open_price', 'close_price', 'highest_price', 'lowest_price', 'last_close_price',
  'option_iv', 'option_hv', 'overview_avg_earnings_day_change_pct']);
const moveIntegerFields = Object.freeze(['fiscal_year', 'financial_type', 'pub_trading_day', 'pub_type', 'price_info_index',
  'day_offset', 'trading_day', 'volume', 'volume_precision', 'overview_recent_period_count']);
const moveShape = Object.freeze({
  rows_path: Object.freeze(['records']), series_limit: earningsSeriesLimit,
  fields: Object.freeze({ symbol: inputField('symbol'), ...recordFields(['fiscal_year', 'financial_type', 'period_text',
    'pub_trading_day', 'pub_trading_day_str', 'pub_type', 'price_info_index', 'day_offset', 'trading_day',
    'trading_day_str', 'open_price', 'close_price', 'highest_price', 'lowest_price', 'last_close_price', 'option_iv',
    'option_hv', 'volume', 'volume_precision']) }),
  text: Object.freeze(['symbol', 'period_text', 'pub_trading_day_str', 'trading_day_str']),
  integers: moveIntegerFields, signed_integers: Object.freeze(['day_offset']), decimal_text: moveDecimalFields,
  summary_fields: Object.freeze(['overview_recent_period_count', 'overview_avg_earnings_day_change_pct']),
  params: Object.freeze({ count: Object.freeze({ integer: Object.freeze([1, 50]) }),
    overview_count: Object.freeze({ integer: Object.freeze([1, 50]) }) }),
});
const estimateRowShape = Object.freeze({
  fields: recordFields(['fiscal_year', 'fiscal_quarter', 'period_str', 'actual_value', 'consensus_mean', 'num_analysts', 'currency']),
  text: Object.freeze(['period_str', 'currency']), integers: Object.freeze(['fiscal_year', 'fiscal_quarter', 'num_analysts']),
  decimal_text: Object.freeze(['actual_value', 'consensus_mean']), row_limit: estimateLimit,
});
const estimateShape = Object.freeze({
  rows_path: Object.freeze([]), single_row: true,
  fields: Object.freeze({ symbol: inputField('symbol'), period_type: rowField('period_type'), currency: rowField('currency'),
    historical_estimates: rowField('historical_estimates'), future_estimates: rowField('future_estimates') }),
  text: Object.freeze(['symbol', 'period_type', 'currency']),
  nested: Object.freeze({ historical_estimates: estimateRowShape, future_estimates: estimateRowShape }),
  params: Object.freeze({ estimate_type: Object.freeze({ enum: estimateTypes }),
    period_type: Object.freeze({ enum: estimatePeriodTypes }),
    hist_count: Object.freeze({ integer: Object.freeze([0, estimateLimit]) }),
    fut_count: Object.freeze({ integer: Object.freeze([0, estimateLimit]) }) }),
});
const financialShapes = Object.freeze({
  quote_financials_revenue_breakdown: revenueShape,
  quote_financials_estimate: estimateShape,
  quote_financials_earnings_price_history: historyShape,
  quote_financials_earnings_price_move: moveShape,
});
export function describeMoomooFinancials(tool) {
  const shape = financialShapes[tool];
  check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: financialsRoutes[tool], ...shape });
}
