import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkCandidate, observeGateway, restoreGateway } from '../tools/cloudflare-deployment.mjs';
import { createGatewaySkillStore, publicSkillManifest } from '../mcp/skills.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { createX402VerifierGateway } from '../connectors/x402-facilitator.mjs';
import { buildOpenDataRequest, listOpenDataSources } from '../connectors/open-data-catalog.mjs';
import { cloudflareReadTools, discoverProviderProfiles, createHostedMcpGateway } from '../provider-profiles.mjs';

const candidate = '10000000-0000-4000-8000-000000000001';
const previous = '20000000-0000-4000-8000-000000000002';
const deployment = '30000000-0000-4000-8000-000000000003';
const revision = 'd'.repeat(40), accountId = 'a'.repeat(32);
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const origin = 'https://gateway.example';

function release(options = {}) {
  const now = Date.now(), writes = [];
  const receipt = JSON.stringify({
    schema: 'agentic-gateway/cloudflare-account/v1', origin, rollbackVersion: previous, revision,
    workersPlan: 'Free', paidPlanActive: false, addOnsActive: false, overagesEnabled: false,
    autoUpgradeEnabled: false, accountHardCapUsd: 0, observedAt: now, expiresAt: now + 1800000,
    evidence: { source: 'cloudflare', accountId, worker: 'agentic-gateway', metersComplete: true,
      quotaDenied: true, billableUsagePossible: false },
    allowance: { scope: 'account', accountId, cap: 'provider-deny', unit: 'requests/day', limit: 100000,
      used: 1, reserved: 2, requested: 24 }, ...options.proof,
  });
  const env = { ACCOUNT_ID: accountId, ORIGIN: origin, API_TOKEN: 'private', GITHUB_SHA: revision,
    ROLLBACK_VERSION_ID: previous, CANDIDATE: candidate, DEPLOYMENT: deployment, ACCOUNT_RECEIPT: receipt,
    RECEIPT_DIGEST: createHash('sha256').update(receipt).digest('hex'),
    RECEIPT_SIGNATURE: sign(null, Buffer.from(receipt), privateKey).toString('base64'),
    OBSERVER_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
  let reads = 0;
  const fetchImpl = async (url, init) => {
    assert.equal(init.redirect, 'manual');
    const path = new URL(url).pathname;
    if (path === '/healthz') {
      assert.equal(init.headers, undefined);
      return Response.json({ status: options.health ?? 'ok', revision: null });
    }
    assert.ok(path.startsWith('/client/v4/accounts/' + accountId + '/'));
    const ok = result => Response.json({ success: true, result });
    if (init.method === 'POST') {
      assert.equal(JSON.parse(init.body).versions[0].version_id, previous);
      writes.push(path);
      return ok({ id: previous });
    }
    assert.equal(init.method, 'GET');
    if (path.endsWith('/subscriptions')) return Response.json({ success: true,
      result: [{ state: 'Provisioned', price: 0, rate_plan: { id: 'free', public_name: 'Workers Free',
        is_contract: false, externally_managed: false } }], result_info: { page: 1, per_page: 10, count: 1, total_count: 1 } });
    if (path.endsWith('/scripts')) return ok([{ id: 'agentic-gateway', usage_model: 'standard' }]);
    if (path.endsWith('/versions')) return ok({ items: [{ id: candidate }, { id: previous }] });
    const active = writes.length && !options.stale ? previous : candidate;
    if (path.endsWith('/deployments')) {
      reads++;
      return ok({ deployments: [{ id: reads === options.race ? previous : deployment,
        versions: options.split ? [candidate, previous].map(version_id => ({ version_id, percentage: 50 }))
          : [{ version_id: active, percentage: 100 }] }] });
    }
    if (path.endsWith('/settings')) return ok({ annotations: active === candidate ? { 'workers/tag': revision } : {},
      observability: { redact_query_string: true, traces: { enabled: true, head_sampling_rate: 0.1 } },
      bindings: ['assets', 'plain_text', 'plain_text', 'version_metadata', 'ratelimit']
        .map(type => ({ type, text: 'private', email: 'ignored@example.test' })) });
    if (path.endsWith('/subdomain')) return ok({ enabled: true, previews_enabled: !!options.previews });
    if (path.endsWith('/' + active)) return ok({ id: active, metadata: { author_email: 'private' } });
    throw Error('Unexpected path');
  };
  return { env, fetchImpl, writes };
}

test('private metadata excludes identity and binding values and never attributes split traffic', async () => {
  for (const split of [false, true]) {
    const f = release({ split });
    const view = await observeGateway(f.env, f.fetchImpl);
    assert.equal(view.revision, split ? null : revision);
    assert.equal(view.version, split ? null : candidate);
    assert.equal(view.cost, 'unverified');
    assert.doesNotMatch(JSON.stringify(view), /private|@example|aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/);
    if (split) await assert.rejects(checkCandidate(f.env, f.fetchImpl));
    assert.deepEqual(f.writes, []);
  }
  for (const [status, message] of [[401, /unavailable/], [403, /unavailable/], [404, /missing/], [429, /rate-limited/]]) {
    await assert.rejects(observeGateway(release().env, async () => new Response('private', { status })), message);
  }
  for (const body of ['{', 'x'.repeat(32769), '{"success":false}']) {
    await assert.rejects(observeGateway(release().env, async () => new Response(body,
      { headers: { 'Content-Type': 'application/json' } })), /metadata/);
  }
});

test('rollback checks exact deployment immediately before one effect and verifies restoration', async () => {
  for (const options of [{ race: 2 }, { race: 4 }, { split: true }, { previews: true },
    { proof: { overagesEnabled: true } }, { proof: { expiresAt: 1 } }, { proof: { revision: 'f'.repeat(40) } }]) {
    const f = release(options);
    await assert.rejects(restoreGateway(f.env, f.fetchImpl));
    assert.equal(f.writes.length, 0);
  }
  for (const options of [{ stale: true }, { health: 'bad' }]) {
    const f = release(options);
    await assert.rejects(restoreGateway(f.env, f.fetchImpl), /Recovery/);
    assert.equal(f.writes.length, 1);
  }
  const f = release();
  assert.equal((await restoreGateway(f.env, f.fetchImpl)).version, previous);
  assert.equal(f.writes.length, 1);
});

test('a packaged guide is lazy, pinned and path-exact even with a generic reader', async () => {
  const tools = ['gateway.open_data.catalog'];
  const [entry] = await createGatewaySkillStore(tools).list();
  const manifest = publicSkillManifest(entry);
  const reads = [];
  const read = async path => { reads.push(path); return readFile(new URL('../' + path, import.meta.url)); };
  const store = createGatewaySkillStore(tools, { manifest, read });
  assert.deepEqual(await store.get(entry.uri), entry);
  assert.equal(createGatewaySkillStore(tools, { read, manifest: { ...manifest, digest: 'wrong' } }), null);
  assert.equal(createGatewaySkillStore(['gateway.tables.query'], { read, manifest }), null);
  for (const uri of ['../', '%2e%2e/SKILL.md', 'SKILL.md?x', 'references%2fsg-public-catalog.md']) {
    await assert.rejects(store.read('skill://open-data-research/' + uri));
  }
  assert.equal(reads.length, 0);
  await store.read(entry.resources[1].uri);
  assert.deepEqual(reads, ['skills/open-data-research/references/sg-public-catalog.md']);
  const bad = createGatewaySkillStore(tools, { manifest, read: async (_, size) => new Uint8Array(size) });
  await assert.rejects(bad.read(entry.uri));
});

test('hosted discovery, unbound offers and public tools never grant dispatch', async () => {
  const profile = discoverProviderProfiles().find(p => p.manifest.id === 'cloud/cloudflare-mcp');
  assert.deepEqual(profile.manifest.features, ['whoami', 'docs', 'search']);
  assert.deepEqual(profile.manifest.features, cloudflareReadTools);
  assert.equal(profile.routes[0].available, false);
  let calls = 0;
  const fetchImpl = () => { calls++; throw Error(); };
  const host = createGatewayMcpServer({ env: {}, enableTier2: true, fetchImpl });
  await assert.rejects(host.callTool('gateway.hosted_mcp.call_readonly', { provider: 'cloudflare', tool: 'docs' }));
  await assert.rejects(createHostedMcpGateway([{ provider: 'self-hosted-mcp', endpoint: 'https://mcp.cloudflare.com/mcp',
    readOnly: true, tools: ['whoami'], reserve() { calls++; } }], { fetchImpl }), /DEDICATED/);
  assert.equal(calls, 0);
  const portable = createGatewayMcpServer({ env: {} });
  const roles = await portable.callTool('gateway.references.list', { kind: 'agent', owner: 'agentic-skills' });
  assert.ok(roles.entries.some(({id}) => id === 'agent/code-reviewer'));
  const browse = JSON.parse(await readFile(new URL('../references/browse.json', import.meta.url)));
  const link = browse.dependencies.find(item => item.agent === 'agent/code-reviewer');
  const skill = await portable.callTool('gateway.references.get', { id: link.skill });
  assert.equal(skill.bodyIncluded, false);
  assert.equal(skill.metadata.revision, roles.entries.find(item => item.id === link.agent).revision);
  assert.equal(skill.authority, false);
});

test('OneMap catalog and every live request use the same raw token policy', () => {
  assert.equal(listOpenDataSources().sources.find(row => row.id === 'onemap').authTier, 'free-api-key');
  for (const [operation, params] of [['search', {query: 'Bedok'}], ['themes', {}]]) {
    const request = buildOpenDataRequest({ provider: 'onemap', operation, params });
    assert.deepEqual(request.symbolicHeaders.Authorization, { env: 'ONEMAP_API_TOKEN', required: true });
    assert.equal(request.credentialRequired, true);
  }
});

test('the x402 transport cancels redirects without a second fetch or settlement', async () => {
  for (const type of ['default', 'opaqueredirect']) {
    let calls = 0, cancelled = false;
    const gateway = createX402VerifierGateway({ mode: 'facilitator', endpoint: 'https://merchant.example',
      reserve: () => ({ providerHardCapUsd: 0, reservedCalls: 1, freeTier: true, expiresAt: Date.now() + 10000 }) },
    { fetchImpl: async (url, init) => {
      calls++;
      assert.equal(init.redirect, 'manual');
      return { type, status: type === 'default' ? 307 : 0, body: { cancel: async () => { cancelled = true; } } };
    } });
    await assert.rejects(gateway.supported(), { code: 'X402_REDIRECT_REFUSED' });
    assert.deepEqual([calls, cancelled], [1, true]);
  }
});
