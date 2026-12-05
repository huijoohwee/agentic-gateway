import { check, completePage, decimal, integer, marketDate, only, string } from './moomoo-rest-wire.mjs';
import {
  breakdownLimit, breakdownTypes, contentText, currency, dateTime, describeMoomooFinancials,
  earningsIndicatorLimit, earningsIndicatorTypes, earningsInsightLimit, earningsPeriods,
  earningsPublishSessions, earningsRecord, earningsSeriesLimit, earningsSurpriseLabels,
  estimateLimit, estimatePeriodTypes, estimateTypes, financialsRoutes, financialTypes,
  fiscalMonth, historyScheduleLimit, itemLimit, jpDataTypes, jpItemLimit, jpRevisionLimit,
  jpRevisionTypes, jpSymbol, periodText, publicationTypes, screenDateLimit, signed,
  sourceInteger, sourceText, webUrl, whole,
} from './moomoo-financials-helpers.mjs';

export { financialsRoutes, describeMoomooFinancials };
export const estimateNumbers = new Set(['actual_value', 'consensus_mean']);
export const revenueBreakdownNumbers = new Set(['main_oper_income', 'ratio']);
export const earningsCardNumbers = new Set(['actual_yoy', 'predict_yoy', 'surprise_pct']);
export const jpPerformanceNumbers = new Set(['performance_rate', 'sales_progress_rate', 'op_progress_rate',
  'rp_progress_rate', 'np_progress_rate', 'progress_rate']);
export const jpPerformanceRevisedNumbers = new Set();
export const earningsPriceHistoryNumbers = new Set([
  'predict_vola_ratio_newest', 'predict_vola_ratio_highest', 'predict_vola_val_newest', 'predict_vola_val_highest',
  'option_iv_crush', 'option_strike_date_iv_crush', 'open_price', 'close_price', 'highest_price', 'lowest_price',
  'last_close_price', 'schedule_close_price',
]);
export const earningsPriceMoveNumbers = new Set([
  'open_price', 'close_price', 'highest_price', 'lowest_price', 'last_close_price', 'option_iv', 'option_hv',
  'overview_avg_earnings_day_change_pct',
]);

export function financialNumberKeys(tool) {
  if (tool === 'quote_financials_revenue_breakdown') return revenueBreakdownNumbers;
  if (tool === 'quote_financials_estimate') return estimateNumbers;
  if (tool === 'quote_financials_earnings_price_history') return earningsPriceHistoryNumbers;
  if (tool === 'quote_financials_earnings_price_move') return earningsPriceMoveNumbers;
  if (tool === 'quote_financials_earnings_card') return earningsCardNumbers;
  if (tool === 'quote_financials_jp_performance_progress') return jpPerformanceNumbers;
  check(tool === 'quote_financials_jp_performance_revised', 'UNSUPPORTED');
  return jpPerformanceRevisedNumbers;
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

export function earningsCardRequest(inputs, path, validateSymbol) {
  only(inputs, ['symbol', 'currency_code']);
  const query = new URLSearchParams();
  if (Object.hasOwn(inputs, 'currency_code')) {
    check(typeof inputs.currency_code === 'string' && inputs.currency_code.length <= 10 && /^[A-Z]*$/.test(inputs.currency_code));
    if (inputs.currency_code) query.set('currency_code', inputs.currency_code);
  }
  const requestPath = path.replace('{symbol}', encodeURIComponent(validateSymbol(inputs.symbol)));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

export function jpPerformanceRequest(inputs, path, validateSymbol) {
  only(inputs, ['symbol']);
  return { method: 'GET', path: path.replace('{symbol}', encodeURIComponent(jpSymbol(inputs.symbol, validateSymbol))) };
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

function earningsIndicator(item) {
  earningsRecord(item);
  check(earningsIndicatorTypes.includes(item.indicator_type), 'INVALID_PAGE');
  check(earningsSurpriseLabels.includes(item.surprise_label), 'INVALID_PAGE');
  check(typeof item.is_only_predict === 'boolean', 'INVALID_PAGE');
  return {
    indicator_type: item.indicator_type,
    actual_value: sourceText(item.actual_value, 256), actual_yoy: decimal(item.actual_yoy),
    predict_value: sourceText(item.predict_value, 256), predict_yoy: decimal(item.predict_yoy),
    last_year_actual_value: sourceText(item.last_year_actual_value, 256),
    surprise_diff: sourceText(item.surprise_diff, 256), surprise_pct: decimal(item.surprise_pct),
    surprise_label: item.surprise_label, is_only_predict: item.is_only_predict,
  };
}

export function earningsCardPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(earningsPeriods.includes(data.period), 'INVALID_PAGE');
  check(earningsPublishSessions.includes(data.publish_type), 'INVALID_PAGE');
  const reportedCurrency = currency(data.currency_code);
  if (inputs.currency_code) check(reportedCurrency === inputs.currency_code, 'CURRENCY_MISMATCH');
  check(Array.isArray(data.performance_insights) && data.performance_insights.length <= earningsInsightLimit, 'INVALID_PAGE');
  check(Array.isArray(data.indicators) && data.indicators.length <= earningsIndicatorLimit, 'INVALID_PAGE');
  const indicators = data.indicators.map(earningsIndicator);
  check(new Set(indicators.map(row => row.indicator_type)).size === indicators.length, 'INVALID_PAGE');
  return { rows: [{ symbol: inputs.symbol, fiscal_year: sourceInteger(data.fiscal_year, 1000, 9999), period: data.period,
    currency_code: reportedCurrency, publish_time: sourceInteger(data.publish_time, 0, 8640000000000),
    publish_type: data.publish_type, scheme: webUrl(data.scheme), highlights_content: contentText(data.highlights_content, 16000),
    performance_insights: data.performance_insights.map(value => contentText(value, 4096)), indicators }] };
}

function jpProgressItem(item) {
  earningsRecord(item);
  return { fy_end: fiscalMonth(item.fy_end), period_type: sourceInteger(item.period_type, 0, Number.MAX_SAFE_INTEGER),
    actual_value: sourceText(item.actual_value, 256), progress_rate: decimal(item.progress_rate),
    initial_company_forecast: sourceText(item.initial_company_forecast, 256),
    latest_company_forecast: sourceText(item.latest_company_forecast, 256),
    analyst_consensus: sourceText(item.analyst_consensus, 256) };
}
function jpProgressItems(value) {
  check(Array.isArray(value) && value.length <= jpItemLimit, 'INVALID_PAGE');
  const items = value.map(jpProgressItem);
  check(new Set(items.map(row => row.fy_end + ':' + row.period_type)).size === items.length, 'INVALID_PAGE');
  return items;
}
function jpOverview(value) {
  earningsRecord(value);
  return { fy_end: fiscalMonth(value.fy_end), ordinary_profit: sourceText(value.ordinary_profit, 256),
    performance_rate: decimal(value.performance_rate), announcement_date: marketDate(value.announcement_date) };
}
function jpCurrentProgress(value) {
  earningsRecord(value);
  return { fy_end: fiscalMonth(value.fy_end), sales_progress_rate: decimal(value.sales_progress_rate),
    op_progress_rate: decimal(value.op_progress_rate), rp_progress_rate: decimal(value.rp_progress_rate),
    np_progress_rate: decimal(value.np_progress_rate) };
}

export function jpPerformanceProgressPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  return { rows: [{ symbol: inputs.symbol, currency_code: currency(data.currency_code), overview: jpOverview(data.overview),
    current_progress_rate: jpCurrentProgress(data.current_progress_rate), sales_items: jpProgressItems(data.sales_items),
    operating_profit_items: jpProgressItems(data.operating_profit_items), ordinary_profit_items: jpProgressItems(data.ordinary_profit_items),
    net_profit_items: jpProgressItems(data.net_profit_items) }] };
}

function jpRevisionItem(item) {
  earningsRecord(item);
  check(jpDataTypes.includes(item.data_type), 'INVALID_PAGE');
  for (const key of ['sales', 'op', 'rp', 'np']) check(jpRevisionTypes.includes(item[key + '_revised_type']), 'INVALID_PAGE');
  return { announcement_date: marketDate(item.announcement_date), fy_end: fiscalMonth(item.fy_end), data_type: item.data_type,
    sales_value: sourceText(item.sales_value, 256), sales_revised_type: item.sales_revised_type,
    op_value: sourceText(item.op_value, 256), op_revised_type: item.op_revised_type,
    rp_value: sourceText(item.rp_value, 256), rp_revised_type: item.rp_revised_type,
    np_value: sourceText(item.np_value, 256), np_revised_type: item.np_revised_type };
}

export function jpPerformanceRevisedPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  check(Array.isArray(data.items) && data.items.length <= jpRevisionLimit, 'INVALID_PAGE');
  const reportedCurrency = currency(data.currency_code);
  const rows = data.items.map(item => ({ symbol: inputs.symbol, currency_code: reportedCurrency, ...jpRevisionItem(item) }));
  check(new Set(rows.map(row => JSON.stringify([row.announcement_date, row.fy_end, row.data_type]))).size === rows.length,
    'INVALID_PAGE');
  return { rows };
}
