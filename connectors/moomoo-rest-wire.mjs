export const root = '/api/v1.0/quote/';
const decimalKeys = new Set(['price', 'price_ex', 'volume', 'turnover', 'sequence', 'open_price', 'close_price', 'last_price',
  'high_price', 'low_price', 'prev_close_price', 'last_close_price', 'change_rate', 'turnover_rate',
  'open', 'high', 'low', 'close', 'last_close', 'pe_ratio', 'open_interest', 'settle_price', 'implied_volatility',
  'stock_id', 'strike_price']);
const amountPattern = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;
const jsonNumberToken = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

export function check(condition, code = 'INVALID_PARAMETER') {
  if (!condition) throw Object.assign(new Error(code), { code });
}
export function only(input, keys) {
  check(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => keys.includes(key)));
}
export function integer(value, min, max, code = 'INVALID_PARAMETER') {
  check(Number.isSafeInteger(value) && value >= min && value <= max, code); return value;
}
export function string(value) { check(typeof value === 'string', 'INVALID_PAGE'); return value; }

function randomSentinel(wire) {
  for (;;) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const tag = '__wn_' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    if (!wire.includes(tag)) return tag;
  }
}

function rewriteNumberTokens(wire, tag) {
  const parts = [];
  let i = 0;
  while (i < wire.length) {
    const ch = wire[i];
    if (ch === '"') {
      let end = i + 1;
      while (end < wire.length) {
        if (wire[end] === '\\') { end += 2; continue; }
        if (wire[end] === '"') { end += 1; break; }
        end += 1;
      }
      parts.push(wire.slice(i, end));
      i = end;
      continue;
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      jsonNumberToken.lastIndex = i;
      const match = jsonNumberToken.exec(wire);
      if (match) {
        parts.push(`{"${tag}":${JSON.stringify(match[0])}}`);
        i += match[0].length;
        continue;
      }
    }
    parts.push(ch);
    i += 1;
  }
  return parts.join('');
}

// Preserve the actual JSON number token. A quoted decimal and a JSON number have distinct origins.
export class WireNumber { constructor(source) { this.source = source; } }
export function readWire(wire, exactKeys = decimalKeys, { maxBytes = 480_000, rawStrings = false } = {}) {
  check(Number.isSafeInteger(maxBytes) && maxBytes > 0, 'INVALID_PARAMETER');
  check(typeof wire === 'string' && wire.length <= maxBytes && new TextEncoder().encode(wire).length <= maxBytes, 'INVALID_WIRE');
  try {
    let needsFallback = false;
    const parsed = JSON.parse(wire, (key, value, context) => {
      if (typeof value !== 'number' || !exactKeys.has(key)) return value;
      if (typeof context?.source === 'string') return rawStrings ? context.source : new WireNumber(context.source);
      needsFallback = true;
      return value;
    });
    if (!needsFallback) return parsed;
    const tag = randomSentinel(wire);
    return JSON.parse(rewriteNumberTokens(wire, tag), (key, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, tag)) return value;
      const raw = value[tag];
      return exactKeys.has(key) ? (rawStrings ? raw : new WireNumber(raw)) : Number(raw);
    });
  } catch (error) { if (error?.code) throw error; check(false, 'INVALID_WIRE'); }
}
export function decimal(value) {
  const text = value instanceof WireNumber ? value.source : value;
  check(typeof text === 'string' && text.length <= 96 && amountPattern.test(text) && Number.isFinite(Number(text)), 'PRECISION_UNKNOWN');
  return text;
}
export function measure(row, key) { return row[key] == null ? null : decimal(row[key]); }
export function marketDate(value, error = 'INVALID_PAGE') {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') : value;
  check(typeof text === 'string' && /^\d{4}-\d\d-\d\d$/.test(text), error);
  const millis = Date.parse(text + 'T00:00:00Z');
  check(Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === text, error);
  return text;
}
export function completePage(pagination) {
  check(pagination == null || (typeof pagination === 'object' && !Array.isArray(pagination) &&
    [undefined, false].includes(pagination.has_more) && !pagination.next_page_token), 'INCOMPLETE_PAGE');
}

export const opaqueCursor = (value, limit) => typeof value === 'string' && value.length <= limit && !/[\u0000-\u001f\u007f]/u.test(value);

export function cursorPagination(page, requested, limit) {
  check(page && typeof page.completed === 'boolean' && opaqueCursor(page.page_flag, limit), 'INVALID_PAGE');
  check(page.completed ? page.page_flag === '' : page.page_flag.length > 0 && page.page_flag !== requested, 'INVALID_PAGE');
  return { completed: page.completed, next_cursor: page.page_flag || null,
    total: integer(page.total, 0, Number.MAX_SAFE_INTEGER, 'INVALID_PAGE') };
}
