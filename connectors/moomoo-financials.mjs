import { WireNumber, check, completePage, decimal, integer, only, root, string } from './moomoo-rest-wire.mjs';

export const financialsRoutes = Object.freeze({
  quote_financials_revenue_breakdown: 'GET ' + root + '{symbol}/financials/revenue-breakdown',
});
const financialTypes = Object.freeze([0, 1, 2, 3, 4, 5, 6, 7, 8]);
const breakdownTypes = new Set([1, 2, 4, 8]);
export const revenueBreakdownNumbers = new Set(['main_oper_income', 'ratio']);
const breakdownLimit = 4, itemLimit = 600, screenDateLimit = 600;
const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;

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

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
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
export function describeMoomooFinancials(tool) {
  check(tool === 'quote_financials_revenue_breakdown', 'UNSUPPORTED');
  return structuredClone({ tool, route: financialsRoutes[tool], ...revenueShape });
}
