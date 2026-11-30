import { check, completePage, integer, only, readWire, root, string } from './moomoo-rest-wire.mjs';

export const searchDiscoveryRoutes = Object.freeze({
  quote_community_search: 'GET ' + root + 'community-search',
  quote_search_hot_stocks: 'GET ' + root + 'search-hot-stocks',
  quote_search_hot_topics: 'GET ' + root + 'search-hot-topics',
});
const communityTypes = Object.freeze(['ALL', 'FEED', 'TOPIC', 'LIVE']);
const sortTypes = Object.freeze(['TIME', 'HEAT']);
const languages = Object.freeze(['zh-CN', 'zh-HK', 'en', 'ja']);
const contentTypes = Object.freeze(['FEED', 'TOPIC', 'LIVE']);
const control = /[\u0000-\u001f\u007f]/u;
const symbolPattern = /^[A-Z0-9_]+\.[A-Za-z0-9_.-]+$/;

function keyword(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 200 &&
    value.isWellFormed() && value.trim().length > 0 && !control.test(value));
  return value;
}

function communityInputs(inputs) {
  only(inputs, ['keyword', 'community_type', 'sort_type', 'lang', 'page_size']);
  const result = { keyword: keyword(inputs.keyword) };
  if (Object.hasOwn(inputs, 'community_type')) {
    check(communityTypes.includes(inputs.community_type));
    result.community_type = inputs.community_type;
  }
  if (Object.hasOwn(inputs, 'sort_type')) {
    check(sortTypes.includes(inputs.sort_type));
    result.sort_type = inputs.sort_type;
  }
  if (Object.hasOwn(inputs, 'lang')) {
    check(languages.includes(inputs.lang));
    result.lang = inputs.lang;
  }
  if (Object.hasOwn(inputs, 'page_size')) result.page_size = integer(inputs.page_size, 1, 50);
  return result;
}

function hotStockInputs(inputs) {
  only(inputs, ['market', 'count']);
  const result = {};
  if (Object.hasOwn(inputs, 'market')) {
    check(typeof inputs.market === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(inputs.market));
    result.market = inputs.market;
  }
  if (Object.hasOwn(inputs, 'count')) result.count = integer(inputs.count, 1, 50);
  return result;
}

export function buildMoomooSearchDiscoveryRequest(tool, inputs) {
  check(typeof tool === 'string' && Object.hasOwn(searchDiscoveryRoutes, tool), 'UNSUPPORTED');
  const [method, path] = searchDiscoveryRoutes[tool].split(' ');
  if (tool === 'quote_community_search') {
    const query = new URLSearchParams(communityInputs(inputs));
    return { method, path: path + '?' + query };
  }
  if (tool === 'quote_search_hot_stocks') {
    const query = new URLSearchParams(hotStockInputs(inputs));
    return { method, path: query.size ? path + '?' + query : path };
  }
  only(inputs, []);
  return { method, path };
}

function communityRow(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const row = {
    id: string(item.id),
    community_type: string(item.community_type),
    title: string(item.title),
    publish_time: integer(item.publish_time, 0, 8640000000000000, 'INVALID_PAGE'),
    url: string(item.url),
    cover_image: string(item.cover_image),
  };
  check(contentTypes.includes(row.community_type), 'INVALID_PAGE');
  return row;
}

function hotStockRow(item, market) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  const row = {
    code: string(item.code),
    market: string(item.market),
    name: string(item.name),
    sc_name: string(item.sc_name),
    tc_name: string(item.tc_name),
    sec_type: typeof item.sec_type === 'string' ? string(item.sec_type) : integer(item.sec_type, 0, 2147483647, 'INVALID_PAGE'),
  };
  check(symbolPattern.test(row.code) && row.code.startsWith(market + '.') && row.market === market, 'SECURITY_MISMATCH');
  return row;
}

function hotTopicRow(item) {
  check(item && typeof item === 'object' && !Array.isArray(item), 'INVALID_PAGE');
  return {
    item_id: string(item.item_id),
    text: string(item.text),
    hot_value: string(item.hot_value),
    url_scheme: string(item.url_scheme),
  };
}

const errors = Object.freeze({
  [-3]: 'INVALID_PARAMETER',
  [-7]: 'INVALID_SYMBOL',
  [-8]: 'UNSUPPORTED',
  [-9]: 'PERMISSION_DENIED',
  [-10]: 'NO_DATA',
  [-11]: 'RATE_LIMITED',
});

export function projectMoomooSearchDiscoveryResponse(tool, inputs, wire) {
  const request = buildMoomooSearchDiscoveryRequest(tool, inputs);
  const response = readWire(wire);
  check(Number.isSafeInteger(response?.ret_code), 'INVALID_PAGE');
  if (response.ret_code !== 0) check(false, errors[response.ret_code] ?? 'PROVIDER_ERROR');
  completePage(response.pagination);
  const data = response.data;
  check(data && typeof data === 'object' && !Array.isArray(data), 'INVALID_PAGE');
  if (tool === 'quote_community_search') {
    check(Array.isArray(data.items) && data.items.length <= (inputs.page_size ?? 10), 'INVALID_PAGE');
    const rows = data.items.map(communityRow);
    check(!inputs.community_type || inputs.community_type === 'ALL' || rows.every(row => row.community_type === inputs.community_type), 'INVALID_PAGE');
    return { rows };
  }
  if (tool === 'quote_search_hot_stocks') {
    check(Array.isArray(data.items) && data.items.length <= (inputs.count ?? 10), 'INVALID_PAGE');
    return { rows: data.items.map(item => hotStockRow(item, inputs.market ?? 'US')) };
  }
  check(Array.isArray(data.items) && data.items.length <= 100, 'INVALID_PAGE');
  return { rows: data.items.map(hotTopicRow) };
}

const rowField = name => Object.freeze({ path: Object.freeze([name]) });
const rowFields = names => Object.fromEntries(names.map(name => [name, rowField(name)]));
const communityText = ['id', 'community_type', 'title', 'url', 'cover_image'];
const communityFields = [...communityText, 'publish_time'];
const hotStockText = ['code', 'market', 'name', 'sc_name', 'tc_name'];
const hotStockFields = [...hotStockText, 'sec_type'];
const hotTopicText = ['item_id', 'text', 'hot_value', 'url_scheme'];
const shapes = Object.freeze({
  quote_community_search: Object.freeze({
    rows_path: Object.freeze(['items']),
    fields: Object.freeze(rowFields(communityFields)),
    text: Object.freeze(communityText),
    integers: Object.freeze(['publish_time']),
    params: Object.freeze({
      keyword: Object.freeze({ length: Object.freeze([1, 200]) }),
      community_type: Object.freeze({ enum: communityTypes }),
      sort_type: Object.freeze({ enum: sortTypes }),
      lang: Object.freeze({ enum: languages }),
      page_size: Object.freeze({ integer: Object.freeze([1, 50]) }),
    }),
    default_page_size: 10,
    row_limit: Object.freeze({ input: 'page_size', fallback: 10 }),
  }),
  quote_search_hot_stocks: Object.freeze({
    rows_path: Object.freeze(['items']),
    fields: Object.freeze(rowFields(hotStockFields)),
    text: Object.freeze(hotStockText),
    params: Object.freeze({
      market: Object.freeze({ length: Object.freeze([1, 32]) }),
      count: Object.freeze({ integer: Object.freeze([1, 50]) }),
    }),
    default_page_size: 10,
    row_limit: Object.freeze({ input: 'count', fallback: 10 }),
  }),
  quote_search_hot_topics: Object.freeze({
    rows_path: Object.freeze(['items']),
    fields: Object.freeze(rowFields(hotTopicText)),
    text: Object.freeze(hotTopicText),
    params: Object.freeze({}),
    series_limit: 100,
  }),
});

export function describeMoomooSearchDiscovery(tool) {
  check(typeof tool === 'string' && Object.hasOwn(shapes, tool), 'UNSUPPORTED');
  return structuredClone({ tool, route: searchDiscoveryRoutes[tool], ...shapes[tool] });
}

export function buildMoomooSearchDiscoveryArguments(tool, inputs) {
  check(tool === 'quote_community_search', 'INVALID_MAPPING');
  return communityInputs(inputs);
}
