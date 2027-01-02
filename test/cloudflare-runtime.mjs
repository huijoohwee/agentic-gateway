// Builds the Worker and runs it on the Cloudflare runtime. Every outbound request is answered by a fixture.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGatewaySkillStore } from '../mcp/skills.mjs';
import { verifyGatewayDeployment } from '../tools/cloudflare-deployment.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUTPUT = join(ROOT, '.cloudflare');
const ORIGIN = 'https://agentic-gateway.example.workers.dev';
const PROTOCOL = '2026-07-28';
const REVISION = 'a'.repeat(40);
const USER_AGENT = 'agentic-gateway/0.1.0 (+https://github.com/huijoohwee/agentic-gateway)';
const NAME_FIELD = { 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri' };

// Miniflare comes with the declared Cloudflare Vite plugin.
const miniflarePath = createRequire(import.meta.resolve('@cloudflare/vite-plugin')).resolve('miniflare');

const FIXTURES = {
  'https://data.gov.sg': url => ({ success: true, result: { resource_id: url.searchParams.get('resource_id'), total: 1,
    records: [{ month: '2026-03', uen: '202012345A', entity_name: 'EXAMPLE PTE LTD', resale_price: '550000' }] } }),
  'https://api-open.data.gov.sg': () => ({ code: 0, data: { items: [{ timestamp: '2026-05-01T08:00:00+08:00',
    forecasts: [{ area: 'Bedok', forecast: 'Cloudy' }], readings: { psi_twenty_four_hourly: { national: 42 } } }] } }),
  'https://tablebuilder.singstat.gov.sg': () => ({ Data: { id: 'M085851', uom: 'Number',
    row: [{ rowNo: '1', rowText: 'Total', columns: [{ key: '2026-01', value: '5000' }] }] } }),
};

const outbound = [];
const unexpected = [];
let redirecting = false;
let config;
let runtime;
let Response_;
const hadOutput = existsSync(OUTPUT);

function answerOutbound(request) {
  const url = new URL(request.url);
  outbound.push({ url, userAgent: request.headers.get('user-agent') });
  const fixture = FIXTURES[url.origin];
  if (!fixture) {
    unexpected.push(request.url);
    return new Response_('unexpected', { status: 400 });
  }
  if (redirecting) return new Response_(null, { status: 302, headers: { Location: 'https://elsewhere.example/' } });
  return Response_.json(fixture(url));
}

before(async () => {
  execFileSync(process.execPath, ['tools/build-cloudflare-assets.mjs', 'build'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000,
    env: { ...process.env, CI: '1', CF_SEND_TELEMETRY: 'false', WRANGLER_SEND_METRICS: 'false' },
  });
  const miniflare = await import(pathToFileURL(miniflarePath).href);
  Response_ = miniflare.Response;
  const worker = join(OUTPUT, 'output/v1/workers/default');
  const bundle = join(worker, 'bundle');
  config = JSON.parse(await readFile(join(worker, 'worker.config.json'), 'utf8'));
  const modules = {};
  for (const entry of await readdir(bundle, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = relative(bundle, path).split(sep).join('/');
    const type = name.endsWith('.js') ? 'esm' : name.endsWith('.map') ? 'sourcemap' : null;
    assert.ok(type, `unexpected Worker module ${name}`);
    modules[name] = { type, contents: await readFile(path, 'utf8') };
  }
  runtime = new miniflare.Miniflare({
    host: '127.0.0.1', port: 0, cf: false, enableDevRegistry: false, telemetry: { enabled: false },
    workers: [{
      config: {
        ...config,
        // Miniflare leaves the version tag empty, so this stands in for the tag that deployment sets.
        env: { ...config.env, CF_VERSION_METADATA: { type: 'json', value: { id: 'test', tag: REVISION, timestamp: '' } } },
        manifest: { mainModule: config.manifest.mainModule, modulesRoot: bundle, modules },
        assets: { ...config.assets, directory: join(worker, 'assets'), hasUserWorker: true },
      },
      dev: { stripCfConnectingIp: false, outboundService: { type: 'fetcher', handler: answerOutbound } },
    }],
  });
  await runtime.ready;
});

after(async () => {
  await runtime?.dispose();
  // The repository scan in `npm test` does not expect build output.
  if (!hadOutput) await rm(OUTPUT, { recursive: true, force: true });
});

let calls = 0;
async function rpc(method, params = {}) {
  calls += 1;
  const name = params[NAME_FIELD[method]];
  const response = await runtime.dispatchFetch(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'MCP-Protocol-Version': PROTOCOL, 'Mcp-Method': method,
      ...(name ? { 'Mcp-Name': name } : {}), 'CF-Connecting-IP': `198.51.100.${(calls % 200) + 1}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: calls, method, params: { ...params,
      _meta: { 'io.modelcontextprotocol/protocolVersion': PROTOCOL, 'io.modelcontextprotocol/clientCapabilities': {} } } }),
  });
  const reply = await response.json();
  assert.equal(response.status, 200, `${method} ${name ?? ''}: ${JSON.stringify(reply)}`);
  assert.ok(reply.result, `${method} ${name ?? ''}: ${JSON.stringify(reply)}`);
  return reply.result;
}

test('the built configuration samples traces, closes previews and binds no secret', () => {
  assert.equal(config.compatibilityDate, '2026-12-22');
  assert.equal(config.workersDev, true);
  assert.equal(config.previewUrls, false);
  assert.deepEqual(config.observability, { enabled: true, redactQueryString: true, traces: { enabled: true, headSamplingRate: 0.1 } });
  assert.deepEqual(Object.fromEntries(Object.entries(config.env).map(([key, binding]) => [key, binding.type])), {
    ASSETS: 'assets', GATEWAY_BURST: 'rate-limit', AGENTIC_GATEWAY_PROFILE: 'text', AGENTIC_GATEWAY_ENABLE_OPEN_DATA: 'text', CF_VERSION_METADATA: 'version-metadata',
  });
});

test('the Worker serves its pages and keeps runtime files private', async () => {
  for (const [path, status] of [['/healthz', 200], ['/readyz', 200], ['/', 200], ['/sw.js', 200], ['/__gateway-runtime/package.json', 404]]) {
    const response = await runtime.dispatchFetch(`${ORIGIN}${path}`);
    const body = await response.text();
    assert.equal(response.status, status, `${path}: ${body.slice(0, 500)}`);
  }
});

test('discovery, resources and prompts work and only usable tools are offered', async () => {
  const discovery = await rpc('server/discover');
  assert.ok(discovery.capabilities.extensions['io.modelcontextprotocol/skills']);
  const local = createGatewaySkillStore(['gateway.open_data.catalog']);
  const { skills } = await rpc('skills/list');
  assert.deepEqual(skills, await local.list());
  assert.equal(skills.length, 1);
  const [skill] = skills;
  assert.deepEqual((await rpc('skills/get', { uri: skill.uri })).skill, skill);
  for (const {uri} of skill.resources) {
    assert.deepEqual((await rpc('resources/read', { uri })).contents, (await local.read(uri)).contents);
  }
  const names = (await rpc('tools/list')).tools.map(tool => tool.name);
  assert.equal(names.length, 14);
  assert.deepEqual(names.filter(name => /onemap|lta_query|whatsapp/.test(name)), []);
  const { resources } = await rpc('resources/list');
  assert.ok(resources.length > 0);
  for (const { uri } of resources) assert.ok((await rpc('resources/read', { uri })).contents.length > 0, uri);
  const { prompts } = await rpc('prompts/list');
  assert.ok(prompts.length > 0);
  for (const prompt of prompts) {
    const args = Object.fromEntries((prompt.arguments ?? []).filter(arg => arg.required).map(arg => [arg.name, 'Bedok']));
    assert.ok((await rpc('prompts/get', { name: prompt.name, arguments: args })).messages.length > 0, prompt.name);
  }
});

test('every offered data tool reads from its publisher with the client identifier', async () => {
  const checks = [
    ['portal_query', { dataset: 'hdb_resale_prices', limit: 1 }],
    ['corporate_lookup', { uen: '202012345A', limit: 1 }],
    ['realtime_environment', { feed: 'two-hr-forecast', limit: 1 }],
    ['singstat_query', { table: 'business_formations', limit: 1 }],
  ];
  for (const [tool, args] of checks) {
    const sent = outbound.length;
    const result = await rpc('tools/call', { name: `gateway.open_data.${tool}`, arguments: args });
    assert.ok(!result.isError, `${tool}: ${JSON.stringify(result.structuredContent)}`);
    assert.equal(result.structuredContent.returnedCount, 1, tool);
    assert.equal(outbound.length, sent + 1, tool);
    assert.equal(outbound.at(-1).userAgent, USER_AGENT, tool);
  }
});

test('the checks that follow a deployment pass on the built Worker', async () => {
  const fetchImpl = (url, init) => runtime.dispatchFetch(String(url), { ...init, headers: { ...init.headers, 'CF-Connecting-IP': '203.0.113.9' } });
  assert.deepEqual(await verifyGatewayDeployment({ origin: ORIGIN, revision: REVISION, fetchImpl }), { requests: 4, identity: 'verified', data: 'verified' });
});

test('a redirect from a publisher is refused without being followed', async () => {
  redirecting = true;
  try {
    const sent = outbound.length;
    const result = await rpc('tools/call', { name: 'gateway.open_data.realtime_environment', arguments: { feed: 'psi' } });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.code, 'OPEN_DATA_REDIRECT_REFUSED');
    assert.equal(outbound.length, sent + 1);
  } finally {
    redirecting = false;
  }
  assert.deepEqual(unexpected, []);
});

// Node accepts request options that Cloudflare refuses, so only this runtime proves a Google sign-in can finish.
test('Google sign-in completes on the Cloudflare runtime', async () => {
  const { Miniflare } = await import(pathToFileURL(miniflarePath).href);
  const source = name => readFile(join(ROOT, 'connectors', name), 'utf8');
  const main = `
    import { completeSignIn, openSignInCallback, readSignInConfiguration, startSignIn } from './identity-sign-in.mjs';
    const origin = 'https://app.example.test', audience = 'fixture.apps.googleusercontent.com', now = Date.now();
    const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const text = value => encode(new TextEncoder().encode(JSON.stringify(value)));
    export default { async fetch() {
      try {
        const config = readSignInConfiguration({ secret: 'fixture-sealing-'.repeat(3), origins: [origin], clients: { google: { id: audience, secret: 'fixture-google-secret' } } });
        const binding = { callbackPath: '/callback', cookieName: '__Host-fixture', purpose: 'fixture' }, stored = new Set();
        const { location, cookie } = await startSignIn({ provider: 'google', origin, returnTo: '/', config, binding, now, saveChallenge: hash => stored.add(hash) });
        const query = new URL(location).searchParams;
        const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
        const { n, e } = await crypto.subtle.exportKey('jwk', pair.publicKey);
        const fetcher = async (url, init) => {
          new Request(url, init); // The runtime checks the options as a real call would.
          if (url.endsWith('/certs')) return Response.json({ keys: [{ kid: 'k', kty: 'RSA', alg: 'RS256', use: 'sig', n, e }] });
          const body = text({ alg: 'RS256', kid: 'k' }) + '.' + text({ iss: 'https://accounts.google.com', aud: audience, sub: 'owner', nonce: query.get('nonce'), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 });
          const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body));
          return Response.json({ id_token: body + '.' + encode(new Uint8Array(signature)) });
        };
        const request = new Request(origin + '/callback?code=fixture&state=' + query.get('state'), { headers: { cookie: cookie.split(';')[0] } });
        const state = await openSignInCallback({ request, config, binding, now });
        return Response.json(await completeSignIn({ request, state, config, binding, fetcher, now, consumeChallenge: hash => stored.delete(hash) }));
      } catch (error) { return Response.json({ error: String(error) }); }
    } };`;
  const modules = { 'index.js': { type: 'esm', contents: main } };
  for (const name of ['identity-sign-in.mjs', 'signed-identity-token.mjs']) modules[name] = { type: 'esm', contents: await source(name) };
  const worker = new Miniflare({ host: '127.0.0.1', port: 0, cf: false, enableDevRegistry: false, telemetry: { enabled: false },
    workers: [{ config: { name: 'sign-in', compatibilityDate: config.compatibilityDate,
      manifest: { mainModule: 'index.js', modulesRoot: join(ROOT, 'connectors'), modules } } }] });
  try {
    assert.deepEqual(await (await worker.dispatchFetch('http://sign-in.test/')).json(),
      { provider: 'google', issuer: 'https://accounts.google.com', subject: 'owner' });
  } finally { await worker.dispose(); }
});
