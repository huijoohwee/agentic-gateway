import { WireNumber, check, completePage, decimal, integer, only, root } from './moomoo-rest-wire.mjs';

export const indicatorRoutes = Object.freeze({
  rest_indicator_backtest: 'GET ' + root + '{symbol}/indicator-backtest',
  rest_indicator_polarity: 'GET ' + root + '{symbol}/indicator-polarity',
});

const periods = Object.freeze(['DAY_1', 'HOUR_1', 'MINUTE_1']);
const polarities = Object.freeze(['SEVERELY_OVER_BOUGHT', 'OVER_BOUGHT', 'NEUTRAL', 'OVER_SOLD', 'SEVERELY_OVER_SOLD']);
const errors = Object.freeze({
  [-3]: 'INVALID_PARAMETER',
  [-7]: 'INVALID_SYMBOL',
  [-8]: 'UNSUPPORTED',
  [-9]: 'PERMISSION_DENIED',
  [-10]: 'NO_DATA',
  [-11]: 'RATE_LIMITED',
});
const itemLimit = 15;
const valueLimit = 600;
const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;

function readIndicatorWire(wire) {
  check(typeof wire === 'string' && wire.length <= 480000 && new TextEncoder().encode(wire).length <= 480000, 'INVALID_WIRE');
  try {
    return JSON.parse(wire, (key, value, context) => {
      if (typeof value !== 'number') return value;
      check(typeof context?.source === 'string', 'PRECISION_UNKNOWN');
      return new WireNumber(context.source);
    });
  } catch (error) { if (error.code) throw error; check(false, 'INVALID_WIRE'); }
}
function whole(value, min, max, code = 'INVALID_PARAMETER') {
  check(value instanceof WireNumber || Number.isSafeInteger(value), code);
  const text = value instanceof WireNumber ? value.source : value;
  check(typeof text === 'string' && /^-?\d+$/.test(text) || Number.isSafeInteger(text), code);
  const number = Number(text);
  check(Number.isSafeInteger(number) && number >= min && number <= max, code);
  return number;
}

function symbol(value) {
  check(typeof value === 'string' && value.length <= 32 && symbolPattern.test(value));
  return value;
}
function period(value) {
  check(periods.includes(value));
  return value;
}
function polarity(value) {
  check(polarities.includes(value));
  return value;
}
function indicatorInputs(tool, inputs) {
  check(typeof tool === 'string' && Object.hasOwn(indicatorRoutes, tool), 'UNSUPPORTED');
  if (tool === 'rest_indicator_backtest') {
    only(inputs, ['symbol', 'indicator_id', 'polarity', 'period']);
    const result = { symbol: symbol(inputs.symbol), indicator_id: integer(inputs.indicator_id, 1, itemLimit) };
    if (Object.hasOwn(inputs, 'polarity')) result.polarity = polarity(inputs.polarity);
    if (Object.hasOwn(inputs, 'period')) result.period = period(inputs.period);
    return result;
  }
  only(inputs, ['symbol', 'period']);
  const result = { symbol: symbol(inputs.symbol) };
  if (Object.hasOwn(inputs, 'period')) result.period = period(inputs.period);
  return result;
}

export function buildMoomooIndicatorRequest(tool, inputs) {
  const parameters = indicatorInputs(tool, inputs);
  const [method, path] = indicatorRoutes[tool].split(' ');
  const query = new URLSearchParams();
  if (tool === 'rest_indicator_backtest') query.set('indicator_id', String(parameters.indicator_id));
  for (const key of ['polarity', 'period']) if (Object.hasOwn(parameters, key)) query.set(key, parameters[key]);
  return { method, path: path.replace('{symbol}', encodeURIComponent(parameters.symbol)) + (query.size ? '?' + query : '') };
}

function response(tool, inputs, wire) {
  buildMoomooIndicatorRequest(tool, inputs);
  const value = readIndicatorWire(wire);
  const retCode = whole(value?.ret_code, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  if (retCode !== 0) check(false, errors[retCode] ?? 'PROVIDER_ERROR');
  completePage(value.pagination);
  check(value.data && typeof value.data === 'object' && !Array.isArray(value.data), 'INVALID_PAGE');
  return value.data;
}
function probability(value) {
  const text = decimal(value);
  check(Number(text) >= 0 && Number(text) <= 100, 'INVALID_PAGE');
  return text;
}
function backtestRow(inputs, data) {
  const row = {
    symbol: inputs.symbol,
    indicator_id: inputs.indicator_id,
    polarity: inputs.polarity ?? 'OVER_SOLD',
    period: inputs.period ?? 'DAY_1',
    occurs_total: whole(data.occurs_total, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    occurs_up: whole(data.occurs_up, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    occurs_down: whole(data.occurs_down, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE'),
    probability_up: probability(data.probability_up),
    probability_down: probability(data.probability_down),
    avg_change_pct: decimal(data.avg_change_pct),
    max_up_pct: decimal(data.max_up_pct),
    max_down_pct: decimal(data.max_down_pct),
  };
  const counted = row.occurs_up + row.occurs_down;
  check(Number.isSafeInteger(counted) && counted <= row.occurs_total, 'INVALID_PAGE');
  return row;
}
function indicatorItem(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  check(typeof item.indicator_name === 'string' && item.indicator_name.length > 0 && item.indicator_name.length <= 256, 'INVALID_PAGE');
  check(polarities.includes(item.polarity), 'INVALID_PAGE');
  check(Array.isArray(item.values) && item.values.length <= valueLimit, 'INVALID_PAGE');
  return {
    indicator_id: whole(item.indicator_id, 1, itemLimit, 'INVALID_PAGE'),
    indicator_name: item.indicator_name,
    polarity: item.polarity,
    values: item.values.map(decimal),
  };
}
function polarityRow(inputs, data) {
  check(Array.isArray(data.items) && data.items.length <= itemLimit, 'INVALID_PAGE');
  const items = data.items.map(indicatorItem);
  check(new Set(items.map(item => item.indicator_id)).size === items.length, 'INVALID_PAGE');
  return {
    symbol: inputs.symbol,
    period: inputs.period ?? 'DAY_1',
    overall_score: decimal(data.overall_score),
    update_time: whole(data.update_time, 0, 8640000000000000, 'INVALID_PAGE'),
    items,
  };
}

export function projectMoomooIndicatorResponse(tool, inputs, wire) {
  const data = response(tool, inputs, wire);
  return { rows: [tool === 'rest_indicator_backtest' ? backtestRow(inputs, data) : polarityRow(inputs, data)] };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
const backtestDecimals = Object.freeze(['probability_up', 'probability_down', 'avg_change_pct', 'max_up_pct', 'max_down_pct']);
const indicatorItemShape = Object.freeze({
  fields: Object.freeze(rowFields(['indicator_id', 'indicator_name', 'polarity', 'values'])),
  text: Object.freeze(['indicator_name', 'polarity']),
  integers: Object.freeze(['indicator_id']),
  decimal_arrays: Object.freeze(['values']),
  series_limit: itemLimit,
  value_limit: valueLimit,
});
const shapes = Object.freeze({
  rest_indicator_backtest: Object.freeze({
    rows_path: Object.freeze(['data']),
    single_row: true,
    fields: Object.freeze({
      symbol: inputField('symbol'), indicator_id: inputField('indicator_id'), polarity: inputField('polarity'), period: inputField('period'),
      ...rowFields(['occurs_total', 'occurs_up', 'occurs_down', ...backtestDecimals]),
    }),
    text: Object.freeze(['symbol', 'polarity', 'period']),
    integers: Object.freeze(['indicator_id', 'occurs_total', 'occurs_up', 'occurs_down']),
    decimal_text: backtestDecimals,
    params: Object.freeze({
      indicator_id: Object.freeze({ integer: Object.freeze([1, itemLimit]) }),
      polarity: Object.freeze({ enum: polarities }),
      period: Object.freeze({ enum: periods }),
    }),
    series_limit: 1,
  }),
  rest_indicator_polarity: Object.freeze({
    rows_path: Object.freeze(['data']),
    single_row: true,
    fields: Object.freeze({
      symbol: inputField('symbol'), period: inputField('period'), overall_score: rowField('overall_score'),
      update_time: rowField('update_time'), items: rowField('items'),
    }),
    text: Object.freeze(['symbol', 'period']),
    integers: Object.freeze(['update_time']),
    decimal_text: Object.freeze(['overall_score']),
    nested: Object.freeze({ items: indicatorItemShape }),
    params: Object.freeze({ period: Object.freeze({ enum: periods }) }),
    series_limit: 1,
  }),
});

export function describeMoomooIndicators(tool) {
  check(typeof tool === 'string' && Object.hasOwn(shapes, tool), 'UNSUPPORTED');
  return structuredClone({ tool, route: indicatorRoutes[tool], ...shapes[tool] });
}
