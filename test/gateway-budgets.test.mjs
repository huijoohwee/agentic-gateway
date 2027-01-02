import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateManifest } from '../resolver.mjs';
import { WireNumber, decimal, readWire } from '../connectors/moomoo-rest-wire.mjs';
import { decodeHttp402Challenge, encodeHttp402Challenge } from '../connectors/x402-wire.mjs';
import { createHostedMcpGateway } from 'agentic-gateway/provider-profiles';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const COMPACT_CATALOGS = new Set([
  'package-lock.json',
  'connectors/moomoo-catalog.json',
  'connectors/moomoo-fields.json',
  'references/browse.json',
  'references/index.json',
  'catalog/index.json',
]);
const INTERNAL_CONNECTOR_HELPERS = new Set([
  'alibaba-cloud-core-backend.mjs',
  'alibaba-cloud-core-mcp.mjs',
  'hosted-mcp.mjs',
  'lark-base-database-wire.mjs',
  'readonly-mcp.mjs',
  'record-snapshot-internal.mjs',
  'moomoo-rest-wire.mjs',
  'moomoo-analyst-consensus.mjs',
  'moomoo-ark.mjs',
  'moomoo-calendar.mjs',
  'moomoo-capital-flow.mjs',
  'moomoo-company.mjs',
  'moomoo-corporate-actions.mjs',
  'moomoo-crypto-report.mjs',
  'moomoo-financials-helpers.mjs',
  'moomoo-ipo.mjs',
  'moomoo-jp-performance.mjs',
  'moomoo-market-rest-routes.mjs',
  'moomoo-rank.mjs',
  'moomoo-research.mjs',
  'moomoo-valuation.mjs',
]);
const CONNECTOR_SOURCE_BY_PROFILE_ID = Object.freeze({
  'media/hyperframes-import': 'hyperframes.mjs',
  'trading/moomoo-snapshot': 'moomoo.mjs',
  'commerce/hitpay': 'hitpay.mjs',
  'commerce/stripe-payment-link': 'stripe-payment-link.mjs',
  'commerce/stripe-directory': 'stripe-directory.mjs',
  'geo/google-maps-mcp': 'google-maps-mcp.mjs',
  'vcs/github-mcp': 'github-mcp.mjs',
  'commerce/a2a-x402': 'x402-facilitator.mjs',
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
});

function trackedAndAuthoredFiles() {
  const tracked = execFileSync('git', ['--no-optional-locks', 'ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const untracked = execFileSync('git', ['--no-optional-locks', 'ls-files', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  return [...new Set([...tracked, ...untracked])].filter(f => existsSync(join(ROOT, f)) && statSync(join(ROOT, f)).isFile());
}

test('authored files obey <=600L ceiling and <500,000 B chunk ceiling', () => {
  const files = trackedAndAuthoredFiles();
  assert.ok(files.length > 50);
  for (const rel of files) {
    if (rel === 'package-lock.json') continue;
    const bytes = readFileSync(join(ROOT, rel));
    assert.ok(bytes.byteLength < 500_000, `${rel} exceeds 500,000 B (${bytes.byteLength} B)`);
    if (COMPACT_CATALOGS.has(rel)) continue;
    const text = bytes.toString('utf8');
    const lines = text.length === 0 ? 0 : text.replace(/\n$/, '').split('\n').length;
    assert.ok(lines <= 600, `${rel} has ${lines} lines (ceiling 600)`);
  }
});

test('package exports, .d.mts contracts, and profile manifest digests stay synchronized', async () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const [, target] of Object.entries(pkg.exports)) {
    const obj = typeof target === 'string' ? { default: target } : target;
    for (const p of Object.values(obj)) {
      if (!p.includes('*')) assert.ok(existsSync(join(ROOT, p)), `Missing export target ${p}`);
    }
  }
  for (const file of readdirSync(join(ROOT, 'connectors'))) {
    if (!file.endsWith('.mjs') || INTERNAL_CONNECTOR_HELPERS.has(file)) continue;
    const slug = file.slice(0, -4);
    assert.ok(import.meta.resolve(`agentic-gateway/connectors/${slug}`), `Unresolvable connector ${slug}`);
  }
  for (const modName of ['moomoo-rest-wire', 'x402-qualification', 'x402-wire', 'x402-facilitator', 'web-app-manifest', 'web-app-capabilities']) {
    const mod = await import(`../connectors/${modName}.mjs`);
    const dts = readFileSync(join(ROOT, 'connectors', `${modName}.d.mts`), 'utf8');
    for (const exported of Object.keys(mod)) {
      assert.ok(dts.includes(exported), `${modName}.d.mts missing export ${exported}`);
    }
  }
  const profileList = JSON.parse(readFileSync(join(ROOT, 'connectors/profiles.json'), 'utf8'));
  const fragmentDir = join(ROOT, 'connectors/profiles');
  const fragmentProfiles = existsSync(fragmentDir)
    ? readdirSync(fragmentDir).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(join(fragmentDir, f), 'utf8')))
    : [];
  for (const manifest of [...profileList, ...fragmentProfiles]) {
    validateManifest(manifest);
    const { schemaDigest, revision, ...schema } = manifest;
    assert.equal(createHash('sha256').update(JSON.stringify(schema)).digest('hex'), schemaDigest);
    const srcFile = CONNECTOR_SOURCE_BY_PROFILE_ID[manifest.id];
    assert.ok(srcFile, `Unmapped connector source for ${manifest.id}`);
    const srcBytes = readFileSync(join(ROOT, 'connectors', srcFile));
    const expectedBlob = createHash('sha1').update(`blob ${srcBytes.length}\0`).update(srcBytes).digest('hex');
    assert.equal(expectedBlob, revision, `Stale blob revision for ${manifest.id}`);
  }
});

test('readWire and x402-wire preserve exact numeric fidelity when JSON.parse context.source is absent', () => {
  const originalParse = JSON.parse;
  JSON.parse = (text, reviver) => originalParse(text, reviver ? (k, v) => reviver(k, v, undefined) : undefined);
  try {
    const wire = '{"sequence":9007199254740993,"price":302.20,"quoted":"302.20","count":7}';
    const parsed = readWire(wire, new Set(['sequence', 'price', 'quoted']));
    assert.ok(parsed.sequence instanceof WireNumber);
    assert.equal(decimal(parsed.sequence), '9007199254740993');
    assert.equal(decimal(parsed.price), '302.20');
    assert.equal(typeof parsed.quoted, 'string');
    assert.equal(parsed.count, 7);

    const rawMode = readWire('{"price":180.50}', new Set(['price']), { rawStrings: true });
    assert.equal(rawMode.price, '180.50');

    const encoded = encodeHttp402Challenge({
      x402Version: 2,
      accepts: [{ scheme: 'exact', network: 'eip155:8453', amount: '1000000', asset: '0x01', payTo: '0x02' }],
    });
    const decoded = decodeHttp402Challenge({ status: 402, headers: encoded.headers });
    assert.equal(decoded.accepts[0].amount, '1000000');
    assert.throws(() => decodeHttp402Challenge({
      status: 402, headers: {},
      bodyText: '{"x402Version":2,"accepts":[{"scheme":"exact","network":"eip155:8453","amount":1000000,"asset":"0x01","payTo":"0x02"}]}',
    }), /INVALID_AMOUNT/);
  } finally {
    JSON.parse = originalParse;
  }
});

test('self-hosted-mcp call is bounded by an AbortSignal deadline below the 30s reservation', async () => {
  // Self-hosted endpoints are untrusted third-party servers; the gateway caps their wall-clock
  // at 10s. We exercise the deadline mechanism (min(SELF_HOSTED_CALL_TIMEOUT_MS, remainingMs))
  // using a short reservation remainder so the test stays fast.
  const freeGrant = effect => ({
    effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
    expiresAt: Date.now() + 500, bearerToken: 'fixture-self-hosted-mcp',
  });
  const gateway = await createHostedMcpGateway([{
    provider: 'self-hosted-mcp', endpoint: 'https://mcp.example.com/mcp',
    tools: ['whoami'], readOnly: true, reserve: freeGrant,
  }], {
    fetchImpl(_url, {signal}) {
      assert.ok(signal instanceof AbortSignal);
      return new Promise((_resolve, reject) => {
        // AbortSignal.timeout uses an unref'd timer; a ref'd keepalive lets it fire.
        const keepAlive = setTimeout(() => reject(new Error('deadline did not fire')), 2000);
        signal.addEventListener('abort', () => {
          clearTimeout(keepAlive);
          reject(signal.reason);
        }, {once: true});
      });
    },
  });
  await assert.rejects(
    gateway.callTool({provider: 'self-hosted-mcp', tool: 'whoami'}),
    {name: 'TimeoutError'},
  );
});
