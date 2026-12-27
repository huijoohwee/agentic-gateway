import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_VERIFICATION_REQUESTS, resolveRollbackVersion, verifyGatewayDeployment } from '../tools/cloudflare-deployment.mjs';

const origin = 'https://agentic-gateway.example.workers.dev';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** A remote Gateway on a simulated clock. `override` may answer first. */
function remote({ override = () => null, secret = 's', bearer = '' } = {}) {
  let time = 0;
  const calls = [];
  const run = options => verifyGatewayDeployment({
    origin, now: () => time, sleep: async ms => { time += ms; }, ...options,
    fetchImpl: async (url, init) => {
      const { pathname } = new URL(url);
      calls.push(pathname);
      const early = override({ pathname, time, init, count: calls.length });
      if (early instanceof Error) throw early;
      if (early) return early;
      if (pathname === '/healthz' || pathname === '/readyz') return json({ status: 'ok' });
      if (pathname === '/mcp') {
        if (bearer && init.headers.Authorization !== `Bearer ${bearer}`) return json({ error: 'unauthorized' }, 401);
        return json({ jsonrpc: '2.0', id: 1, result: {} });
      }
      const expected = `sha256=${createHmac('sha256', secret).update(init.body).digest('hex')}`;
      return json({ verifiedSignature: init.headers['x-hub-signature-256'] === expected });
    },
  });
  return { run, calls, elapsed: () => time };
}

test('a new address that answers 404 for two minutes still passes', async () => {
  const site = remote({ override: ({ time }) => time < 120_000 ? json({}, 404) : null });
  assert.deepEqual(await site.run(), { requests: 15 });
  assert.equal(site.elapsed(), 120_000);
});

test('network errors, 5xx answers and a late 404 on another route are retried', async () => {
  const failures = { 1: new TypeError('fetch failed'), 2: json({}, 503), 4: json({}, 404), 6: json({}, 522), 7: json({}, 429) };
  const site = remote({ override: ({ count }) => failures[count] });
  assert.deepEqual(await site.run(), { requests: 8 });
});

test('an address that never works fails within three minutes and the reserved requests', async () => {
  const site = remote({ override: () => json({}, 404) });
  await assert.rejects(site.run(), /Remote \/healthz failed \(404\)/);
  assert.ok(site.elapsed() <= 180_000 && site.elapsed() >= 150_000);
  assert.ok(site.calls.length <= MAX_VERIFICATION_REQUESTS);
  // Even with time left, the checks never send more than the receipt reserves.
  const frozen = remote({ override: ({ count }) => count < MAX_VERIFICATION_REQUESTS ? json({}, 503) : null });
  await assert.rejects(frozen.run({ sleep: async () => {} }), /reserved requests/);
  assert.equal(frozen.calls.length, MAX_VERIFICATION_REQUESTS);
});

test('wrong answers from the Gateway fail at once', async () => {
  for (const [path, answer, message] of [
    ['/healthz', json({}, 403), /healthz failed \(403\)/],
    ['/readyz', new Response(null, { status: 302, headers: { Location: '/elsewhere' } }), /readyz failed \(302\)/],
    ['/mcp', json({ jsonrpc: '2.0', id: 1, result: {} }, 400), /MCP discovery failed \(400\)/],
    ['/mcp', json({ jsonrpc: '2.0', id: 1, error: {} }), /MCP discovery failed \(200\)/],
    ['/mcp', new Response('<html>'), /MCP discovery failed/],
    ['/mcp', json({}, 401), /MCP discovery failed \(401\)/],
  ]) {
    const site = remote({ override: ({ pathname }) => pathname === path ? answer : null });
    await assert.rejects(site.run(), message);
    assert.equal(site.elapsed(), 0);
  }
});

test('the WhatsApp check needs a refused anonymous caller and a valid signature', async () => {
  const options = { bearer: 'b', whatsappAppSecret: 's' };
  assert.deepEqual(await remote({ bearer: 'b' }).run(options), { requests: 5 });
  await assert.rejects(remote().run(options), /answered an anonymous caller \(200\)/);
  await assert.rejects(remote({ bearer: 'b', secret: 'other' }).run(options), /webhook verification failed/);
  const refused = ({ pathname }) => pathname.startsWith('/webhooks') ? json({ verifiedSignature: true }, 403) : null;
  await assert.rejects(remote({ bearer: 'b', override: refused }).run(options), /webhook verification failed/);
});

test('rollback versions are read from the shape Cloudflare returns', () => {
  const id = 'd92ac28c-812a-4c48-a8f0-1507efe821ee';
  const versions = { items: [{ id, number: 22 }] };
  assert.equal(resolveRollbackVersion({ existing: true, requested: id, versions }), id);
  assert.equal(resolveRollbackVersion({ existing: false, requested: 'NO_PREVIOUS_WORKER' }), 'NO_PREVIOUS_WORKER');
  for (const input of [
    { existing: false, requested: id },
    { existing: true, requested: 'NO_PREVIOUS_WORKER', versions },
    { existing: true, requested: id.replace('d', 'e'), versions },
    { existing: true, requested: 'latest', versions: { items: [{ id: 'latest' }] } },
    { existing: true, requested: id, versions: [{ id }] },
    { existing: true, requested: id, versions: null },
  ]) assert.throws(() => resolveRollbackVersion(input));
});

test('bad settings fail at once without showing their value', async () => {
  for (const options of [{ origin: '' }, { origin: 'https://user:hunter2@example.dev' }, { bearer: 'hunter2\nx' }]) {
    const site = remote();
    await assert.rejects(site.run(options), error => !error.message.includes('hunter2'));
    assert.equal(site.calls.length, 0);
  }
});

const listen = async (t, handler) => {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
};

test('an answer that stalls or breaks off part-way is retried', { timeout: 10_000 }, async t => {
  let calls = 0;
  const address = await listen(t, (request, response) => {
    if (request.url !== '/mcp') return response.end('{}');
    calls += 1;
    if (calls === 3) return response.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }));
    response.writeHead(200, { 'Content-Length': '100' });
    response.write('{"jsonrpc"');
    if (calls === 2) setTimeout(() => response.destroy(), 20);
  });
  const messages = [];
  await verifyGatewayDeployment({ origin: address, attemptMs: 200, sleep: async () => {}, log: line => messages.push(line) });
  assert.deepEqual(messages.map(line => /\((.*)\)/.exec(line)[1]), ['timeout', 'network error']);
});

/** Runs the script that the workflow step really contains. */
async function runStep(name, env, prelude = '') {
  const workflow = await readFile(new URL('../.github/workflows/deploy-cloudflare-worker.yml', import.meta.url), 'utf8');
  const step = workflow.slice(workflow.indexOf(`- name: ${name}`));
  const script = /<<'NODE'\n([\s\S]*?)\n {10}NODE\n/.exec(step)[1].replace(/^ {10}/gm, '');
  const child = spawn(process.execPath, ['--input-type=module', '-e', prelude + script], {
    cwd: new URL('../', import.meta.url), env: { PATH: process.env.PATH, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output += chunk; });
  const [code] = await once(child, 'close');
  return { code, output };
}

test('the workflow check step passes a good Gateway and refuses an open one', { timeout: 20_000 }, async t => {
  let open = false;
  const origin = await listen(t, (request, response) => {
    if (request.url === '/mcp' && !open && request.headers.authorization !== 'Bearer b') response.statusCode = 401;
    response.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {}, verifiedSignature: true }));
  });
  const env = { ORIGIN: origin, VERIFY_WHATSAPP: 'true', WHATSAPP_APP_SECRET: 's', MCP_BEARER_TOKEN: 'b' };
  const step = 'Verify remote health';
  assert.equal((await runStep(step, env)).code, 0);
  assert.equal((await runStep(step, { ...env, WHATSAPP_APP_SECRET: '' })).code, 1);
  open = true;
  assert.equal((await runStep(step, { ...env, VERIFY_WHATSAPP: 'false' })).code, 0);
  const refused = await runStep(step, env);
  assert.equal(refused.code, 1);
  assert.match(refused.output, /anonymous caller/);
});

const r2Usage = (accountId, used) => ({ infrequentAccessPeakBytes: 0, infrequentAccessOperations: 0, freeAllowances: [
  ['r2-standard-peak-bytes/31-days', 10_000_000_000, used], ['r2-class-a-operations/31-days', 1_000_000, 35],
  ['r2-class-b-operations/31-days', 10_000_000, 23],
].map(([unit, limit, amount]) => ({ scope: 'account', accountId, cap: 'owner-margin', unit, limit, used: amount, reserved: 0, requested: 0 })) });

test('the workflow preflight step finds the rollback version of an existing Worker', { timeout: 20_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'preflight-'));
  t.after(() => rm(directory, { recursive: true }));
  const id = 'd92ac28c-812a-4c48-a8f0-1507efe821ee', account = 'a'.repeat(32), revision = 'b'.repeat(40);
  const run = async (existing, requested, r2Used = null) => {
    const now = Date.now(), output = join(directory, `${existing}-${requested}-${r2Used}`), metered = r2Used !== null;
    const receipt = JSON.stringify({
      schema: `agentic-gateway/cloudflare-account/v${metered ? 2 : 1}`, revision, workersPlan: 'Free', accountHardCapUsd: metered ? null : 0,
      paidPlanActive: false, overagesEnabled: metered, ...(metered ? { r2: r2Usage(account, r2Used) } : {}), addOnsActive: false, autoUpgradeEnabled: false, observedAt: now, expiresAt: now + 60_000,
      allowance: { scope: 'account', accountId: account, cap: 'provider-deny', unit: 'requests/day', limit: 100_000, used: 0, reserved: 0, requested: 24 },
    });
    const answers = {
      '/scripts': { result: [{ id: existing ? 'agentic-gateway' : 'other', usage_model: 'standard' }] },
      '/subscriptions': {
        result: ['free', ...(metered ? ['r2_paid'] : [])].map(plan => ({ state: 'Paid', price: 0,
          rate_plan: { id: plan, public_name: plan === 'free' ? 'Cloudflare Free Plan' : 'R2 Paid', is_contract: false, externally_managed: false } })),
        result_info: { page: 1, count: metered ? 2 : 1, total_count: metered ? 2 : 1, per_page: 20 },
      },
      '/versions?deployable=true': { result: { items: [{ id }] } },
    };
    const prelude = `const answers = ${JSON.stringify(answers)};
      globalThis.fetch = async url => { const key = Object.keys(answers).find(end => String(url).endsWith(end));
        return new Response(JSON.stringify({ success: true, ...answers[key] }), { status: key ? 200 : 404 }); };\n`;
    const { code } = await runStep('Verify Cloudflare Free plan', {
      ACCOUNT_ID: account, API_TOKEN: 't', ACCOUNT_RECEIPT: receipt, RECEIPT_DIGEST: createHash('sha256').update(receipt).digest('hex'),
      ROLLBACK_VERSION_ID: requested, GITHUB_SHA: revision, GITHUB_OUTPUT: output,
    }, prelude);
    return [code, await readFile(output, 'utf8').catch(() => '')];
  };
  assert.deepEqual(await run(true, id), [0, `existing_worker=true\nrollback_version_id=${id}\n`]);
  assert.deepEqual(await run(false, 'NO_PREVIOUS_WORKER'), [0, 'existing_worker=false\nrollback_version_id=NO_PREVIOUS_WORKER\n']);
  assert.deepEqual(await run(true, 'NO_PREVIOUS_WORKER'), [1, '']);
  assert.deepEqual(await run(false, 'NO_PREVIOUS_WORKER', 108_796_587), [0, 'existing_worker=false\nrollback_version_id=NO_PREVIOUS_WORKER\n']);
  assert.deepEqual(await run(false, 'NO_PREVIOUS_WORKER', 5_000_000_001), [1, '']);
});
