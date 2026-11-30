import { check, completePage, decimal, marketDate, only, readWire, root, string } from './moomoo-rest-wire.mjs';

export const marketSnapshotRoutes = Object.freeze({
  quote_market_snapshot: 'POST ' + root + 'snapshot',
});

const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;
const requiredFields = ['code', 'name', 'update_time', 'data_date', 'last_price', 'open_price', 'high_price',
  'low_price', 'prev_close_price', 'volume', 'turnover', 'suspension'];
const textFields = ['sec_status', 'dark_status', 'option_type', 'option_area_type', 'trust_assetClass'];
const decimalFields = [
  'last_price', 'open_price', 'high_price', 'low_price', 'prev_close_price', 'close_price_5min',
  'close_price_15min', 'close_price_5day', 'close_price_10day', 'close_price_20day', 'close_price_60day',
  'close_price_120day', 'close_price_250day', 'close_price_month', 'close_price_year', 'close_price_3year',
  'turnover', 'turnover_rate', 'amplitude', 'volume_ratio', 'bid_ask_ratio', 'bid_price', 'ask_price',
  'price_spread', 'highest52weeks_price', 'lowest52weeks_price', 'highest_history_price',
  'lowest_history_price', 'total_market_val', 'circular_market_val', 'pe_ratio', 'pe_ttm_ratio', 'pb_ratio',
  'dividend_ttm', 'dividend_ratio_ttm', 'dividend_lfy', 'dividend_lfy_ratio', 'net_asset',
  'net_asset_per_share', 'net_profit', 'ey_ratio', 'earning_per_share', 'beta', 'avg_price', 'trust_aum',
  'trust_dividend_yield', 'trust_netAssetValue', 'trust_premium', 'option_strike_price',
  'option_implied_volatility', 'delta', 'gamma', 'vega', 'theta', 'rho', 'option_contract_nominal_value',
  'option_owner_lot_multiplier', 'future_last_settle_price', 'pre_price', 'pre_high_price', 'pre_low_price',
  'pre_turnover', 'pre_change_val', 'pre_change_rate', 'pre_amplitude', 'after_price', 'after_high_price',
  'after_low_price', 'after_turnover', 'after_change_val', 'after_change_rate', 'after_amplitude',
  'overnight_price', 'overnight_high_price', 'overnight_low_price', 'overnight_turnover',
  'overnight_change_val', 'overnight_change_rate', 'overnight_amplitude',
];
const integerFields = ['update_time', 'listing_date', 'lot_size', 'wrt_maturity_date', 'index_option_type',
  'option_expiry_date_distance'];
const integerTextFields = ['volume', 'bid_vol', 'ask_vol', 'issued_shares', 'outstanding_shares',
  'index_raise_count', 'index_fall_count', 'index_equal_count', 'wrt_end_trade', 'trust_outstanding_units',
  'option_contract_size', 'option_open_interest', 'option_net_open_interest', 'option_contract_multiplier',
  'future_position', 'future_position_change', 'pre_volume', 'after_volume', 'overnight_volume'];
const signedIntegerTextFields = new Set(['future_position_change']);
const booleanFields = ['equity_valid', 'index_valid', 'plate_valid', 'wrt_valid', 'trust_valid',
  'option_valid', 'future_valid', 'suspension'];
const optionalTextFields = ['sc_name', 'tc_name'];
const exactKeys = new Set([...decimalFields, ...integerFields, ...integerTextFields,
  'last_settle_price', 'position', 'position_change', 'settle_result', 'settle_value', 'settle_time',
  'open_interest', 'liquidity']);
const errors = Object.freeze({ [-3]: 'INVALID_PARAMETER', [-7]: 'INVALID_SYMBOL' });

function securityCode(value, error = 'INVALID_PARAMETER') {
  check(typeof value === 'string' && value.length <= 32 && symbolPattern.test(value), error);
  return value;
}

function codeList(value) {
  check(Array.isArray(value) && value.length >= 1 && value.length <= 400);
  const codes = value.map(item => securityCode(item));
  check(new Set(codes).size === codes.length);
  return codes;
}

function integerNumber(value) {
  const text = decimal(value);
  check(/^\d+$/.test(text), 'PRECISION_UNKNOWN');
  const number = Number(text);
  check(Number.isSafeInteger(number), 'PRECISION_UNKNOWN');
  return number;
}

function integerText(value, signed = false) {
  const text = decimal(value);
  check((signed ? /^-?\d+$/ : /^\d+$/).test(text), 'PRECISION_UNKNOWN');
  const number = BigInt(text);
  check(number >= (signed ? -9223372036854775808n : 0n) && number <= 9223372036854775807n, 'PRECISION_UNKNOWN');
  return text;
}

function boolean(value) {
  check(typeof value === 'boolean', 'INVALID_PAGE');
  return value;
}

function object(value) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_PAGE');
  return value;
}

function futureData(value) {
  const item = object(value);
  return {
    last_settle_price: decimal(item.last_settle_price),
    position: integerText(item.position),
    position_change: integerText(item.position_change, true),
  };
}

function eventContractData(value) {
  const item = object(value);
  return {
    settle_result: integerNumber(item.settle_result),
    settle_value: decimal(item.settle_value),
    settle_time: integerNumber(item.settle_time),
    open_interest: integerText(item.open_interest),
    liquidity: integerText(item.liquidity),
  };
}

function snapshotRow(item, requested) {
  const row = object(item);
  for (const key of requiredFields) check(Object.hasOwn(row, key), 'INVALID_PAGE');
  const code = securityCode(row.code, 'INVALID_PAGE');
  check(requested.has(code), 'SECURITY_MISMATCH');
  const result = {
    symbol: code,
    code,
    name: string(row.name),
    update_time: integerNumber(row.update_time),
    data_date: marketDate(row.data_date),
    last_price: decimal(row.last_price),
    open_price: decimal(row.open_price),
    high_price: decimal(row.high_price),
    low_price: decimal(row.low_price),
    prev_close_price: decimal(row.prev_close_price),
    volume: integerText(row.volume),
    turnover: decimal(row.turnover),
    suspension: boolean(row.suspension),
  };
  for (const key of optionalTextFields) if (Object.hasOwn(row, key)) result[key] = string(row[key]);
  for (const key of textFields) if (Object.hasOwn(row, key)) result[key] = string(row[key]);
  for (const key of decimalFields) if (Object.hasOwn(row, key)) result[key] = decimal(row[key]);
  for (const key of integerFields) if (Object.hasOwn(row, key)) result[key] = integerNumber(row[key]);
  for (const key of integerTextFields)
    if (Object.hasOwn(row, key)) result[key] = integerText(row[key], signedIntegerTextFields.has(key));
  for (const key of booleanFields) if (Object.hasOwn(row, key)) result[key] = boolean(row[key]);
  if (Object.hasOwn(row, 'future_ex_data')) result.future_ex_data = futureData(row.future_ex_data);
  if (Object.hasOwn(row, 'event_contract_ex_data')) result.event_contract_ex_data = eventContractData(row.event_contract_ex_data);
  return result;
}

export function buildMoomooMarketSnapshotArguments(tool, inputs) {
  check(tool === 'quote_market_snapshot', 'UNSUPPORTED');
  only(inputs, ['code_list']);
  return { code_list: codeList(inputs.code_list) };
}

export function buildMoomooMarketSnapshotRequest(tool, inputs) {
  check(tool === 'quote_market_snapshot', 'UNSUPPORTED');
  const [method, path] = marketSnapshotRoutes[tool].split(' ');
  return { method, path, body: buildMoomooMarketSnapshotArguments(tool, inputs) };
}

export function projectMoomooMarketSnapshotResponse(tool, inputs, wire) {
  const request = buildMoomooMarketSnapshotRequest(tool, inputs);
  const response = readWire(wire, exactKeys);
  check(Number.isSafeInteger(response?.ret_code), 'INVALID_PAGE');
  if (response.ret_code !== 0) check(false, errors[response.ret_code] ?? 'PROVIDER_ERROR');
  completePage(response.pagination);
  const data = object(response.data);
  check(Array.isArray(data.snapshot_list) && data.snapshot_list.length <= 400, 'INVALID_PAGE');
  const requested = new Set(request.body.code_list);
  const rows = data.snapshot_list.map(item => snapshotRow(item, requested));
  check(new Set(rows.map(row => row.code)).size === rows.length, 'INVALID_PAGE');
  return { rows };
}

const inputField = name => Object.freeze({ source: 'input', path: Object.freeze([name]) });
const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
const allFields = ['symbol', 'code', 'name', 'data_date', ...optionalTextFields, ...textFields, ...decimalFields,
  ...integerFields, ...integerTextFields, ...booleanFields, 'future_ex_data', 'event_contract_ex_data'];
const shape = Object.freeze({
  rows_path: Object.freeze(['snapshot_list']),
  fields: Object.freeze(rowFields(allFields)),
  params: Object.freeze({ code_list: Object.freeze({ string_array: Object.freeze({ min: 1, max: 400 }) }) }),
  required: Object.freeze(requiredFields),
  text: Object.freeze(['symbol', 'code', 'name', ...optionalTextFields, ...textFields, 'data_date']),
  decimal_text: Object.freeze(decimalFields),
  integers: Object.freeze(integerFields),
  integer_text: Object.freeze(integerTextFields),
  booleans: Object.freeze(booleanFields),
  optional: Object.freeze([...optionalTextFields, ...textFields, ...decimalFields.filter(key => !requiredFields.includes(key)),
    ...integerFields.filter(key => !requiredFields.includes(key)), ...integerTextFields.filter(key => !requiredFields.includes(key)),
    ...booleanFields.filter(key => !requiredFields.includes(key)), 'future_ex_data', 'event_contract_ex_data']),
  nested: Object.freeze({
    future_ex_data: Object.freeze({
      fields: Object.freeze(rowFields(['last_settle_price', 'position', 'position_change'])),
      decimal_text: Object.freeze(['last_settle_price']),
      integer_text: Object.freeze(['position', 'position_change']),
    }),
    event_contract_ex_data: Object.freeze({
      fields: Object.freeze(rowFields(['settle_result', 'settle_value', 'settle_time', 'open_interest', 'liquidity'])),
      decimal_text: Object.freeze(['settle_value']),
      integers: Object.freeze(['settle_result', 'settle_time']),
      integer_text: Object.freeze(['open_interest', 'liquidity']),
    }),
  }),
  series_limit: 400,
  input_binding: Object.freeze({ field: 'code', source: inputField('code_list') }),
});

export function describeMoomooMarketSnapshot() {
  return structuredClone({ tool: 'quote_market_snapshot', route: marketSnapshotRoutes.quote_market_snapshot, ...shape });
}
