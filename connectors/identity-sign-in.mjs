// Browser sign-in with Google or GitHub: authorization code + PKCE, sealed browser state and identity proof.
// The host owns routes, secrets, accounts, sessions, budgets, replay storage and pages.
// This proves who someone is. It never requests Drive, repository or email access, and never returns a provider token.
import { readBoundedBody, verifySignedIdentityToken } from './signed-identity-token.mjs';

export const SIGN_IN_PROVIDERS = Object.freeze({
  github: Object.freeze({ id: 'github', label: 'GitHub', issuer: 'https://github.com',
    authorizeUrl: 'https://github.com/login/oauth/authorize', tokenUrl: 'https://github.com/login/oauth/access_token' }),
  google: Object.freeze({ id: 'google', label: 'Google', issuer: 'https://accounts.google.com',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token',
    jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs' }),
});
export const SIGN_IN_TTL_SECONDS = 300;
const PROVIDER_TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 65536;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const OPAQUE = /^[\w-]{43}$/;

/** `message` is always fixed copy that is safe to show. Provider text never reaches it. */
export class SignInFailure extends Error {
  constructor(status, message) { super(message); this.name = 'SignInFailure'; this.status = status; }
}
export const isSignInProvider = value => typeof value === 'string' && Object.hasOwn(SIGN_IN_PROVIDERS, value);

const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
export const signInRandom = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const signInHash = async text => encode(new Uint8Array(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

// Each product names its own routes, cookie and key purpose, so two products never accept each other's state.
const assertBinding = binding => {
  if (!binding || !/^\/[\w./-]{1,200}$/.test(binding.callbackPath) || binding.callbackPath.startsWith('//')
    || !/^__Host-[\w-]{1,80}$/.test(binding.cookieName) || !/^[\w-]{1,80}$/.test(binding.purpose))
    throw new TypeError('Sign-in needs a callbackPath, a __Host- cookieName and a purpose.');
  return binding;
};

const validOrigin = raw => {
  if (typeof raw !== 'string') return false;
  const url = new URL(raw);
  return url.origin === raw && (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname)));
};
/** Returns null unless every supplied value is valid. A half-configured provider is an error, not an omission. */
export const readSignInConfiguration = ({ secret, origins, allowLoopbackPorts = false, clients }) => {
  try {
    if (typeof secret !== 'string' || secret.length < 32 || typeof allowLoopbackPorts !== 'boolean'
      || !Array.isArray(origins) || !origins.length || origins.length > 4 || !origins.every(validOrigin)) return null;
    const configured = {};
    for (const [provider, client] of Object.entries(clients ?? {})) {
      if (!isSignInProvider(provider)) return null;
      if (!client?.id && !client?.secret) continue;
      if (!client.id || !client.secret || !/^[A-Za-z0-9._-]{8,256}$/.test(client.id)
        || client.secret.length < 16 || client.secret.length > 256 || /\s/.test(client.secret)) return null;
      configured[provider] = { id: client.id, secret: client.secret };
    }
    return Object.keys(configured).length ? { secret, origins: [...origins], allowLoopbackPorts, clients: configured } : null;
  } catch { return null; }
};
export const isAllowedSignInOrigin = (origin, config) => {
  if (config.origins.includes(origin)) return true;
  if (!config.allowLoopbackPorts) return false;
  try {
    const url = new URL(origin);
    return url.origin === origin && url.protocol === 'http:' && url.hostname === '127.0.0.1';
  } catch { return false; }
};
/** A path on the same site, or null. */
export const safeSignInReturnTo = raw => {
  if (typeof raw !== 'string' || raw.length > 1500 || !raw.startsWith('/') || raw.startsWith('//') || /[\\\x00-\x20]/.test(raw)) return null;
  const url = new URL(raw, 'https://sign-in.invalid');
  return url.origin === 'https://sign-in.invalid' ? `${url.pathname}${url.search}` : null;
};

export const signInCookie = (binding, value) =>
  `${assertBinding(binding).cookieName}=${value}; Path=/; Max-Age=${value ? SIGN_IN_TTL_SECONDS : 0}; Secure; HttpOnly; SameSite=Lax`;
const readCookie = (request, name) => {
  const values = (request.headers.get('cookie') || '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  return values.length === 1 ? values[0].slice(name.length + 1) : '';
};

const sealingKey = async (secret, purpose) => crypto.subtle.importKey('raw',
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${purpose}:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
export const sealSignInState = async (state, secret, purpose) => {
  const iv = crypto.getRandomValues(new Uint8Array(12)), body = new TextEncoder().encode(JSON.stringify(state));
  if (body.length > 2400 || secret.length < 32) throw new Error('Invalid sign-in state configuration');
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealingKey(secret, purpose), body));
  return `${encode(iv)}.${encode(sealed)}`;
};
export const openSignInState = async (sealed, secret, purpose, now) => {
  try {
    if (sealed.length > 3400 || secret.length < 32 || !/^[\w-]+\.[\w-]+$/.test(sealed)) return null;
    const [iv, body] = sealed.split('.');
    const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, await sealingKey(secret, purpose), decode(body));
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clear));
    if ((value.signup !== undefined && value.signup !== true) || (value.signup && value.linkSessionHash)
      || (value.linkSessionHash !== undefined && !/^[a-f0-9]{64}$/.test(value.linkSessionHash))
      || !isSignInProvider(value.provider) || !Number.isSafeInteger(value.issuedAt)
      || value.issuedAt > now || now - value.issuedAt >= SIGN_IN_TTL_SECONDS * 1000
      || ![value.state, value.verifier, value.nonce].every(part => typeof part === 'string' && OPAQUE.test(part))
      || typeof value.clientId !== 'string' || typeof value.origin !== 'string' || !safeSignInReturnTo(value.returnTo)) return null;
    return value;
  } catch { return null; }
};

const authorizationUrl = async (state, callbackPath) => {
  const url = new URL(SIGN_IN_PROVIDERS[state.provider].authorizeUrl);
  url.search = new URLSearchParams({ client_id: state.clientId, redirect_uri: state.origin + callbackPath,
    response_type: 'code', state: state.state, code_challenge: await signInHash(state.verifier), code_challenge_method: 'S256',
    ...(state.provider === 'google' ? { scope: 'openid', nonce: state.nonce } : { allow_signup: 'false' }) }).toString();
  return url.href;
};
/**
 * Start a sign-in. `saveChallenge(stateHash, expiresAt)` must store the hash before the browser leaves.
 * Send the browser to `location` with `cookie` set.
 */
export const startSignIn = async ({ provider, origin, returnTo, config, binding, saveChallenge, linkSessionHash, signup, now = Date.now() }) => {
  assertBinding(binding);
  if (typeof saveChallenge !== 'function') throw new TypeError('Sign-in needs saveChallenge to refuse replays.');
  if (!isSignInProvider(provider) || !Object.hasOwn(config.clients, provider)) throw new SignInFailure(400, 'Choose a configured sign-in provider.');
  const path = safeSignInReturnTo(returnTo);
  if (!path || !isAllowedSignInOrigin(origin, config)) throw new SignInFailure(400, 'Sign-in origin or return path is not allowed.');
  const state = { provider, origin, returnTo: path, clientId: config.clients[provider].id,
    state: signInRandom(), verifier: signInRandom(), nonce: signInRandom(), issuedAt: now,
    ...(linkSessionHash ? { linkSessionHash } : {}), ...(signup ? { signup: true } : {}) };
  const sealed = await sealSignInState(state, config.secret, binding.purpose);
  await saveChallenge(await signInHash(state.state), now + SIGN_IN_TTL_SECONDS * 1000);
  return { location: await authorizationUrl(state, binding.callbackPath), cookie: signInCookie(binding, sealed) };
};
/** Match a callback to the browser that started it. Spends nothing, so the host can apply its budget next. */
export const openSignInCallback = async ({ request, config, binding, now = Date.now() }) => {
  const { cookieName, purpose } = assertBinding(binding), query = new URL(request.url).searchParams;
  if (request.method !== 'GET') throw new SignInFailure(405, 'Sign-in callback requires GET.');
  const state = await openSignInState(readCookie(request, cookieName), config.secret, purpose, now);
  if (!state || query.getAll('state').length !== 1 || query.get('state') !== state.state)
    throw new SignInFailure(401, 'Sign-in expired or browser state is invalid. Start again.');
  return state;
};
/**
 * Finish an opened callback. `consumeChallenge(stateHash, now)` must delete the stored hash and return true at most once.
 * Returns the stable identity to look up; the host decides whether that identity has access.
 */
export const completeSignIn = async ({ request, state, config, binding, consumeChallenge, fetcher, now = Date.now() }) => {
  assertBinding(binding);
  if (typeof consumeChallenge !== 'function') throw new TypeError('Sign-in needs consumeChallenge to refuse replays.');
  if (await consumeChallenge(await signInHash(state.state), now) !== true)
    throw new SignInFailure(401, 'This sign-in was already used or expired. Start again.');
  const query = new URL(request.url).searchParams, code = query.get('code') || '';
  if (query.has('error') || query.getAll('code').length !== 1 || !/^[\x21-\x7e]{1,2048}$/.test(code))
    throw new SignInFailure(401, 'Sign-in was cancelled or the authorization code is invalid.');
  const subject = await exchangeSignInIdentity({ state, code, config, callbackPath: binding.callbackPath, fetcher, now });
  return { provider: state.provider, issuer: SIGN_IN_PROVIDERS[state.provider].issuer, subject };
};

const rejection = (error, name, status) => {
  // Only fixed protocol codes select copy. Never reflect error_description or provider bytes.
  switch (error) {
    case 'invalid_client':
    case 'incorrect_client_credentials':
      return new SignInFailure(503, `${name} rejected the configured client ID or secret. The workspace owner must correct the sign-in configuration (invalid_client).`);
    case 'redirect_uri_mismatch':
      return new SignInFailure(503, `${name} rejected the callback address. The workspace owner must correct the registered sign-in callback (redirect_uri_mismatch).`);
    case 'unauthorized_client':
    case 'deleted_client':
      return new SignInFailure(503, `${name} sign-in is not enabled for this client. The workspace owner must correct the provider configuration.`);
    case 'invalid_grant':
    case 'bad_verification_code':
      return new SignInFailure(401, `${name} rejected the authorization code. Return to sign-in to obtain a fresh authorization (invalid_grant).`);
    case 'invalid_request':
    case 'unsupported_grant_type':
      return new SignInFailure(502, `${name} rejected the sign-in request format. The workspace owner must check the OAuth integration.`);
    case 'temporarily_unavailable':
    case 'server_error':
      return new SignInFailure(503, `${name} sign-in is temporarily unavailable. Try again later.`);
    default:
      return status >= 500 ? new SignInFailure(502, `${name} sign-in is unavailable. Try again later.`)
        : new SignInFailure(401, `${name} sign-in was not accepted.`);
  }
};
const providerJson = async (url, init, fetcher, name) => {
  try {
    const response = await fetcher(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });
    const refuse = async (status, message) => { await response.body?.cancel(); throw new SignInFailure(status, message); };
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400))
      await refuse(502, 'Sign-in provider attempted an unsafe redirect.');
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after'))
      await refuse(429, 'Sign-in provider quota reached. Try again later.');
    if (!response.body) throw new SignInFailure(502, 'Invalid sign-in provider response.');
    const bytes = await readBoundedBody(response, MAX_RESPONSE_BYTES);
    if (!bytes) throw new SignInFailure(502, 'Sign-in provider response too large.');
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SignInFailure(502, 'Invalid sign-in provider response.');
    if (value.error) throw rejection(value.error, name, response.status);
    if (!response.ok) throw new SignInFailure(response.status === 403 ? 429 : 502, 'Sign-in provider unavailable. Try again later.');
    return value;
  } catch (error) {
    if (error instanceof SignInFailure) throw error;
    throw new SignInFailure(502, 'Sign-in provider unavailable. Try again later.');
  }
};
/** Exchange a code for the provider's stable account ID. `completeSignIn` calls this after the replay check. */
export const exchangeSignInIdentity = async ({ state, code, config, callbackPath, fetcher = (url, init) => fetch(url, init), now = Date.now() }) => {
  const provider = SIGN_IN_PROVIDERS[state.provider], client = config.clients[state.provider];
  if (!client || client.id !== state.clientId) throw new SignInFailure(401, 'Sign-in configuration changed. Start again.');
  const token = await providerJson(provider.tokenUrl, {
    method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, code,
      redirect_uri: state.origin + callbackPath, code_verifier: state.verifier, grant_type: 'authorization_code' }),
  }, fetcher, provider.label);
  if (state.provider === 'github') {
    if (typeof token.access_token !== 'string' || !/^gho_[A-Za-z0-9_]{16,512}$/.test(token.access_token)
      || token.token_type !== 'bearer' || token.scope !== '') throw new SignInFailure(401, 'A profile-only GitHub OAuth token is required.');
    const user = await providerJson('https://api.github.com/user', { headers: {
      accept: 'application/vnd.github+json', authorization: `Bearer ${token.access_token}`,
      'user-agent': 'agentic-gateway', 'x-github-api-version': '2022-11-28' } }, fetcher, provider.label);
    if (!Number.isSafeInteger(user.id) || user.id < 1) throw new SignInFailure(401, 'Invalid GitHub identity.');
    return String(user.id);
  }
  if (typeof token.id_token !== 'string') throw new SignInFailure(401, 'Google identity token is missing.');
  const verified = await verifySignedIdentityToken(token.id_token, { issuer: provider.issuer, audience: client.id,
    jwksUrl: provider.jwksUrl, jwksTimeoutMs: PROVIDER_TIMEOUT_MS, jwksCacheTtlMs: 300000 },
  request => fetcher(request.url, { signal: request.signal, redirect: 'manual', headers: { accept: 'application/json' } }), () => now);
  if (!verified.ok) throw new SignInFailure(401, 'Google identity could not be verified.');
  const { nonce, azp, aud, iat } = verified.claims;
  if (nonce !== state.nonce || (azp !== undefined && azp !== client.id) || (Array.isArray(aud) && aud.length > 1 && azp !== client.id)
    || !Number.isSafeInteger(iat) || iat > Math.floor(now / 1000) + 30 || iat < Math.floor(state.issuedAt / 1000) - 30)
    throw new SignInFailure(401, 'Google sign-in binding is invalid.');
  return verified.sub;
};
