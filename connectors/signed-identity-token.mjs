// Verifies RS256 identity tokens against an issuer's published keys.
// The host names the issuer, audience and key address; nothing here reads an environment.
const MAX_TOKEN_BYTES = 16 * 1024;
const MAX_KEY_SET_BYTES = 64 * 1024;
const MAX_KEYS = 8;
const MAX_CACHED_KEY_SETS = 4;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const FAILED = Object.freeze({ ok: false });

const keySets = new Map();

const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);

const decodeBase64Url = (value, maxBytes) => {
  if (!value || !BASE64URL.test(value) || value.length > Math.ceil(maxBytes * 4 / 3) + 4) return null;
  try {
    const normalized = value.replaceAll('-', '+').replaceAll('_', '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(padded), character => character.charCodeAt(0));
    return bytes.byteLength <= maxBytes ? bytes : null;
  } catch { return null; }
};

const decodeJsonPart = (value, maxBytes) => {
  const bytes = decodeBase64Url(value, maxBytes);
  if (!bytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return isRecord(parsed) ? parsed : null;
  } catch { return null; }
};

const discard = async response => { try { await response.body?.cancel(); } catch { /* Already closed. */ } };

/** Read at most `maxBytes` of a body. Returns null when it is larger; the rest is cancelled. */
export const readBoundedBody = async (response, maxBytes) => {
  const declared = response.headers.get('content-length');
  if (!response.body || (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes))) {
    await discard(response);
    return null;
  }
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
};

const parseKeySet = value => {
  if (!isRecord(value) || !Array.isArray(value.keys) || value.keys.length < 1 || value.keys.length > MAX_KEYS) return null;
  const keys = new Map();
  for (const item of value.keys) {
    if (!isRecord(item)) return null;
    const { kid, n, e } = item;
    if (typeof kid !== 'string' || !BASE64URL.test(kid) || kid.length > 256 || keys.has(kid)
      || item.kty !== 'RSA' || item.alg !== 'RS256' || item.use !== 'sig'
      || typeof n !== 'string' || !BASE64URL.test(n) || n.length > 2048
      || typeof e !== 'string' || !BASE64URL.test(e) || e.length > 16) return null;
    keys.set(kid, Object.freeze({ kid, kty: 'RSA', alg: 'RS256', use: 'sig', n, e }));
  }
  return keys;
};

const loadKeySet = async (config, fetchKeys, nowMs, forceRefresh = false) => {
  const now = nowMs(), cached = keySets.get(config.jwksUrl);
  if (!forceRefresh && cached && cached.expiresAt > now) return cached.keys;
  try {
    // Cloudflare Workers refuse `redirect: 'error'`, so ask for manual handling and accept only a plain 200.
    const response = await fetchKeys(new Request(config.jwksUrl, {
      headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(config.jwksTimeoutMs),
    }));
    if (response.status !== 200 || response.type === 'opaqueredirect'
      || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
      await discard(response);
      return null;
    }
    const bytes = await readBoundedBody(response, MAX_KEY_SET_BYTES);
    const keys = bytes && parseKeySet(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    if (!keys) return null;
    if (!keySets.has(config.jwksUrl) && keySets.size >= MAX_CACHED_KEY_SETS) keySets.delete(keySets.keys().next().value);
    keySets.set(config.jwksUrl, Object.freeze({ expiresAt: now + config.jwksCacheTtlMs, keys }));
    return keys;
  } catch { return null; }
};

const validAudience = (claim, expected) => claim === expected
  || (Array.isArray(claim) && claim.length <= 8 && claim.every(value => typeof value === 'string') && claim.includes(expected));

/** Returns the claims only after the signature, issuer, audience, expiry and subject all pass. */
export const verifySignedIdentityToken = async (token, config, fetchKeys = request => fetch(request), nowMs = Date.now) => {
  if (typeof token !== 'string' || token.length > MAX_TOKEN_BYTES) return FAILED;
  const parts = token.split('.');
  if (parts.length !== 3) return FAILED;
  const header = decodeJsonPart(parts[0], 2048), claims = decodeJsonPart(parts[1], 8192);
  const signature = decodeBase64Url(parts[2], 1024), kid = header?.kid;
  if (!header || header.alg !== 'RS256' || typeof kid !== 'string' || !BASE64URL.test(kid) || kid.length > 256
    || !claims || !signature) return FAILED;
  const now = Math.floor(nowMs() / 1000), sub = claims.sub;
  if (claims.iss !== config.issuer || !validAudience(claims.aud, config.audience)
    || !Number.isInteger(claims.exp) || claims.exp <= now
    || (claims.nbf != null && (!Number.isInteger(claims.nbf) || claims.nbf > now))
    || typeof sub !== 'string' || !sub || sub.length > 256 || /[\u0000-\u001f\u007f]/u.test(sub)) return FAILED;
  let keys = await loadKeySet(config, fetchKeys, nowMs), jwk = keys?.get(kid);
  if (!jwk && keys) {
    // Issuers rotate keys. An unknown key ID earns exactly one refresh.
    keys = await loadKeySet(config, fetchKeys, nowMs, true);
    jwk = keys?.get(kid);
  }
  if (!jwk) return FAILED;
  try {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    return verified ? Object.freeze({ ok: true, sub, claims: Object.freeze(claims) }) : FAILED;
  } catch { return FAILED; }
};

/** True when the issuer's keys can be read now or are still cached. */
export const probeSignedIdentityKeys = async (config, fetchKeys = request => fetch(request), nowMs = Date.now) =>
  (await loadKeySet(config, fetchKeys, nowMs)) !== null;

export const resetSignedIdentityKeyCacheForTest = () => keySets.clear();
