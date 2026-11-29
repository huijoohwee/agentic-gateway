import { check, completePage, decimal, integer, marketDate, only, root } from './moomoo-rest-wire.mjs';

export const analystConsensusRoutes = Object.freeze({
  quote_research_analyst_consensus: 'GET ' + root + '{symbol}/research/analyst-consensus',
});
const ratios = ['strong_buy', 'buy', 'hold', 'underperform', 'sell'];
const prices = ['average', 'highest', 'lowest'];
const optional = ['num_of_target_analysts'];
export const consensusNumbers = new Set([...ratios, ...prices]);
// The provider reports update_time as a seconds-level timestamp, distinct from the millisecond capital clocks.
const seconds = (n, code) => integer(n, 0, 8640000000000, code);

export function consensusRequest(inputs, path, symbol) {
  only(inputs, ['symbol']);
  return { method: 'GET', path: path.replace('{symbol}', encodeURIComponent(symbol(inputs.symbol))) };
}

function amounts(record, names) {
  return Object.fromEntries(names.map(key => [key, decimal(record[key])]));
}
export function consensusPage(inputs, response) {
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  completePage(response.pagination);
  const row = { symbol: inputs.symbol,
    rating: integer(data.rating, 1, 5, 'INVALID_PAGE'),
    total: integer(data.total, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    ...amounts(data, [...ratios, ...prices]),
    update_time: seconds(data.update_time, 'INVALID_PAGE'),
    update_time_str: marketDate(data.update_time_str) };
  for (const key of optional) if (Object.hasOwn(data, key))
    row[key] = integer(data[key], 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  return { rows: [row] };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
// Reviewed shape record for the advertised MCP tool. The MCP argument set is the public register
// parameter (symbol); the aggregate carries no pagination and the target analyst count is optional.
const consensusShapes = Object.freeze({
  quote_research_analyst_consensus: Object.freeze({ rows_path: Object.freeze([]), single_row: true,
    fields: Object.freeze({ symbol: inputField('symbol'), rating: rowField('rating'), total: rowField('total'),
      ...rowFields([...ratios, ...prices]), num_of_target_analysts: rowField('num_of_target_analysts'),
      update_time: rowField('update_time'), update_time_str: rowField('update_time_str') }),
    text: Object.freeze(['symbol', 'update_time_str']),
    integers: Object.freeze(['rating', 'total', 'num_of_target_analysts', 'update_time']),
    decimal_text: Object.freeze([...ratios, ...prices]), nullable: Object.freeze([...optional]),
    params: Object.freeze({}) }),
});
export function describeMoomooAnalystConsensus(tool) {
  const shape = consensusShapes[tool]; check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: analystConsensusRoutes[tool], ...shape });
}