import { check, completePage, decimal, integer, marketDate, only, root, string } from './moomoo-rest-wire.mjs';

export const corporateActionsRoutes = Object.freeze({
  quote_corporate_actions_stock_splits: 'GET ' + root + '{symbol}/corporate-actions/splits',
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

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
const allDates = [...dates, ...optionalDates];
const dateStrs = allDates.map(key => key + '_str');
// Reviewed shape record for the advertised MCP tool. The MCP argument set is the public register
// parameter (symbol); no request cursor is advertised, so the event list is a complete page.
const corporateShapes = Object.freeze({
  quote_corporate_actions_stock_splits: Object.freeze({ rows_path: Object.freeze(['split_list']),
    fields: Object.freeze({ symbol: inputField('symbol'), ...rowFields([...allDates, ...dateStrs, ...text, 'new_trade_unit', ...decimals]) }),
    text: Object.freeze(['symbol', ...text, ...dateStrs]), integers: Object.freeze([...allDates, 'new_trade_unit']),
    decimal_text: Object.freeze([...decimals]), nullable: Object.freeze([...optionalDates, ...optionalDates.map(key => key + '_str')]),
    params: Object.freeze({}) }),
});
export function describeMoomooCorporateActions(tool) {
  const shape = corporateShapes[tool]; check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: corporateActionsRoutes[tool], ...shape });
}