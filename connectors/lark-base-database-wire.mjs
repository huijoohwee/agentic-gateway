export const LARK_DATABASE_ORIGIN = 'https://open.larksuite.com';
export const LARK_DATABASE_LIMITS = Object.freeze({ maxBytes: 480_000, maxRequestBytes: 16_000, maxRows: 2_000, timeoutMs: 30_000 });
const encoder = new TextEncoder();
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);

class LarkDatabaseError extends Error {
  #code;
  constructor(code) {
    super(`LARK_DATABASE_${code}`);
    this.code = this.message;
    this.#code = code;
  }
  static code(error) {
    return error instanceof LarkDatabaseError && #code in error ? error.#code : null;
  }
}

export function requireLark(value, code) {
  if (!value) throw new LarkDatabaseError(code);
}

export function plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

export function keys(value, allowed) {
  requireLark(plain(value) && Object.keys(value).every(key => allowed.includes(key)), 'UNEXPECTED_FIELDS');
}

export function text(value, max = 160) {
  return typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function identifier(value) {
  return text(value, 128) && /^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(value) && !forbidden.has(value);
}

export function canonical(value, depth = 0) {
  requireLark(depth <= 12, 'JSON_DEPTH');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') { requireLark(Number.isFinite(value), 'INVALID_JSON'); return value; }
  if (Array.isArray(value)) return value.map(item => canonical(item, depth + 1));
  requireLark(plain(value), 'INVALID_JSON');
  return Object.fromEntries(Object.keys(value).sort().map(key => {
    requireLark(!forbidden.has(key), 'UNSAFE_KEY');
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    requireLark(descriptor && Object.hasOwn(descriptor, 'value'), 'INVALID_JSON');
    return [key, canonical(descriptor.value, depth + 1)];
  }));
}

export function json(value, maxBytes = LARK_DATABASE_LIMITS.maxRequestBytes) {
  const encoded = JSON.stringify(canonical(value));
  requireLark(encoder.encode(encoded).byteLength <= maxBytes, 'REQUEST_TOO_LARGE');
  return encoded;
}

export function freeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
}

export function bounded(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new LarkDatabaseError('ABORTED'));
    if (signal.aborted) { Promise.resolve(promise).catch(() => {}); abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function reply(response, budget, signal) {
  try {
    requireLark(response?.ok && !response.redirected, 'HTTP_ERROR');
    requireLark(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json', 'INVALID_RESPONSE');
    const length = response.headers.get('content-length');
    requireLark(length === null || (/^\d+$/u.test(length) && Number(length) <= budget.remaining), 'RESPONSE_TOO_LARGE');
  } catch (error) { response?.body?.cancel().catch(() => {}); throw error; }
  const reader = response.body?.getReader();
  requireLark(reader, 'INVALID_RESPONSE');
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let body = '';
    for (;;) {
      const { value, done } = await bounded(reader.read(), signal);
      if (done) { body += decoder.decode(); break; }
      budget.remaining -= value.byteLength;
      requireLark(budget.remaining >= 0, 'RESPONSE_TOO_LARGE');
      body += decoder.decode(value, { stream: true });
    }
    const envelope = JSON.parse(body);
    requireLark(plain(envelope) && envelope.code === 0 && plain(envelope.data), 'PROVIDER_ERROR');
    return canonical(envelope.data);
  } finally { reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export function createLarkDatabaseWire(binding, fetchImpl) {
  return async function request({ functionId, operation, bodyJson, contractDigest }, budget, signal) {
    const suffix = operation === 'invoke' ? '/invoke' : '';
    const url = new URL(`/open-apis/base/v3/sites/${encodeURIComponent(binding.siteToken)}/functions/${encodeURIComponent(functionId)}${suffix}`, LARK_DATABASE_ORIGIN);
    url.searchParams.set('env', binding.environment);
    const method = operation === 'invoke' ? 'POST' : 'GET';
    const effect = Object.freeze({ provider: 'lark', sourceId: binding.sourceId, siteToken: binding.siteToken,
      environment: binding.environment, identity: binding.identity, principalId: binding.principalId,
      functionId, operation, contractDigest, endpoint: url.href, method, bodyJson });
    return requestLarkRead(effect, nextEffect => binding.reserve(nextEffect), fetchImpl, budget, signal);
  };
}

export async function requestLarkRead(effect, reserve, fetchImpl, budget, signal) {
    const { endpoint, method, bodyJson } = effect;
    try {
      requireLark(!signal.aborted, 'ABORTED');
      const grant = await bounded(Promise.resolve().then(() => {
        requireLark(!signal.aborted, 'ABORTED');
        return reserve(effect);
      }), signal);
      requireLark(grant?.effect === effect && grant.freeTier === true && grant.providerHardCapUsd === 0
        && grant.reservedCalls === 1, 'ZERO_COST_RESERVATION_REQUIRED');
      const remainingMs = grant.expiresAt - Date.now();
      requireLark(Number.isSafeInteger(grant.expiresAt) && remainingMs > 0, 'RESERVATION_EXPIRED');
      requireLark(text(grant.bearerToken, 16_384) && !/\s/u.test(grant.bearerToken), 'CREDENTIAL_REQUIRED');
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.min(LARK_DATABASE_LIMITS.timeoutMs, remainingMs))]);
      requireLark(!requestSignal.aborted, 'ABORTED');
      const fetchPromise = Promise.resolve().then(() => {
        requireLark(!requestSignal.aborted, 'ABORTED');
        return fetchImpl(endpoint, {
          method, redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: requestSignal,
          headers: { Authorization: `Bearer ${grant.bearerToken}`, Accept: 'application/json', ...(bodyJson ? { 'Content-Type': 'application/json' } : {}) },
          ...(bodyJson ? { body: bodyJson } : {}),
        });
      });
      const response = await bounded(fetchPromise, requestSignal).catch(error => {
        fetchPromise.then(late => late?.body?.cancel()).catch(() => {});
        throw error;
      });
      return await reply(response, budget, requestSignal);
    } catch (error) {
      requireLark(false, LarkDatabaseError.code(error) ?? (signal.aborted ? 'ABORTED' : 'REQUEST_FAILED'));
    }
}
