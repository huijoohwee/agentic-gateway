// Universal, zero-dependency, pure Web-standard $0 open-data HTTP JSON client, TTL LRU cache, and provenance helpers.

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder('utf-8', { fatal: true });

export const OPEN_DATA_HTTP_LIMITS = Object.freeze({
  defaultTimeoutMs: 10_000,
  maxTimeoutMs: 30_000,
  defaultMaxBytes: 262_144,
  maxAllowedBytes: 480_000,
  defaultSpacingMs: 50,
  maxRetries: 2,
  baseBackoffMs: 200,
  defaultCacheEntries: 128,
  defaultCacheMaxBytes: 2_097_152,
});

export const FRESHNESS_THRESHOLDS_DAYS = Object.freeze({
  freshMaxDays: 60,
  staleMaxDays: 365,
});

function codedError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  );
}

function validateHttpsOrigin(rawOrigin) {
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim() || rawOrigin.length > 256) {
    throw codedError('OPEN_DATA_INVALID_ORIGIN', 'Origin must be an https:// origin URL');
  }
  let parsed;
  try {
    parsed = new URL(rawOrigin.trim());
  } catch {
    throw codedError('OPEN_DATA_INVALID_ORIGIN', `Malformed origin: ${rawOrigin}`);
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search ||
    parsed.hash
  ) {
    throw codedError('OPEN_DATA_INVALID_ORIGIN', `Origin must be a bare https:// host: ${rawOrigin}`);
  }
  return parsed.origin;
}

export async function hashCacheScope(secretIdentity = '') {
  if (typeof secretIdentity !== 'string' || !secretIdentity) return 'public';
  const digest = await crypto.subtle.digest('SHA-256', ENCODER.encode(secretIdentity));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function classifyOpenDataFreshness(observedAt, {
  nowMs = Date.now(),
  freshMaxDays = FRESHNESS_THRESHOLDS_DAYS.freshMaxDays,
  staleMaxDays = FRESHNESS_THRESHOLDS_DAYS.staleMaxDays,
} = {}) {
  if (observedAt === null || observedAt === undefined || observedAt === '') return 'unknown';
  let epochMs = Number.NaN;
  if (typeof observedAt === 'number' && Number.isFinite(observedAt)) {
    epochMs = observedAt;
  } else if (typeof observedAt === 'string') {
    const trimmed = observedAt.trim();
    if (/^\d{4}$/.test(trimmed)) epochMs = Date.parse(`${trimmed}-12-31T00:00:00Z`);
    else if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(trimmed)) epochMs = Date.parse(`${trimmed}-28T00:00:00Z`);
    else if (/^\d{4}[\s-]?Q([1-4])$/i.test(trimmed)) {
      const m = /^(\d{4})[\s-]?Q([1-4])$/i.exec(trimmed);
      const month = String(Number(m[2]) * 3).padStart(2, '0');
      epochMs = Date.parse(`${m[1]}-${month}-28T00:00:00Z`);
    } else {
      epochMs = Date.parse(trimmed);
    }
  }
  if (!Number.isFinite(epochMs)) return 'unknown';
  const ageDays = Math.max(0, (nowMs - epochMs) / 86_400_000);
  if (ageDays <= freshMaxDays) return 'fresh';
  if (ageDays <= staleMaxDays) return 'stale';
  return 'frozen';
}

export function detectEnvelopeError(payload) {
  if (!isPlainObject(payload)) return payload;
  if (payload.success === false) {
    const detail = typeof payload.error?.message === 'string'
      ? payload.error.message
      : typeof payload.errorMsg === 'string'
        ? payload.errorMsg
        : typeof payload.message === 'string'
          ? payload.message
          : 'Upstream returned success: false';
    throw codedError('OPEN_DATA_UPSTREAM_ERROR', detail);
  }
  if (Number.isInteger(payload.code) && payload.code !== 0 && payload.code !== 200) {
    const msg = typeof payload.errorMsg === 'string' && payload.errorMsg
      ? payload.errorMsg
      : typeof payload.message === 'string' && payload.message
        ? payload.message
        : `Upstream returned error code ${payload.code}`;
    throw codedError('OPEN_DATA_UPSTREAM_ERROR', msg, { upstreamCode: payload.code });
  }
  if (Number.isInteger(payload.statusCode) && payload.statusCode >= 400) {
    throw codedError('OPEN_DATA_UPSTREAM_ERROR', String(payload.message ?? `Upstream statusCode ${payload.statusCode}`), {
      upstreamStatus: payload.statusCode,
    });
  }
  for (const errKey of ['error', 'errorMsg', 'errMsg']) {
    const val = payload[errKey];
    if (typeof val === 'string' && val.trim().length > 0) {
      throw codedError('OPEN_DATA_UPSTREAM_ERROR', val.trim());
    }
    if (isPlainObject(val) && Object.keys(val).length > 0) {
      throw codedError('OPEN_DATA_UPSTREAM_ERROR', String(val.message ?? val.type ?? 'Upstream envelope error'));
    }
  }
  return payload;
}

export function sanitizeSourceUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '';
  }
}

export function buildProvenanceEnvelope({
  publisher,
  sourceId,
  sourceUrl,
  licence = 'Public Open Data Licence',
  retrievedAt = new Date().toISOString(),
  observedPeriod = null,
  unit = null,
  freshness = 'unknown',
  cached = false,
  caveats = [],
} = {}) {
  return Object.freeze({
    authority: false,
    costUsd: 0,
    publisher: String(publisher ?? 'Unknown Publisher'),
    sourceId: String(sourceId ?? 'unknown'),
    sourceUrl: sanitizeSourceUrl(sourceUrl),
    licence: String(licence),
    retrievedAt: String(retrievedAt),
    observedPeriod: observedPeriod === undefined ? null : observedPeriod,
    unit: unit === undefined ? null : unit,
    freshness,
    cached: Boolean(cached),
    caveats: Object.freeze(Array.isArray(caveats) ? caveats.map(String) : []),
  });
}

export function createOpenDataCache({
  maxEntries = OPEN_DATA_HTTP_LIMITS.defaultCacheEntries,
  maxBytes = OPEN_DATA_HTTP_LIMITS.defaultCacheMaxBytes,
  now = () => Date.now(),
} = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError('maxEntries must be a positive integer');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1024) {
    throw new RangeError('maxBytes must be >= 1024');
  }
  const store = new Map();
  let totalBytes = 0;

  function removeKey(key) {
    const existing = store.get(key);
    if (!existing) return;
    totalBytes -= existing.bytes;
    store.delete(key);
  }

  return Object.freeze({
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        removeKey(key);
        return null;
      }
      store.delete(key);
      store.set(key, entry);
      return structuredClone(entry.value);
    },
    set(key, value, ttlMs = 60_000) {
      if (!Number.isFinite(ttlMs) || ttlMs <= 0) return false;
      const cloned = structuredClone(value);
      const bytes = ENCODER.encode(JSON.stringify(cloned)).byteLength;
      if (bytes > maxBytes) return false;
      removeKey(key);
      while (store.size >= maxEntries || totalBytes + bytes > maxBytes) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        removeKey(oldestKey);
      }
      store.set(key, { value: cloned, bytes, expiresAt: now() + Math.floor(ttlMs) });
      totalBytes += bytes;
      return true;
    },
    delete: removeKey,
    clear() {
      store.clear();
      totalBytes = 0;
    },
    stats() {
      return { entries: store.size, totalBytes, maxEntries, maxBytes };
    },
  });
}

function defaultSleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createSpacingGate({
  minIntervalMs = OPEN_DATA_HTTP_LIMITS.defaultSpacingMs,
  quota = null,
  now = () => Date.now(),
  sleep = defaultSleep,
} = {}) {
  const interval = Number.isFinite(minIntervalMs) && minIntervalMs >= 0 ? Math.floor(minIntervalMs) : 0;
  let nextAllowedAt = 0;
  const recent = [];

  // Each call reserves its own slot and waits on its own timer, so no request depends on another's I/O.
  return Object.freeze({
    async schedule(signal) {
      signal?.throwIfAborted?.();
      const current = now();
      let slot = Math.max(current, nextAllowedAt);
      if (quota) {
        if (recent.length === quota.limit) slot = Math.max(slot, recent[0] + quota.windowMs);
        if (slot - current > quota.maxWaitMs) {
          throw codedError('OPEN_DATA_RATE_LIMITED', `Source rate limit reached; retry in ${Math.ceil((slot - current) / 1000)} seconds`);
        }
        if (recent.length === quota.limit) recent.shift();
        recent.push(slot);
      }
      nextAllowedAt = slot + interval;
      if (slot > current) await sleep(slot - current, signal);
      signal?.throwIfAborted?.();
    },
    // After the source reports its limit, hold every later call for one window.
    pause() {
      if (quota) nextAllowedAt = Math.max(nextAllowedAt, now() + quota.windowMs);
    },
  });
}

function readQuota(value) {
  const { limit, windowMs, maxWaitMs = windowMs } = value ?? {};
  if (![limit, windowMs, maxWaitMs].every(n => Number.isSafeInteger(n) && n > 0) || limit > 1_000 || windowMs > 60_000 || maxWaitMs > 60_000) {
    throw codedError('OPEN_DATA_INVALID_QUOTA', 'quota needs a limit of 1 to 1000 and a window and wait of 1 to 60000 ms');
  }
  return Object.freeze({ limit, windowMs, maxWaitMs });
}

async function readBoundedResponseJson(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) {
    const fallbackText = await response.text();
    const bytes = ENCODER.encode(fallbackText).byteLength;
    if (bytes > maxBytes) {
      throw codedError('OPEN_DATA_RESPONSE_TOO_LARGE', `Response exceeded ${maxBytes} byte cap`);
    }
    return { text: fallbackText, byteLength: bytes };
  }
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw codedError('OPEN_DATA_RESPONSE_TOO_LARGE', `Response exceeded ${maxBytes} byte cap`);
      }
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of chunks) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return { text: DECODER.decode(merged), byteLength: total };
}

export function createOpenDataHttpClient({
  allowedOrigins,
  fetchImpl = globalThis.fetch,
  cache = createOpenDataCache(),
  spacingMs = OPEN_DATA_HTTP_LIMITS.defaultSpacingMs,
  maxBytes = OPEN_DATA_HTTP_LIMITS.defaultMaxBytes,
  timeoutMs = OPEN_DATA_HTTP_LIMITS.defaultTimeoutMs,
  maxRetries = OPEN_DATA_HTTP_LIMITS.maxRetries,
  baseBackoffMs = OPEN_DATA_HTTP_LIMITS.baseBackoffMs,
  userAgent = null,
  quotas = {},
  now = () => Date.now(),
  sleep = defaultSleep,
} = {}) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
    throw codedError('OPEN_DATA_ORIGINS_REQUIRED', 'allowedOrigins must contain at least one https:// origin');
  }
  if (typeof fetchImpl !== 'function') {
    throw codedError('OPEN_DATA_FETCH_REQUIRED', 'fetchImpl must be a function');
  }
  if (userAgent !== null && (typeof userAgent !== 'string' || !/^[\x20-\x7e]{1,200}$/.test(userAgent))) {
    throw codedError('OPEN_DATA_INVALID_USER_AGENT', 'userAgent must be 1 to 200 printable ASCII characters');
  }
  const originSet = new Set(allowedOrigins.map(validateHttpsOrigin));
  const gates = new Map();
  const quotaByOrigin = new Map(Object.entries(quotas ?? {}).map(([origin, quota]) => {
    const clean = validateHttpsOrigin(origin);
    if (!originSet.has(clean)) throw codedError('OPEN_DATA_ORIGIN_FORBIDDEN', `Origin is not allowlisted: ${clean}`);
    return [clean, readQuota(quota)];
  }));
  const effectiveMaxBytes = Math.min(maxBytes, OPEN_DATA_HTTP_LIMITS.maxAllowedBytes);
  const effectiveTimeoutMs = Math.min(timeoutMs, OPEN_DATA_HTTP_LIMITS.maxTimeoutMs);

  function gateFor(origin) {
    let gate = gates.get(origin);
    if (!gate) {
      gate = createSpacingGate({ minIntervalMs: spacingMs, quota: quotaByOrigin.get(origin) ?? null, now, sleep });
      gates.set(origin, gate);
    }
    return gate;
  }

  async function getJson({
    origin,
    path,
    query = null,
    headers = null,
    authScopeSecret = '',
    ttlMs = 60_000,
    maxBytes: callMaxBytes,
    timeoutMs: callTimeoutMs,
    signal,
  }) {
    const cleanOrigin = validateHttpsOrigin(origin);
    if (!originSet.has(cleanOrigin)) {
      throw codedError('OPEN_DATA_ORIGIN_FORBIDDEN', `Origin is not allowlisted: ${cleanOrigin}`);
    }
    if (
      typeof path !== 'string' ||
      !path.startsWith('/') ||
      path.startsWith('//') ||
      path.includes('..') ||
      path.includes('\\') ||
      /[\u0000-\u001f\u007f]/.test(path)
    ) {
      throw codedError('OPEN_DATA_INVALID_PATH', 'Path must be a clean root-relative endpoint path');
    }

    const url = new URL(path, cleanOrigin);
    if (url.origin !== cleanOrigin) {
      throw codedError('OPEN_DATA_ORIGIN_FORBIDDEN', 'Resolved URL escaped allowlisted origin');
    }
    if (query) {
      const entries = query instanceof URLSearchParams ? [...query.entries()] : Object.entries(query);
      for (const [k, v] of entries) {
        if (v === undefined || v === null) continue;
        url.searchParams.append(k, String(v));
      }
    }

    signal?.throwIfAborted?.();
    const scopeHash = await hashCacheScope(authScopeSecret);
    const cacheKey = `${scopeHash}|${url.href}`;
    const hit = cache ? cache.get(cacheKey) : null;
    if (hit) {
      return { ...hit, cached: true };
    }

    const byteCeiling = Math.min(callMaxBytes ?? effectiveMaxBytes, OPEN_DATA_HTTP_LIMITS.maxAllowedBytes);
    const deadlineMs = Math.min(callTimeoutMs ?? effectiveTimeoutMs, OPEN_DATA_HTTP_LIMITS.maxTimeoutMs);
    const requestHeaders = { Accept: 'application/json', ...(headers ?? {}) };
    if (userAgent !== null && !Object.keys(requestHeaders).some(name => name.toLowerCase() === 'user-agent')) {
      requestHeaders['User-Agent'] = userAgent;
    }

    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      signal?.throwIfAborted?.();
      if (attempt > 0) {
        await sleep(baseBackoffMs * (2 ** (attempt - 1)), signal);
      }
      await gateFor(cleanOrigin).schedule(signal);
      const deadline = AbortSignal.timeout(deadlineMs);
      const callSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;

      let response;
      try {
        response = await fetchImpl(url.href, {
          method: 'GET',
          // 'manual' works on every runtime; a redirect is refused below.
          redirect: 'manual',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          headers: requestHeaders,
          signal: callSignal,
        });
      } catch (err) {
        if (signal?.aborted) throw err;
        lastError = codedError('OPEN_DATA_NETWORK_ERROR', err?.message ?? 'Upstream fetch failed');
        if (attempt < maxRetries) continue;
        throw lastError;
      }

      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        response.body?.cancel?.().catch(() => {});
        throw codedError('OPEN_DATA_REDIRECT_REFUSED', 'Upstream redirect was refused', { status: response.status });
      }

      if (response.status === 429 && quotaByOrigin.has(cleanOrigin)) {
        gateFor(cleanOrigin).pause();
        if (attempt > 0) {
          response.body?.cancel?.().catch(() => {});
          throw codedError('OPEN_DATA_HTTP_STATUS', `Upstream returned HTTP ${response.status}`, { status: response.status });
        }
      }

      if ((response.status === 429 || response.status === 503) && attempt < maxRetries) {
        response.body?.cancel?.().catch(() => {});
        lastError = codedError('OPEN_DATA_HTTP_STATUS', `Upstream HTTP ${response.status}`, { status: response.status });
        continue;
      }

      if (!response.ok) {
        response.body?.cancel?.().catch(() => {});
        throw codedError('OPEN_DATA_HTTP_STATUS', `Upstream returned HTTP ${response.status}`, { status: response.status });
      }

      const { text, byteLength } = await readBoundedResponseJson(response, byteCeiling);
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw codedError('OPEN_DATA_INVALID_JSON', 'Upstream response is not valid JSON');
      }
      detectEnvelopeError(parsed);

      const entry = {
        data: parsed,
        byteLength,
        retrievedAt: new Date(now()).toISOString(),
        sanitizedUrl: `${url.origin}${url.pathname}`,
      };
      cache?.set(cacheKey, entry, ttlMs);
      return { ...entry, cached: false };
    }
    throw lastError ?? codedError('OPEN_DATA_NETWORK_ERROR', 'Upstream request exhausted retries');
  }

  return Object.freeze({
    allowedOrigins: Object.freeze([...originSet]),
    cache,
    getJson,
  });
}
