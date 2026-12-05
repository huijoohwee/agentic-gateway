import { WireNumber, check, completePage, decimal, integer, marketDate, only, root, string } from './moomoo-rest-wire.mjs';

export function symbol(value, limit = 32) {
  check(typeof value === 'string' && value.length <= limit && /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/.test(value));
  return value;
}
export function array(value, limit) {
  check(Array.isArray(value) && value.length <= limit, 'INVALID_PAGE'); return value;
}
export function distinct(values, code = 'INVALID_PARAMETER') {
  check(new Set(values).size === values.length, code);
}

export const companyRoutes = Object.freeze({
  quote_company_executive_background: 'GET ' + root + '{symbol}/company/executive-background',
  quote_company_executives: 'GET ' + root + '{symbol}/company/executives',
  quote_company_operational_efficiency: 'GET ' + root + '{symbol}/company/operational-efficiency',
});
export const companyNumberKeys = new Set(['begin_date', 'issue_date', 'shares', 'annual_salary', 'fiscal_year', 'financial_type', 'end_date',
  'employee_num', 'employee_num_yoy', 'income_per_capita', 'income_per_capita_yoy', 'profit_per_capita',
  'profit_per_capita_yoy', 'net_profit_per_capita', 'net_profit_per_capita_yoy']);
export const ownerPlateRoute = 'GET ' + root + '{symbol}/owner-plate';

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const responseField = name => Object.freeze({ source: 'response', path: Object.freeze([name]) });
const companyShapes = Object.freeze({
  quote_company_executive_background: Object.freeze({ rows_path: Object.freeze([]), single_row: true,
    fields: Object.freeze({ symbol: inputField('symbol'), leader_name: inputField('leader_name'), brief_background: rowField('brief_background') }),
    text: Object.freeze(['symbol', 'leader_name', 'brief_background']), params: Object.freeze({ leader_name: Object.freeze({ length: Object.freeze([1, 100]) }) }) }),
  quote_company_executives: Object.freeze({ rows_path: Object.freeze(['executives']),
    fields: Object.freeze({ symbol: inputField('symbol'), leader_name: rowField('leader_name'), display_leader_name: rowField('display_leader_name'),
      position_name: rowField('position_name'), leader_gender: rowField('leader_gender'), leader_age: rowField('leader_age'),
      highest_education: rowField('highest_education'), begin_date: rowField('begin_date'), begin_date_str: rowField('begin_date_str'),
      issue_date: rowField('issue_date'), issue_date_str: rowField('issue_date_str'), shares: rowField('shares'),
      annual_salary: rowField('annual_salary'), annual_salary_currency: rowField('annual_salary_currency') }),
    text: Object.freeze(['symbol', 'leader_name', 'display_leader_name', 'position_name', 'leader_gender', 'leader_age', 'highest_education',
      'begin_date_str', 'issue_date_str', 'annual_salary_currency']), integers: Object.freeze(['begin_date', 'issue_date']),
    decimal_text: Object.freeze(['shares', 'annual_salary']),
    nullable: Object.freeze(['display_leader_name', 'position_name', 'leader_gender', 'leader_age', 'highest_education', 'begin_date',
      'begin_date_str', 'issue_date', 'issue_date_str', 'shares', 'annual_salary', 'annual_salary_currency']), params: Object.freeze({}) }),
  quote_company_operational_efficiency: Object.freeze({ rows_path: Object.freeze(['item_list']),
    fields: Object.freeze({ symbol: inputField('symbol'), currency_code: responseField('currency_code'), fiscal_year: rowField('fiscal_year'),
      financial_type: rowField('financial_type'), period_text: rowField('period_text'), end_date: rowField('end_date'),
      end_date_str: rowField('end_date_str'), employee_num: rowField('employee_num'), employee_num_yoy: rowField('employee_num_yoy'),
      income_per_capita: rowField('income_per_capita'), income_per_capita_yoy: rowField('income_per_capita_yoy'),
      profit_per_capita: rowField('profit_per_capita'), profit_per_capita_yoy: rowField('profit_per_capita_yoy'),
      net_profit_per_capita: rowField('net_profit_per_capita'), net_profit_per_capita_yoy: rowField('net_profit_per_capita_yoy') }),
    text: Object.freeze(['symbol', 'currency_code', 'period_text', 'end_date_str']), integers: Object.freeze(['fiscal_year', 'financial_type', 'end_date', 'employee_num']),
    decimal_text: Object.freeze(['employee_num_yoy', 'income_per_capita', 'income_per_capita_yoy', 'profit_per_capita', 'profit_per_capita_yoy',
      'net_profit_per_capita', 'net_profit_per_capita_yoy']),
    nullable: Object.freeze(['employee_num_yoy', 'income_per_capita', 'income_per_capita_yoy', 'profit_per_capita', 'profit_per_capita_yoy',
      'net_profit_per_capita', 'net_profit_per_capita_yoy']),
    params: Object.freeze({ limit: Object.freeze({ integer: Object.freeze([1, 100]) }), next_key: Object.freeze({ length: Object.freeze([0, 1000]) }),
      currency_code: Object.freeze({ currency: true, allow_empty: true }), financial_type: Object.freeze({ enum: Object.freeze([7, 102]) }) }),
    default_page_size: 10, pagination: Object.freeze(['pagination']), pagination_mode: 'next_key', cursor_limit: 1000,
    row_limit: Object.freeze({ input: 'limit', fallback: 10 }) }),
});
export function describeMoomooCompany(tool) {
  const shape = companyShapes[tool]; check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: companyRoutes[tool], ...shape });
}

const ownerPlateOptional = Object.freeze(['sc_name', 'tc_name', 'plate_sc_name', 'plate_tc_name']);
const ownerPlateShape = Object.freeze({
  rows_path: Object.freeze(['sectors']),
  fields: Object.freeze({ symbol: inputField('symbol'), name: rowField('name'), sc_name: rowField('sc_name'),
    tc_name: rowField('tc_name'), plate_code: rowField('plate_code'), plate_name: rowField('plate_name'),
    plate_sc_name: rowField('plate_sc_name'), plate_tc_name: rowField('plate_tc_name'), plate_type: rowField('plate_type') }),
  text: Object.freeze(['symbol', 'name', 'sc_name', 'tc_name', 'plate_code', 'plate_name', 'plate_sc_name', 'plate_tc_name', 'plate_type']),
  optional: ownerPlateOptional, params: Object.freeze({}), series_limit: 600,
});
export function describeMoomooOwnerPlate() {
  return structuredClone({ tool: 'quote_owner_plate', route: ownerPlateRoute, ...ownerPlateShape });
}

export function buildMoomooOwnerPlateArguments(tool, inputs) {
  check(tool === 'quote_owner_plate', 'UNSUPPORTED');
  only(inputs, ['symbol']);
  symbol(inputs.symbol);
  return { symbol: inputs.symbol };
}

export function companyRequest(tool, inputs, path) {
  const code = symbol(inputs.symbol), query = new URLSearchParams();
  if (tool === 'quote_company_executive_background') {
    only(inputs, ['symbol', 'leader_name']);
    check(typeof inputs.leader_name === 'string' && inputs.leader_name.length > 0 && inputs.leader_name.length <= 100);
    query.set('leader_name', inputs.leader_name);
  } else if (tool === 'quote_company_executives') only(inputs, ['symbol']);
  else {
    only(inputs, ['symbol', 'limit', 'next_key', 'currency_code', 'financial_type']);
    if (Object.hasOwn(inputs, 'limit')) query.set('limit', integer(inputs.limit, 1, 100));
    if (Object.hasOwn(inputs, 'next_key')) {
      check(typeof inputs.next_key === 'string' && inputs.next_key.length <= 1000);
      if (inputs.next_key) query.set('next_key', inputs.next_key);
    }
    if (Object.hasOwn(inputs, 'currency_code')) {
      check(typeof inputs.currency_code === 'string' && inputs.currency_code.length <= 10 && /^[A-Z]*$/.test(inputs.currency_code));
      if (inputs.currency_code) query.set('currency_code', inputs.currency_code);
    }
    if (Object.hasOwn(inputs, 'financial_type')) {
      check([7, 102].includes(inputs.financial_type)); query.set('financial_type', inputs.financial_type);
    }
  }
  const requestPath = path.replace('{symbol}', encodeURIComponent(code));
  return { method: 'GET', path: query.size ? requestPath + '?' + query : requestPath };
}

function companyInteger(value) {
  const text = value instanceof WireNumber ? value.source : value;
  check((typeof text === 'number' && Number.isSafeInteger(text)) ||
    (typeof text === 'string' && /^\d+$/.test(text) && Number.isSafeInteger(Number(text))), 'INVALID_PAGE');
  return Number(text);
}

function companyTextAmount(value) {
  if (value instanceof WireNumber) return decimal(value);
  return string(value);
}

function executiveRow(source, code) {
  check(source && typeof source === 'object' && !Array.isArray(source), 'INVALID_PAGE');
  const row = { symbol: code, leader_name: string(source.leader_name) };
  const textFields = ['display_leader_name', 'position_name', 'leader_gender', 'leader_age', 'highest_education',
    'begin_date_str', 'issue_date_str', 'annual_salary_currency'];
  for (const key of textFields) if (Object.hasOwn(source, key))
    row[key] = source[key] === null ? null : string(source[key]);
  for (const key of ['begin_date', 'issue_date']) if (Object.hasOwn(source, key))
    row[key] = source[key] === null ? null : companyInteger(source[key]);
  for (const key of ['shares', 'annual_salary']) if (Object.hasOwn(source, key))
    row[key] = source[key] === null ? null : companyTextAmount(source[key]);
  return row;
}

function operationalEfficiencyRow(source, code, currency) {
  check(source && typeof source === 'object' && !Array.isArray(source), 'INVALID_PAGE');
  const row = { symbol: code, currency_code: currency,
    fiscal_year: companyInteger(source.fiscal_year), financial_type: companyInteger(source.financial_type),
    period_text: string(source.period_text), end_date: companyInteger(source.end_date),
    end_date_str: marketDate(source.end_date_str), employee_num: companyInteger(source.employee_num) };
  const amounts = ['employee_num_yoy', 'income_per_capita', 'income_per_capita_yoy', 'profit_per_capita',
    'profit_per_capita_yoy', 'net_profit_per_capita', 'net_profit_per_capita_yoy'];
  for (const key of amounts) row[key] = source[key] == null ? null : decimal(source[key]);
  return row;
}

export function companyPage(tool, inputs, response) {
  const data = response.data, code = symbol(inputs.symbol);
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  if (tool === 'quote_company_executive_background') {
    check(typeof data.brief_background === 'string', 'INVALID_PAGE');
    return { rows: [{ symbol: code, leader_name: inputs.leader_name, brief_background: data.brief_background }] };
  }
  if (tool === 'quote_company_executives') {
    check(Array.isArray(data.executives), 'INVALID_PAGE');
    return { rows: data.executives.map(item => executiveRow(item, code)) };
  }
  check(typeof data.currency_code === 'string' && /^[A-Z]{3}$/.test(data.currency_code) &&
    Array.isArray(data.item_list) && data.item_list.length <= (inputs.limit ?? 10), 'INVALID_PAGE');
  const financialType = inputs.financial_type ?? 7;
  const rows = data.item_list.map(item => operationalEfficiencyRow(item, code, data.currency_code));
  check(rows.every(row => financialType === 7 ? row.financial_type === 7 : [1, 5, 6, 7, 70, 71].includes(row.financial_type)), 'INVALID_PAGE');
  const page = response.pagination;
  check(page && typeof page.has_more === 'boolean', 'INVALID_PAGE');
  const cursor = page.next_key == null ? '' : string(page.next_key);
  check(cursor.length <= 1000 && !/[\u0000-\u001f\u007f]/u.test(cursor) && (!page.has_more || cursor.length > 0), 'INVALID_PAGE');
  return { rows, pagination: { has_more: page.has_more, next_page_token: page.has_more ? cursor : null } };
}

export function ownerPlatePage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  const rows = array(data.sectors, 600).map(sector => {
    check(sector && typeof sector === 'object' && !Array.isArray(sector), 'INVALID_PAGE');
    const row = { symbol: inputs.symbol, name: string(sector.name) };
    for (const key of ['sc_name', 'tc_name']) if (Object.hasOwn(sector, key)) row[key] = string(sector[key]);
    row.plate_code = string(sector.plate_code);
    row.plate_name = string(sector.plate_name);
    for (const key of ['plate_sc_name', 'plate_tc_name']) if (Object.hasOwn(sector, key)) row[key] = string(sector[key]);
    row.plate_type = sector.plate_type;
    check(['INDUSTRY', 'CONCEPT', 'OTHER'].includes(row.plate_type), 'INVALID_PAGE');
    return row;
  });
  completePage(response.pagination);
  return { rows };
}
