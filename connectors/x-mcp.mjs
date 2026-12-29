// Offline X contract: post links a person opens, and previews of a few read-only X MCP calls. Sends nothing.
import { hashtagOf } from './social-posts.mjs';

const ENDPOINT = 'https://api.x.com/mcp?read_only=true';
const PROTOCOL = '2025-06-18';
const INTENT = 'https://x.com/intent/tweet';
const PRICED_ON = '2026-12-29';
// Published prices in thousandths of a US dollar.
const POST = 5, USER = 10, COUNT = 5, TRENDS = 10;

const POST_FIELDS = Object.freeze(['created_at', 'public_metrics', 'lang', 'conversation_id', 'possibly_sensitive', 'text']);
const USER_FIELDS = Object.freeze(['username', 'name', 'verified', 'protected']);
const WITH_AUTHOR = Object.freeze({ 'post.fields': POST_FIELDS, 'user.fields': USER_FIELDS, expansions: Object.freeze(['author_id']) });

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

const invalid = message => fail('X_MCP_INVALID_ARGUMENTS', message);
const plain = value => value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

function only(value, allowed) {
  if (!plain(value)) invalid('Arguments must be an object');
  for (const key of Reflect.ownKeys(value)) {
    if (!allowed.includes(key)) invalid(`Unexpected argument ${String(key)}`);
  }
  return value;
}

const pattern = (name, regex) => value => (typeof value === 'string' && regex.test(value) ? value : invalid(`${name} is not valid`));
const integer = (name, min, max) => value => (Number.isSafeInteger(value) && value >= min && value <= max ? value : invalid(`${name} must be ${min} to ${max}`));
const choice = (name, values) => value => (values.includes(value) ? value : invalid(`${name} must be one of ${values.join(', ')}`));

const id = pattern('id', /^\d{1,19}$/);
const username = pattern('username', /^[A-Za-z0-9_]{1,15}$/);
const page = pattern('pagination_token', /^[A-Za-z0-9_-]{1,256}$/);

function query(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value) || !value.isWellFormed()) {
    invalid('query must be 1 to 1024 characters of text');
  }
  return value;
}

function startTime(value) {
  const match = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.exec(value);
  const at = match ? Date.parse(value) : NaN;
  if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== match[1] || match[1] < '2010-11-06') {
    invalid('start_time must be a UTC time such as 2026-12-01T00:00:00Z');
  }
  return value;
}

const TOOLS = Object.freeze({
  search_posts_all: {
    required: { query },
    optional: { start_time: startTime, max_results: integer('max_results', 10, 20), pagination_token: page },
    defaults: { max_results: 10 },
    fixed: WITH_AUTHOR,
    cost: args => args.max_results * (POST + USER),
  },
  get_posts_by_id: { required: { id }, optional: {}, defaults: {}, fixed: WITH_AUTHOR, cost: () => POST + USER },
  get_users_by_username: { required: { username }, optional: {}, defaults: {}, fixed: { 'user.fields': USER_FIELDS }, cost: () => USER },
  get_users_posts: {
    required: { id },
    optional: { start_time: startTime, max_results: integer('max_results', 5, 20), pagination_token: page },
    defaults: { max_results: 10 },
    fixed: { ...WITH_AUTHOR, exclude: ['retweets'] },
    cost: args => args.max_results * POST + USER,
  },
  get_posts_counts_recent: {
    required: { query },
    optional: { granularity: choice('granularity', ['minute', 'hour', 'day']) },
    defaults: {},
    fixed: {},
    cost: () => COUNT,
  },
  get_trends_by_woeid: {
    required: { woeid: integer('woeid', 1, 2_147_483_647) },
    optional: { max_trends: integer('max_trends', 1, 20) },
    defaults: { max_trends: 20 },
    fixed: { 'trend.fields': ['trend_name', 'tweet_count'] },
    cost: () => TRENDS,
  },
});

export const xMcp = freeze({
  provider: 'x-mcp',
  endpoint: ENDPOINT,
  protocolVersion: PROTOCOL,
  readOnly: true,
  scopes: ['tweet.read', 'users.read', 'offline.access'],
  tools: Object.keys(TOOLS),
  arguments: Object.fromEntries(Object.entries(TOOLS).map(([name, tool]) => [name, {
    required: Object.keys(tool.required), optional: Object.keys(tool.optional),
  }])),
  pricing: {
    source: 'https://docs.x.com/x-api/getting-started/pricing',
    asOf: PRICED_ON,
    usd: { postRead: POST / 1000, userRead: USER / 1000, recentCount: COUNT / 1000, trends: TRENDS / 1000 },
  },
});

function toolOf(name) {
  if (typeof name !== 'string' || !Object.hasOwn(TOOLS, name)) fail('X_MCP_UNSUPPORTED_TOOL', 'That X tool is not in this contract');
  return TOOLS[name];
}

/** Checks a caller's arguments and adds the fields this contract always asks for. */
export function admitXMcpTool(tool, args = {}) {
  const spec = toolOf(tool);
  const checks = { ...spec.required, ...spec.optional };
  only(args, Object.keys(checks));
  const admitted = {};
  for (const [name, check] of Object.entries(checks)) {
    if (Object.hasOwn(args, name)) admitted[name] = check(args[name]);
    else if (Object.hasOwn(spec.required, name)) invalid(`${name} is required`);
    else if (Object.hasOwn(spec.defaults, name)) admitted[name] = spec.defaults[name];
  }
  return freeze({ ...admitted, ...structuredClone(spec.fixed) });
}

/** An offline preview of one read. The estimate is the most X's published prices would charge; it grants nothing. */
export function buildXMcpRequest(input) {
  const { tool, arguments: args = {} } = only(input, ['tool', 'arguments']);
  const admitted = admitXMcpTool(tool, args);
  return freeze({
    networkDispatched: false,
    request: {
      method: 'POST',
      url: ENDPOINT,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': PROTOCOL,
        Authorization: 'Bearer <host-reserved-token>',
      },
      body: { jsonrpc: '2.0', method: 'tools/call', params: { name: tool, arguments: admitted } },
    },
    estimate: { maxUsd: TOOLS[tool].cost(admitted) / 1000, basis: 'published-price', asOf: PRICED_ON, authority: false },
  });
}

/** A read-only host configuration. The client ID stays a placeholder for the host's own X app. */
export function xMcpClientConfig(options = {}) {
  const { serverName = 'x-readonly' } = only(options, ['serverName']);
  pattern('serverName', /^[A-Za-z0-9_-]{1,64}$/)(serverName);
  return freeze({
    mcpServers: { [serverName]: { url: ENDPOINT, auth: { CLIENT_ID: '${env:X_MCP_CLIENT_ID}', scopes: [...xMcp.scopes] } } },
  });
}

function link(value) {
  let url;
  try { url = typeof value === 'string' && value.length <= 2048 && !/[\s\u0000-\u001f\u007f]/.test(value) ? new URL(value) : null; } catch { url = null; }
  if (!url || url.protocol !== 'https:' || url.username || url.password || !url.hostname) invalid('url must be an https address without credentials');
  return url.href;
}

/** A link that opens X's composer with this text. The person reviews and posts it there. */
export function xPostIntent(input) {
  const { text, url, hashtags = [] } = only(input, ['text', 'url', 'hashtags']);
  if (typeof text !== 'string' || !text.trim() || !text.isWellFormed() || [...text].length > 280 || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(text)) {
    invalid('text must be 1 to 280 characters');
  }
  if (!Array.isArray(hashtags) || hashtags.length > 4) invalid('Give at most 4 hashtags');
  const tags = Array.from(hashtags, tag => (typeof tag === 'string' && tag.length <= 100 && hashtagOf(tag)) || invalid('Each hashtag needs letters or digits'));
  const params = [`text=${encodeURIComponent(text)}`];
  if (url !== undefined) params.push(`url=${encodeURIComponent(link(url))}`);
  if (tags.length) params.push(`hashtags=${encodeURIComponent([...new Set(tags)].join(','))}`);
  return freeze({ url: `${INTENT}?${params.join('&')}`, requiresUserAction: true, networkDispatched: false, costUsd: 0 });
}
