import { WireNumber, check, completePage, decimal, only, root } from './moomoo-rest-wire.mjs';

export const rtDataRoutes = Object.freeze({
  quote_rt_data: 'GET ' + root + '{symbol}/rt-data',
});

const requestSections = Object.freeze(['NORMAL', 'FULL', 'PREMARKET', 'AFTERHOURS', 'HK_DARK', 'OVERNIGHT']);
const tradeSections = new Set(['AUCTION', 'MORNING', 'AFTERNOON', 'NIGHT', 'US_PREMARKET', 'US_AFTERHOURS',
  'HK_DARK', 'FUT_PART1', 'FUT_PART2', 'STIB_AFTERHOURS', 'US_OVERNIGHT', 'US_REGULAR', 'DEFAULT',
  'REGULAR', 'US_INDEX_OPT_REGULAR', 'US_INDEX_OPT_GLOBAL', 'US_INDEX_OPT_CURB', 'JP_INDEX_OPT_NIGHT',
  'JP_INDEX_OPT_REGULAR']);
const sectionLimit = 24;
const pointLimit = 5000;
const totalPointLimit = 12000;
const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;

function readRtDataWire(wire) {
  check(typeof wire === 'string' && wire.length <= 4000000 && new TextEncoder().encode(wire).length <= 4000000, 'INVALID_WIRE');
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

function requestSection(value) {
  check(requestSections.includes(value));
  return value;
}

function text(value, max = 256) {
  check(typeof value === 'string' && value.length <= max, 'INVALID_PAGE');
  return value;
}

function rtDataInputs(inputs) {
  only(inputs, ['symbol', 'request_section']);
  const result = { symbol: symbol(inputs.symbol) };
  if (Object.hasOwn(inputs, 'request_section')) result.request_section = requestSection(inputs.request_section);
  return result;
}

export function buildMoomooRtDataArguments(tool, inputs) {
  check(tool === 'quote_rt_data', 'UNSUPPORTED');
  return rtDataInputs(inputs);
}

export function buildMoomooRtDataRequest(tool, inputs) {
  const parameters = buildMoomooRtDataArguments(tool, inputs);
  const [method, path] = rtDataRoutes[tool].split(' ');
  const query = new URLSearchParams();
  if (parameters.request_section) query.set('request_section', parameters.request_section);
  return { method, path: path.replace('{symbol}', encodeURIComponent(parameters.symbol)) + (query.size ? '?' + query : '') };
}

function scaledVolume(raw, precision) {
  const digits = String(raw);
  if (precision === 0) return digits;
  const point = digits.length - precision;
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits;
  return digits.slice(0, point) + '.' + digits.slice(point);
}

function point(value, precision) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_PAGE');
  const rawVolume = whole(value.volume, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  return {
    time: whole(value.time, 0, 8640000000000000, 'INVALID_PAGE'),
    open: decimal(value.open),
    high: decimal(value.high),
    low: decimal(value.low),
    cur_price: decimal(value.cur_price),
    raw_volume: rawVolume,
    volume: scaledVolume(rawVolume, precision),
    turnover: decimal(value.turnover),
  };
}

function section(value, inputs, precision) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_PAGE');
  check(value.code === inputs.symbol, 'SECURITY_MISMATCH');
  check(tradeSections.has(value.trade_section), 'INVALID_PAGE');
  check(Array.isArray(value.point_list) && value.point_list.length <= pointLimit, 'INVALID_PAGE');
  const row = {
    symbol: inputs.symbol,
    request_section: inputs.request_section ?? 'NORMAL',
    code: value.code,
    name: text(value.name),
    trade_section: value.trade_section,
    last_close: decimal(value.last_close),
    point_list: value.point_list.map(item => point(item, precision)),
    volume_precision: precision,
  };
  for (const key of ['sc_name', 'tc_name']) if (Object.hasOwn(value, key)) row[key] = text(value[key]);
  return row;
}

export function projectMoomooRtDataResponse(tool, inputs, wire) {
  buildMoomooRtDataArguments(tool, inputs);
  const response = readRtDataWire(wire);
  const retCode = whole(response?.ret_code, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  if (retCode !== 0) check(false, retCode === -3 ? 'INVALID_PARAMETER' : 'PROVIDER_ERROR');
  completePage(response.pagination);
  check(response.data && typeof response.data === 'object' && !Array.isArray(response.data), 'INVALID_PAGE');
  check(Array.isArray(response.data.section_list) && response.data.section_list.length <= sectionLimit, 'INVALID_PAGE');
  const precision = whole(response.data.volume_precision, 0, 18, 'INVALID_PAGE');
  const rows = response.data.section_list.map(item => section(item, inputs, precision));
  check(new Set(rows.map(row => row.trade_section)).size === rows.length, 'INVALID_PAGE');
  check(rows.reduce((total, row) => total + row.point_list.length, 0) <= totalPointLimit, 'INVALID_PAGE');
  for (const row of rows) check(new Set(row.point_list.map(item => item.time)).size === row.point_list.length, 'INVALID_PAGE');
  return { rows };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const pointShape = Object.freeze({
  fields: Object.freeze({
    time: rowField('time'), open: rowField('open'), high: rowField('high'), low: rowField('low'),
    cur_price: rowField('cur_price'), raw_volume: rowField('raw_volume'), volume: rowField('volume'), turnover: rowField('turnover'),
  }),
  text: Object.freeze([]),
  integers: Object.freeze(['time', 'raw_volume']),
  decimal_text: Object.freeze(['open', 'high', 'low', 'cur_price', 'volume', 'turnover']),
  series_limit: pointLimit,
});
const shape = Object.freeze({
  rows_path: Object.freeze(['data', 'section_list']),
  fields: Object.freeze({
    symbol: inputField('symbol'), request_section: inputField('request_section'), code: rowField('code'), name: rowField('name'),
    sc_name: rowField('sc_name'), tc_name: rowField('tc_name'), trade_section: rowField('trade_section'),
    last_close: rowField('last_close'), point_list: rowField('point_list'), volume_precision: rowField('volume_precision'),
  }),
  text: Object.freeze(['symbol', 'request_section', 'code', 'name', 'sc_name', 'tc_name', 'trade_section']),
  optional: Object.freeze(['sc_name', 'tc_name']),
  integers: Object.freeze(['volume_precision']),
  decimal_text: Object.freeze(['last_close']),
  nested: Object.freeze({ point_list: pointShape }),
  params: Object.freeze({ request_section: Object.freeze({ enum: requestSections }) }),
  series_limit: sectionLimit,
  total_point_limit: totalPointLimit,
});

export function describeMoomooRtData() {
  return structuredClone({ tool: 'quote_rt_data', route: rtDataRoutes.quote_rt_data, ...shape });
}
