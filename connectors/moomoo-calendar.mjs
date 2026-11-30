import { check, cursorPagination, integer, marketDate, opaqueCursor, only, root, string } from './moomoo-rest-wire.mjs';

const hot = 'quote_economic_calendar_hot';
const search = 'quote_economic_calendar_search';
const nativeEvent = tool => tool === hot || tool === search;
const economic = tool => tool === 'rest_economic_calendar_list' || nativeEvent(tool);

export const calendarRoutes = Object.freeze({
  rest_dividend_calendar: 'GET ' + root + 'dividend-calendar',
  rest_economic_calendar_list: 'GET ' + root + 'economic-calendar/list',
  [hot]: 'GET ' + root + 'economic-calendar/hot',
  [search]: 'GET ' + root + 'economic-calendar/search',
});
const markets = ['HK', 'US', 'SG', 'JP', 'MY', 'CN', 'CA', 'AU'];
const tabs = ['ECONOMIC_DATA', 'ECONOMIC_EVENT', 'HOLIDAY', 'SELECTION'];

function nativeCalendarRequest(tool, inputs, path) {
  const hotTool = tool === hot;
  const selectors = hotTool ? ['limit', 'next_key', 'date', 'timezone'] : ['keyword', 'search_type', 'limit', 'next_key', 'time_order_type'];
  only(inputs, selectors);
  const query = new URLSearchParams();
  if (hotTool) {
    if (Object.hasOwn(inputs, 'limit')) query.set('limit', integer(inputs.limit, 1, 20));
    if (Object.hasOwn(inputs, 'next_key')) {
      check(opaqueCursor(inputs.next_key, 20));
      if (inputs.next_key) query.set('next_key', inputs.next_key);
    }
    if (Object.hasOwn(inputs, 'date')) {
      check(typeof inputs.date === 'string' && /^\d{8}$/.test(inputs.date));
      marketDate(inputs.date.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'), 'INVALID_PARAMETER');
      query.set('date', inputs.date);
    }
    if (Object.hasOwn(inputs, 'timezone')) {
      check(opaqueCursor(inputs.timezone, 128) && inputs.timezone.length > 0);
      query.set('timezone', inputs.timezone);
    }
  } else {
    check(typeof inputs.keyword === 'string' && inputs.keyword.length >= 1 && inputs.keyword.length <= 200);
    query.set('keyword', inputs.keyword);
    query.set('search_type', integer(inputs.search_type, 1, 4));
    if (Object.hasOwn(inputs, 'limit')) query.set('limit', integer(inputs.limit, 1, 30));
    if (Object.hasOwn(inputs, 'next_key')) {
      check(opaqueCursor(inputs.next_key, 20));
      if (inputs.next_key) query.set('next_key', inputs.next_key);
    }
    if (Object.hasOwn(inputs, 'time_order_type')) query.set('time_order_type', integer(inputs.time_order_type, 0, 1));
  }
  return { method: 'GET', path: path + '?' + query };
}

export function calendarRequest(tool, inputs, path) {
  if (nativeEvent(tool)) return nativeCalendarRequest(tool, inputs, path);
  const events = economic(tool);
  const selectors = events ? ['begin_date', 'end_date', 'tab_type', 'market', 'star', 'only_focus'] : ['market', 'date'];
  only(inputs, [...selectors, 'page_size', 'page_flag']);
  if (events) {
    check(typeof inputs.begin_date === 'string');
    marketDate(inputs.begin_date, 'INVALID_PARAMETER');
    if (inputs.end_date !== undefined && inputs.end_date !== '') {
      check(typeof inputs.end_date === 'string' && marketDate(inputs.end_date, 'INVALID_PARAMETER') >= inputs.begin_date);
    }
    if (Object.hasOwn(inputs, 'tab_type')) check(tabs.includes(inputs.tab_type));
    if (Object.hasOwn(inputs, 'market')) check([...markets, 'ALL', 'KR'].includes(inputs.market));
    if (Object.hasOwn(inputs, 'star')) integer(inputs.star, 0, 5);
    if (Object.hasOwn(inputs, 'only_focus')) check(typeof inputs.only_focus === 'boolean');
  } else {
    check(markets.includes(inputs.market) && typeof inputs.date === 'string');
    marketDate(inputs.date, 'INVALID_PARAMETER');
  }
  if (Object.hasOwn(inputs, 'page_size')) integer(inputs.page_size, 1, events ? 100 : 200);
  if (Object.hasOwn(inputs, 'page_flag')) check(opaqueCursor(inputs.page_flag, events ? 128 : 64));
  const query = new URLSearchParams();
  for (const key of [...selectors, 'page_size', 'page_flag']) if (Object.hasOwn(inputs, key)) query.set(key, inputs[key]);
  return { method: 'GET', path: path + '?' + query };
}

function dividend(row, inputs) {
  const code = string(row.code);
  const market = code.split('.')[0];
  check(/^[A-Z]+\.[A-Za-z0-9_.-]+$/.test(code) && (market === inputs.market || (inputs.market === 'CN' && ['SH', 'SZ', 'BJ'].includes(market))), 'SECURITY_MISMATCH');
  check(row.ex_date === inputs.date, 'DATE_RANGE_MISMATCH');
  const date = value => value === '' || value == null ? value ?? null : marketDate(string(value));
  return { code, name: string(row.name), statement: string(row.statement), record_date: date(row.record_date),
    ex_date: row.ex_date, dividend_payable_date: date(row.dividend_payable_date) };
}
function event(row, inputs) {
  const timestamp = integer(row.timestamp, 0, Math.floor((8.64e15 - 28_800_000) / 1000), 'INVALID_PAGE');
  const day = new Date(timestamp * 1000 + 28_800_000).toISOString().slice(0, 10);
  check(day >= inputs.begin_date && day <= (inputs.end_date || inputs.begin_date), 'DATE_RANGE_MISMATCH');
  const star = integer(row.star, 0, 5, 'INVALID_PAGE');
  check(!inputs.star || inputs.star === star, 'INVALID_PAGE');
  // Published examples use integer type codes. Keep the wire value without guessing the enum.
  const kind = typeof row.item_type === 'string' ? string(row.item_type) : integer(row.item_type, 0, 2147483647, 'INVALID_PAGE');
  const result = { article_id: string(row.article_id), item_type: kind, title: string(row.title), timestamp, country: string(row.country), star };
  for (const key of ['previous', 'consensus', 'actual', 'detail_url']) if (Object.hasOwn(row, key)) result[key] = string(row[key]);
  if (Object.hasOwn(row, 'is_focus')) { check(typeof row.is_focus === 'boolean', 'INVALID_PAGE'); result.is_focus = row.is_focus; }
  check(!inputs.only_focus || result.is_focus === true, 'INVALID_PAGE');
  return result;
}

const nativeEventText = ['event_text', 'previous', 'predictive', 'announce', 'currency', 'unit', 'detail_url'];
function nativeCalendarRow(row) {
  check(row && typeof row === 'object' && !Array.isArray(row), 'INVALID_PAGE');
  const result = Object.fromEntries(nativeEventText.map(key => [key, string(row[key])]));
  result.star = integer(row.star, 0, 5, 'INVALID_PAGE');
  result.event_time = integer(row.event_time, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  result.country = integer(row.country, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  result.unique_id = integer(row.unique_id, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE');
  return result;
}

function nativeCalendarPage(tool, inputs, response) {
  const rows = response.data;
  check(Array.isArray(rows) && rows.length <= (inputs.limit ?? (tool === hot ? 10 : 20)), 'INVALID_PAGE');
  const page = response.pagination;
  check(page && typeof page.has_more === 'boolean', 'INVALID_PAGE');
  const cursor = page.next_key == null ? '' : string(page.next_key);
  check(opaqueCursor(cursor, 20), 'INVALID_PAGE');
  check(page.has_more ? cursor.length > 0 && cursor !== '-1' && cursor !== (inputs.next_key ?? '') && rows.length > 0
    : cursor === '' || cursor === '-1', 'INVALID_PAGE');
  return { rows: rows.map(nativeCalendarRow),
    pagination: { has_more: page.has_more, next_page_token: page.has_more ? cursor : null } };
}

export function calendarPage(tool, inputs, response) {
  if (nativeEvent(tool)) return nativeCalendarPage(tool, inputs, response);
  const events = economic(tool), items = response.data?.items, page = response.pagination;
  check(Array.isArray(items) && items.length <= (inputs.page_size ?? 50), 'INVALID_PAGE');
  const pagination = cursorPagination(page, inputs.page_flag, events ? 128 : 64);
  const rows = items.map(row => {
    check(row !== null && typeof row === 'object' && !Array.isArray(row), 'INVALID_PAGE');
    return events ? event(row, inputs) : dividend(row, inputs);
  });
  return { rows, pagination };
}

const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const nativeFields = Object.freeze(Object.fromEntries([...nativeEventText, 'star', 'event_time', 'country', 'unique_id']
  .map(name => [name, rowField(name)])));
const nativeText = Object.freeze(nativeEventText);
const nativeIntegers = Object.freeze(['star', 'event_time', 'country', 'unique_id']);
const calendarShapes = Object.freeze({
  [hot]: Object.freeze({ rows_path: Object.freeze([]), fields: nativeFields, text: nativeText, integers: nativeIntegers,
    params: Object.freeze({ limit: Object.freeze({ integer: Object.freeze([1, 20]) }),
      next_key: Object.freeze({ length: Object.freeze([0, 20]) }), date: Object.freeze({ length: Object.freeze([8, 8]) }),
      timezone: Object.freeze({ length: Object.freeze([1, 128]) }) }),
    default_page_size: 10, pagination: Object.freeze(['pagination']), pagination_mode: 'next_key', cursor_limit: 20,
    row_limit: Object.freeze({ input: 'limit', fallback: 10 }) }),
  [search]: Object.freeze({ rows_path: Object.freeze([]), fields: nativeFields, text: nativeText, integers: nativeIntegers,
    params: Object.freeze({ keyword: Object.freeze({ length: Object.freeze([1, 200]) }),
      search_type: Object.freeze({ enum: Object.freeze([1, 2, 3, 4]) }), limit: Object.freeze({ integer: Object.freeze([1, 30]) }),
      next_key: Object.freeze({ length: Object.freeze([0, 20]) }), time_order_type: Object.freeze({ enum: Object.freeze([0, 1]) }) }),
    default_page_size: 20, pagination: Object.freeze(['pagination']), pagination_mode: 'next_key', cursor_limit: 20,
    row_limit: Object.freeze({ input: 'limit', fallback: 20 }) }),
});

export function describeMoomooCalendar(tool) {
  const shape = calendarShapes[tool]; check(shape, 'UNSUPPORTED');
  return structuredClone({ tool, route: calendarRoutes[tool], ...shape });
}
