import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createResolver, validateManifest } from '../resolver.mjs';
import { marketRestRoutes } from '../connectors/moomoo-market-rest.mjs';
import { securitiesHistoryRoutes } from '../connectors/moomoo-securities-history.mjs';
import { watchlistRestRoutes } from '../connectors/moomoo-watchlist.mjs';
import { transcribeAudio, synthesizeSpeech } from '../connectors/openai-audio.mjs';
import { buildHitpayPaymentRequest } from '../connectors/hitpay.mjs';
import { buildStripePaymentLink } from '../connectors/stripe-payment-link.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const ignoredNames = new Set(['.git', 'node_modules', '.DS_Store', '.local-plans']);

function walkRepo(dir = repoRoot, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (ignoredNames.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walkRepo(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function countLines(text) {
  if (!text.length) return 0;
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text;
  return trimmed.split('\n').length;
}

function extractModuleSpecifiers(source) {
  const specs = [];
  const staticPattern = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const dynamicPattern = /\bimport\s*\(\s*['"]([^'"]+)['"]/g;
  for (const pattern of [staticPattern, dynamicPattern]) {
    for (const match of source.matchAll(pattern)) specs.push(match[1]);
  }
  return specs;
}

test('every repository file stays strictly below 600 lines and 500,000 bytes', () => {
  const files = walkRepo();
  assert.ok(files.length >= 80);
  const violations = [];
  for (const file of files) {
    const rel = relative(repoRoot, file);
    const bytes = statSync(file).size;
    if (bytes >= 500_000) violations.push(`${rel}: ${bytes} bytes >= 500000`);
    const text = readFileSync(file, 'utf8');
    const lines = countLines(text);
    if (lines >= 600) violations.push(`${rel}: ${lines} lines >= 600`);
  }
  assert.deepEqual(violations, []);
});

test('shipped library and connector modules contain zero console or process.stdout writes', () => {
  const files = walkRepo().filter(file => {
    const rel = relative(repoRoot, file).replaceAll('\\', '/');
    if (!rel.endsWith('.mjs')) return false;
    if (rel.startsWith('test/') || rel.startsWith('tools/') || rel.startsWith('bin/')) return false;
    if (rel === 'mcp/stdio.mjs') return false;
    return true;
  });
  assert.ok(files.length >= 30);
  const violations = [];
  for (const file of files) {
    const rel = relative(repoRoot, file);
    const source = readFileSync(file, 'utf8');
    if (/\bconsole\s*\.\s*(?:log|info|warn|error|debug|dir|trace)\b/.test(source) || /\bprocess\.stdout\b/.test(source)) {
      violations.push(rel);
    }
  }
  assert.deepEqual(violations, []);
});

test('portable library and connector modules have zero external npm or node:* imports', () => {
  const isNodeOnlyMjs = rel => rel === 'connectors/github-mcp.mjs'
    || rel === 'connectors/lark-cli.mjs'
    || rel === 'connectors/alibaba-cloud-core.mjs'
    || rel === 'connectors/alibaba-cloud-core-mcp.mjs'
    || rel === 'transfer/file-sync-folder.mjs'
    || (rel.startsWith('mcp/') && rel !== 'mcp/webmcp.mjs');
  const files = walkRepo().filter(file => {
    const rel = relative(repoRoot, file).replaceAll('\\', '/');
    return rel.endsWith('.mjs') && !rel.startsWith('test/') && !rel.startsWith('tools/') && !rel.startsWith('bin/');
  });
  assert.ok(files.length >= 30);
  const externalViolations = [];
  const nodeViolations = [];
  for (const file of files) {
    const rel = relative(repoRoot, file).replaceAll('\\', '/');
    const specs = extractModuleSpecifiers(readFileSync(file, 'utf8'));
    for (const spec of specs) {
      if (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('node:')) {
        externalViolations.push(`${rel} -> ${spec}`);
      }
      if (spec.startsWith('node:') && !isNodeOnlyMjs(rel)) {
        nodeViolations.push(`${rel} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(externalViolations, []);
  assert.deepEqual(nodeViolations, []);
});

test('connectors/profiles.json preserves exact Git blob SHA-1 revisions and SHA-256 schemaDigests', () => {
  const profiles = JSON.parse(readFileSync(new URL('../connectors/profiles.json', import.meta.url), 'utf8'));
  const connectorById = {
    'media/hyperframes-import': 'hyperframes.mjs',
    'trading/moomoo-snapshot': 'moomoo.mjs',
    'commerce/hitpay': 'hitpay.mjs',
    'commerce/stripe-payment-link': 'stripe-payment-link.mjs',
    'commerce/stripe-directory': 'stripe-directory.mjs',
    'geo/google-maps-mcp': 'google-maps-mcp.mjs',
    'vcs/github-mcp': 'github-mcp.mjs',
    'web/app-manifest': 'web-app-manifest.mjs',
    'web/app-capabilities': 'web-app-capabilities.mjs',
    'cloud/cloudflare-mcp': 'hosted-mcp.mjs',
    'open-data/public-catalog': 'open-data-catalog.mjs',
    'data/lark-base-database': 'lark-base-database.mjs',
    'data/lark-base': 'lark-base.mjs',
    'data/lark-sheets': 'lark-sheets.mjs',
    'data/lark-doc': 'lark-doc.mjs',
    'data/lark-wiki': 'lark-wiki.mjs',
    'ads/tiktok-ads': 'tiktok-ads.mjs',
    'social/x-mcp': 'x-mcp.mjs',
    'messaging/whatsapp-business-tools-mcp': 'whatsapp-business-tools-mcp.mjs',
  };
  assert.ok(Array.isArray(profiles) && profiles.length >= 6);
  for (const manifest of profiles) {
    validateManifest(manifest);
    const { schemaDigest, revision, ...schema } = manifest;
    const expectedSchemaDigest = createHash('sha256').update(JSON.stringify(schema)).digest('hex');
    assert.equal(schemaDigest, expectedSchemaDigest, `schemaDigest drift for ${manifest.id}`);
    const file = connectorById[manifest.id];
    assert.ok(file, `unmapped profile id ${manifest.id}`);
    const bytes = readFileSync(new URL('../connectors/' + file, import.meta.url));
    const expectedRevision = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    assert.equal(revision, expectedRevision, `blob SHA-1 drift for ${file}`);
  }
});

test('moomoo-catalog.json and moomoo-fields.json keep authority:false and never mount the 11 mutating routes', () => {
  const catalog = JSON.parse(readFileSync(new URL('../connectors/moomoo-catalog.json', import.meta.url), 'utf8'));
  const fields = JSON.parse(readFileSync(new URL('../connectors/moomoo-fields.json', import.meta.url), 'utf8'));
  assert.equal(catalog.authority, false);
  assert.equal(fields.authority, false);
  assert.equal(catalog.tools.length, 107);
  assert.equal(fields.tools.length, 107);

  const mutatingTools = catalog.tools.filter(tool =>
    (!tool.http.startsWith('GET ') && !tool.http.startsWith('POST /api/v1.0/quote/')) ||
    tool.name === 'quote_modify_user_security'
  ).filter(tool => !['account_combo_trading_info', 'account_orders_detail'].includes(tool.name));

  assert.deepEqual(mutatingTools.map(tool => tool.name).sort(), [
    'crypto_account_cancel_order',
    'crypto_account_create_order',
    'crypto_account_modify_order',
    'quote_modify_user_security',
    'sim_trade_cancel_order',
    'sim_trade_input_order',
    'sim_trade_modify_order',
    'trading_order_cancel',
    'trading_order_confirm',
    'trading_order_place',
    'trading_order_replace',
  ]);

  const implementedRoutes = new Set([
    ...Object.keys(marketRestRoutes),
    ...Object.keys(watchlistRestRoutes),
    ...Object.keys(securitiesHistoryRoutes),
  ]);
  for (const tool of mutatingTools) {
    assert.equal(implementedRoutes.has(tool.name), false, `mutating route ${tool.name} must not be mounted`);
  }
});

test('ADLC $0 cost/locality gate, loopback SSRF boundary and sandbox/test defaults fail closed', async () => {
  const fixture = JSON.parse(readFileSync(new URL('../fixtures/quote.json', import.meta.url), 'utf8'));
  for (const [costUsd, offline] of [[0.01, true], [null, true], [0, false], [0, undefined]]) {
    const resolver = createResolver([{
      manifest: fixture,
      bindings: { direct: { revision: fixture.revision, schemaDigest: fixture.schemaDigest, costUsd, offline, invoke() {} } },
    }]);
    const decision = await resolver.invoke({
      ...fixture, route: 'direct', required: ['decimal-text'], acceptedLosses: [],
    }, {}, {});
    assert.deepEqual(decision, { ok: false, reason: 'cost_or_locality_unknown' });
  }

  for (const badUrl of [
    'https://api.openai.com/v1',
    'http://169.254.169.254/v1',
    'http://user:pass@127.0.0.1:8080/v1',
    'http://127.0.0.1:8080/v1/extra',
    'file:///etc/passwd',
  ]) {
    await assert.rejects(synthesizeSpeech({ baseUrl: badUrl, model: 'tts-1', input: 'hi', voice: 'alloy' }), /loopback \/v1/);
    await assert.rejects(transcribeAudio({ baseUrl: badUrl, model: 'whisper-1', file: new Blob(['x']) }), /loopback \/v1/);
  }

  const hitpayDefault = buildHitpayPaymentRequest({ credential: 'api-key', amount: '10.00', currency: 'SGD' });
  assert.equal(hitpayDefault.env, 'sandbox');
  assert.equal(hitpayDefault.liveMoney, false);
  assert.deepEqual(hitpayDefault.headers['X-BUSINESS-API-KEY'], { env: 'HITPAY_API_KEY' });

  const stripeDefault = buildStripePaymentLink({
    idempotencyKey: 'fixture-key-1',
    lineItems: [{ price: 'price_12345678', quantity: 1 }],
  });
  assert.equal(stripeDefault.mode, 'test');
  assert.equal(stripeDefault.liveMoney, false);
  assert.deepEqual(stripeDefault.headers.Authorization, { env: 'STRIPE_RESTRICTED_KEY', scheme: 'Bearer', keyPrefix: 'rk_test_' });
});
