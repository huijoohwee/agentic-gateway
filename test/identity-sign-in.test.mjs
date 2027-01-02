import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIGN_IN_PROVIDERS, SignInFailure, completeSignIn, isAllowedSignInOrigin, openSignInCallback, openSignInState,
  readSignInConfiguration, safeSignInReturnTo, signInCookie, startSignIn } from 'agentic-gateway/connectors/identity-sign-in';
import { resetSignedIdentityKeyCacheForTest, verifySignedIdentityToken } from 'agentic-gateway/connectors/signed-identity-token';

const origin = 'https://app.example.test', now = Date.now(), secret = 'fixture-sealing-'.repeat(3);
const clients = { google: { id: 'fixture.apps.googleusercontent.com', secret: 'fixture-google-secret' },
  github: { id: 'Iv1.fixture', secret: 'fixture-github-secret' } };
const config = readSignInConfiguration({ secret, origins: [origin], clients });
const binding = { callbackPath: '/auth/callback', cookieName: '__Host-first-sign-in', purpose: 'first-v1' };
const other = { callbackPath: '/auth/callback', cookieName: '__Host-first-sign-in', purpose: 'second-v1' };

const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'fixture', alg: 'RS256', use: 'sig' };
const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const signed = async claims => {
  const unsigned = `${part({ alg: 'RS256', kid: 'fixture' })}.${part(claims)}`;
  return `${unsigned}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(unsigned))).toString('base64url')}`;
};

// One host: a replay store and a browser that keeps the cookie.
function host(use = binding) {
  const stored = new Map();
  return {
    stored,
    saveChallenge: (hash, expiresAt) => { stored.set(hash, expiresAt); },
    consumeChallenge: (hash, at) => { const live = stored.get(hash) > at; stored.delete(hash); return live; },
    async begin(provider, extra = {}) {
      const { location, cookie } = await startSignIn({ provider, origin, returnTo: '/editor?file=a', config, binding: use, now, saveChallenge: this.saveChallenge, ...extra });
      const url = new URL(location);
      return { url, cookie, request: new Request(`${origin}/auth/callback?state=${url.searchParams.get('state')}&code=fixture-code`,
        { headers: { cookie: cookie.split(';')[0] } }) };
    },
    async finish(request, fetcher, at = now) {
      const state = await openSignInCallback({ request, config, binding: use, now: at });
      return completeSignIn({ request, state, config, binding: use, consumeChallenge: this.consumeChallenge, fetcher, now: at });
    },
  };
}
const google = (nonce, change = {}, calls = []) => async (url, init) => {
  calls.push({ url: String(url), redirect: init.redirect, body: init.body });
  if (String(url) === SIGN_IN_PROVIDERS.google.jwksUrl) return Response.json({ keys: [jwk] });
  assert.equal(String(url), SIGN_IN_PROVIDERS.google.tokenUrl);
  return Response.json({ id_token: await signed({ iss: 'https://accounts.google.com', aud: clients.google.id, sub: 'google-1', nonce,
    iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300, ...change }) });
};
const failure = (status, message) => error => error instanceof SignInFailure && error.status === status && message.test(error.message);

test('Google sign-in asks only for identity and returns the verified account once', async () => {
  resetSignedIdentityKeyCacheForTest();
  const product = host(), attempt = await product.begin('google'), query = attempt.url.searchParams, calls = [];
  assert.equal(attempt.url.origin + attempt.url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.deepEqual([query.get('scope'), query.get('code_challenge_method'), query.get('redirect_uri')], ['openid', 'S256', `${origin}/auth/callback`]);
  assert.doesNotMatch(attempt.url.href, /fixture-google-secret/);
  assert.match(attempt.cookie, /^__Host-first-sign-in=[\w.-]+; Path=\/; Max-Age=300; Secure; HttpOnly; SameSite=Lax$/);
  const fetcher = google(query.get('nonce'), {}, calls);
  assert.deepEqual(await product.finish(attempt.request, fetcher), { provider: 'google', issuer: 'https://accounts.google.com', subject: 'google-1' });
  assert.ok(calls.every(call => call.redirect === 'manual'));
  const sent = calls.length;
  await assert.rejects(product.finish(attempt.request, fetcher), failure(401, /already used/));
  assert.equal(calls.length, sent, 'a replay reaches no provider');
});

test('Google identity is refused when any bound claim differs', async () => {
  const seconds = Math.floor(now / 1000);
  for (const change of [{ nonce: 'wrong' }, { aud: 'another-client' }, { iss: 'https://evil.example' }, { exp: seconds - 1 },
    { iat: seconds - 100 }, { azp: 'another-client' }, { aud: [clients.google.id, 'another-client'] }, { sub: '' }]) {
    const product = host(), attempt = await product.begin('google');
    await assert.rejects(product.finish(attempt.request, google(attempt.url.searchParams.get('nonce'), change)),
      failure(401, /Google (identity could not be verified|sign-in binding is invalid)/), JSON.stringify(change));
  }
});

test('GitHub sign-in accepts only a token without repository scopes', async () => {
  for (const [scope, accepted] of [['', true], ['repo', false]]) {
    const product = host(), attempt = await product.begin('github');
    assert.equal(attempt.url.searchParams.has('scope'), false);
    const result = product.finish(attempt.request, async url => String(url) === 'https://api.github.com/user' ? Response.json({ id: 42 })
      : Response.json({ access_token: `gho_${'a'.repeat(40)}`, token_type: 'bearer', scope }));
    if (accepted) assert.deepEqual(await result, { provider: 'github', issuer: 'https://github.com', subject: '42' });
    else await assert.rejects(result, failure(401, /profile-only/));
  }
});

test('state belongs to one product, one browser and five minutes', async () => {
  const product = host(), attempt = await product.begin('google'), unreachable = async () => assert.fail('no provider call');
  await assert.rejects(host(other).finish(attempt.request, unreachable), failure(401, /browser state is invalid/));
  await assert.rejects(product.finish(new Request(attempt.request.url), unreachable), failure(401, /browser state is invalid/));
  await assert.rejects(product.finish(attempt.request, unreachable, now + 300_000), failure(401, /expired/));
  await assert.rejects(product.finish(new Request(attempt.request, { method: 'POST' }), unreachable), failure(405, /GET/));
  const sealed = attempt.cookie.split(';')[0].split('=')[1];
  assert.equal((await openSignInState(sealed, secret, 'first-v1', now)).returnTo, '/editor?file=a');
  assert.equal(await openSignInState(`${sealed}a`, secret, 'first-v1', now), null);
  assert.match(signInCookie(binding, ''), /Max-Age=0/);
});

test('a host cannot leave out replay protection or product names', async () => {
  const product = host(), attempt = await product.begin('google');
  await assert.rejects(product.begin('google', { saveChallenge: undefined }), /saveChallenge/);
  const state = await openSignInCallback({ request: attempt.request, config, binding, now });
  await assert.rejects(completeSignIn({ request: attempt.request, state, config, binding, now }), /consumeChallenge/);
  for (const change of [{ callbackPath: '//evil.example' }, { cookieName: 'plain' }, { purpose: '' }])
    await assert.rejects(product.begin('google', { binding: { ...binding, ...change } }), /callbackPath/);
});

test('configuration, origins and return paths fail closed', async () => {
  const read = change => readSignInConfiguration({ secret, origins: [origin], clients, ...change });
  for (const change of [{ secret: 'short' }, { origins: [] }, { origins: ['http://evil.example'] }, { origins: [`${origin}/path`] },
    { clients: {} }, { clients: { google: { id: clients.google.id, secret: '' } } }, { clients: { unknown: clients.google } }, { allowLoopbackPorts: 'true' }])
    assert.equal(read(change), null, JSON.stringify(change));
  assert.equal(isAllowedSignInOrigin('http://127.0.0.1:5173', config), false);
  const local = read({ allowLoopbackPorts: true });
  assert.equal(isAllowedSignInOrigin('http://127.0.0.1:5173', local), true);
  for (const candidate of ['http://localhost:5173', 'https://127.0.0.1:5173', 'http://127.0.0.1:5173/x']) assert.equal(isAllowedSignInOrigin(candidate, local), false);
  for (const path of ['//evil.example', '/\\evil.example', '/\nx', 'https://evil.example', undefined]) assert.equal(safeSignInReturnTo(path), null);
  await assert.rejects(host().begin('google', { origin: 'https://evil.example' }), failure(400, /not allowed/));
  await assert.rejects(host().begin('constructor'), failure(400, /configured sign-in provider/));
});

test('provider errors use fixed copy, are not retried and never repeat provider text', async () => {
  const leak = 'private-provider-text';
  for (const [response, status, message] of [
    [() => Response.json({ error: 'invalid_client', error_description: leak }, { status: 401 }), 503, /client ID or secret/],
    [() => Response.json({ error: leak }, { status: 400 }), 401, /not accepted/],
    ...[['redirect_uri_mismatch', 503, /callback address/], ['unauthorized_client', 503, /not enabled/], ['deleted_client', 503, /not enabled/],
      ['invalid_grant', 401, /fresh authorization/], ['invalid_request', 502, /request format/], ['unsupported_grant_type', 502, /request format/],
      ['temporarily_unavailable', 503, /temporarily/]].map(([error, status, message]) =>
      [() => Response.json({ error, error_description: leak }, { status: 400 }), status, message]),
    [() => Response.json({}, { headers: { 'x-ratelimit-remaining': '0' } }), 429, /quota/],
    [() => new Response(leak, { status: 429 }), 429, /quota/],
    [() => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }), 502, /unsafe redirect/],
    [() => new Response('x'.repeat(65_537)), 502, /too large/],
    [() => new Response(leak), 502, /unavailable/],
  ]) {
    const product = host(), attempt = await product.begin('google');
    let calls = 0;
    await assert.rejects(product.finish(attempt.request, async () => { calls += 1; return response(); }), error => {
      assert.doesNotMatch(error.message, new RegExp(leak));
      return failure(status, message)(error);
    });
    assert.equal(calls, 1);
  }
});

test('signing keys are cached, refreshed once for an unknown key and never followed through a redirect', async () => {
  const keys = { issuer: 'https://issuer.example', audience: 'fixture-audience', jwksUrl: 'https://issuer.example/certs', jwksTimeoutMs: 1000, jwksCacheTtlMs: 60_000 };
  const token = await signed({ iss: keys.issuer, aud: keys.audience, sub: 'one', exp: Math.floor(now / 1000) + 60 });
  resetSignedIdentityKeyCacheForTest();
  let served = [{ ...jwk, kid: 'older' }], calls = 0;
  const fetchKeys = async request => { calls += 1; assert.equal(request.redirect, 'manual'); const body = { keys: served }; served = [jwk]; return Response.json(body); };
  for (let index = 0; index < 2; index += 1) assert.equal((await verifySignedIdentityToken(token, keys, fetchKeys)).ok, true);
  assert.equal(calls, 2);
  resetSignedIdentityKeyCacheForTest();
  assert.deepEqual(await verifySignedIdentityToken(token, keys, async () => new Response(null, { status: 302 })), { ok: false });
  assert.deepEqual(await verifySignedIdentityToken(token.slice(0, -8) + 'AAAAAAAA', keys, async () => Response.json({ keys: [jwk] })), { ok: false });
});
