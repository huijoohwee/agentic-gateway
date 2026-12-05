import { WireNumber, check, integer, root } from './moomoo-rest-wire.mjs';

export const financialsRoutes = Object.freeze({
  quote_financials_revenue_breakdown: 'GET ' + root + '{symbol}/financials/revenue-breakdown',
  quote_financials_estimate: 'GET ' + root + '{symbol}/financials/estimate',
  quote_financials_earnings_price_history: 'GET ' + root + '{symbol}/financials/earnings-price-history',
  quote_financials_earnings_price_move: 'GET ' + root + '{symbol}/financials/earnings-price-move',
  quote_financials_earnings_card: 'GET ' + root + '{symbol}/financials/earnings-card',
  quote_financials_jp_performance_progress: 'GET ' + root + '{symbol}/financials/jp-performance-progress',
  quote_financials_jp_performance_revised: 'GET ' + root + '{symbol}/financials/jp-performance-revised',
});
export const financialTypes = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8]);
export const breakdownTypes = new Set([1, 2, 4, 8]);
export const estimateTypes = Object.freeze(['EPS_GAAP', 'REVENUE', 'EBIT', 'NET_INCOME_GAAP']);
export const estimatePeriodTypes = Object.freeze(['AUTO', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL']);
export const breakdownLimit = 4, itemLimit = 600, screenDateLimit = 600;
export const estimateLimit = 20;
export const earningsSeriesLimit = 5000, historyScheduleLimit = 30;
export const earningsInsightLimit = 100, earningsIndicatorLimit = 4, jpItemLimit = 100, jpRevisionLimit = 200;
export const earningsPeriods = Object.freeze(['Q1', 'Q2', 'Q3', 'Q4', 'H1', 'Q9', 'FY']);
export const earningsPublishSessions = Object.freeze(['PRE_MARKET', 'AFTER_HOURS', 'REGULAR']);
export const earningsIndicatorTypes = Object.freeze(['OPERATING_REVENUE', 'BASIC_EPS', 'NET_INCOME', 'NET_INCOME_COMMON_SHAREHOLDER']);
export const earningsSurpriseLabels = Object.freeze(['BEAT', 'MISS', 'MEET', 'NONE']);
export const jpDataTypes = Object.freeze(['COMPANY_FORECAST', 'COMPANY_ACTUAL']);
export const jpRevisionTypes = Object.freeze(['FIRST', 'NOT_REVISED', 'UP', 'DOWN']);
export const publicationTypes = new Set([0, 1, 2]);

export function periodText(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 64 &&
    !/[\u0000-\u001f\u007f]/u.test(value) && value.isWellFormed(), 'INVALID_PAGE');
  return value;
}
export function currency(value) {
  check(typeof value === 'string' && /^[A-Z]{1,10}$/.test(value), 'INVALID_PAGE');
  return value;
}
export function whole(value, min, max) {
  const text = value instanceof WireNumber ? value.source : value;
  check((typeof text === 'number' && Number.isSafeInteger(text)) ||
    typeof text === 'string' && /^\d+$/.test(text) && Number.isSafeInteger(Number(text)), 'INVALID_PAGE');
  const number = Number(text);
  check(number >= min && number <= max, 'INVALID_PAGE');
  return number;
}
export function sourceInteger(value, min, max) {
  check(Number.isSafeInteger(value) && value >= min && value <= max, 'INVALID_PAGE');
  return value;
}
export function signed(value, min, max) {
  return integer(value, min, max, 'INVALID_PAGE');
}
export function dateTime(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value), 'INVALID_PAGE');
  const millis = Date.parse(value.replace(' ', 'T') + 'Z');
  check(Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 19).replace('T', ' ') === value,
    'INVALID_PAGE');
  return value;
}
export function earningsRecord(value) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_PAGE');
  return value;
}
export function sourceText(value, max) {
  check(typeof value === 'string' && value.length <= max && value.isWellFormed() &&
    !/[\u0000-\u001f\u007f]/u.test(value), 'INVALID_PAGE');
  return value;
}
export function contentText(value, max) {
  check(typeof value === 'string' && value.length <= max && value.isWellFormed() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value), 'INVALID_PAGE');
  return value;
}
export function webUrl(value) {
  sourceText(value, 2048);
  try {
    const url = new URL(value);
    check(['https:', 'http:'].includes(url.protocol) && !url.username && !url.password, 'INVALID_PAGE');
  } catch (error) {
    check(error.code === 'INVALID_PAGE', 'INVALID_PAGE');
    check(false, 'INVALID_PAGE');
  }
  return value;
}
export function fiscalMonth(value) {
  const period = sourceInteger(value, 100001, 999912);
  check(period % 100 >= 1 && period % 100 <= 12, 'INVALID_PAGE');
  return period;
}
export function jpSymbol(value, validateSymbol) {
  const code = validateSymbol(value);
  check(code.startsWith('JP.'), 'INVALID_PARAMETER');
  return code;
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
const earningsIndicatorText = Object.freeze(['actual_value', 'predict_value', 'last_year_actual_value', 'surprise_diff']);
const earningsIndicatorShape = Object.freeze({
  fields: recordFields(['indicator_type', 'actual_value', 'actual_yoy', 'predict_value', 'predict_yoy',
    'last_year_actual_value', 'surprise_diff', 'surprise_pct', 'surprise_label', 'is_only_predict']),
  text: Object.freeze(['indicator_type', ...earningsIndicatorText, 'surprise_label']),
  decimal_text: Object.freeze(['actual_yoy', 'predict_yoy', 'surprise_pct']), booleans: Object.freeze(['is_only_predict']),
  row_limit: earningsIndicatorLimit,
  enums: Object.freeze({ indicator_type: earningsIndicatorTypes, surprise_label: earningsSurpriseLabels }),
});
const earningsCardShape = Object.freeze({
  rows_path: Object.freeze([]), single_row: true,
  fields: Object.freeze({ symbol: inputField('symbol'), ...recordFields(['fiscal_year', 'period', 'currency_code',
    'publish_time', 'publish_type', 'scheme', 'highlights_content', 'performance_insights', 'indicators']) }),
  text: Object.freeze(['symbol', 'period', 'currency_code', 'publish_type', 'scheme', 'highlights_content']),
  integers: Object.freeze(['fiscal_year', 'publish_time']), nested: Object.freeze({ indicators: earningsIndicatorShape }),
  text_arrays: Object.freeze(['performance_insights']),
  text_array_limits: Object.freeze({ performance_insights: earningsInsightLimit }),
  enums: Object.freeze({ period: earningsPeriods, publish_type: earningsPublishSessions }),
  params: Object.freeze({ currency_code: Object.freeze({ currency: true, allow_empty: true }) }),
});
const jpOverviewShape = Object.freeze({
  fields: recordFields(['fy_end', 'ordinary_profit', 'performance_rate', 'announcement_date']),
  text: Object.freeze(['ordinary_profit', 'announcement_date']), integers: Object.freeze(['fy_end']),
  decimal_text: Object.freeze(['performance_rate']),
});
const jpCurrentProgressShape = Object.freeze({
  fields: recordFields(['fy_end', 'sales_progress_rate', 'op_progress_rate', 'rp_progress_rate', 'np_progress_rate']),
  integers: Object.freeze(['fy_end']),
  decimal_text: Object.freeze(['sales_progress_rate', 'op_progress_rate', 'rp_progress_rate', 'np_progress_rate']),
});
const jpProgressItemShape = Object.freeze({
  fields: recordFields(['fy_end', 'period_type', 'actual_value', 'progress_rate', 'initial_company_forecast',
    'latest_company_forecast', 'analyst_consensus']),
  text: Object.freeze(['actual_value', 'initial_company_forecast', 'latest_company_forecast', 'analyst_consensus']),
  integers: Object.freeze(['fy_end', 'period_type']), decimal_text: Object.freeze(['progress_rate']), row_limit: jpItemLimit,
});
const jpPerformanceProgressShape = Object.freeze({
  rows_path: Object.freeze([]), single_row: true,
  fields: Object.freeze({ symbol: inputField('symbol'), ...recordFields(['currency_code', 'overview', 'current_progress_rate',
    'sales_items', 'operating_profit_items', 'ordinary_profit_items', 'net_profit_items']) }),
  text: Object.freeze(['symbol', 'currency_code']),
  nested: Object.freeze({ sales_items: jpProgressItemShape, operating_profit_items: jpProgressItemShape,
    ordinary_profit_items: jpProgressItemShape, net_profit_items: jpProgressItemShape }),
  objects: Object.freeze({ overview: jpOverviewShape, current_progress_rate: jpCurrentProgressShape }),
  params: Object.freeze({}),
});
const jpRevisionEnums = Object.freeze({ data_type: jpDataTypes, sales_revised_type: jpRevisionTypes,
  op_revised_type: jpRevisionTypes, rp_revised_type: jpRevisionTypes, np_revised_type: jpRevisionTypes });
const jpPerformanceRevisedShape = Object.freeze({
  rows_path: Object.freeze(['items']), series_limit: jpRevisionLimit,
  fields: Object.freeze({ symbol: inputField('symbol'), ...recordFields(['currency_code', 'announcement_date', 'fy_end',
    'data_type', 'sales_value', 'sales_revised_type', 'op_value', 'op_revised_type', 'rp_value', 'rp_revised_type',
    'np_value', 'np_revised_type']) }),
  text: Object.freeze(['symbol', 'currency_code', 'announcement_date', 'data_type', 'sales_value', 'sales_revised_type',
    'op_value', 'op_revised_type', 'rp_value', 'rp_revised_type', 'np_value', 'np_revised_type']),
  integers: Object.freeze(['fy_end']), enums: jpRevisionEnums, params: Object.freeze({}),
});
const financialShapes = Object.freeze({
  quote_financials_revenue_breakdown: revenueShape,
  quote_financials_estimate: estimateShape,
  quote_financials_earnings_price_history: historyShape,
  quote_financials_earnings_price_move: moveShape,
  quote_financials_earnings_card: earningsCardShape,
  quote_financials_jp_performance_progress: jpPerformanceProgressShape,
  quote_financials_jp_performance_revised: jpPerformanceRevisedShape,
});
export function describeMoomooFinancials(tool) {
  const shape = financialShapes[tool];
  check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: financialsRoutes[tool], ...shape });
}
