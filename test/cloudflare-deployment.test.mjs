import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const observerKey = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const signature = receipt => sign(null, Buffer.from(receipt), privateKey).toString('base64');
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { MAX_VERIFICATION_REQUESTS, resolveRollbackVersion, verifyGatewayDeployment } from '../tools/cloudflare-deployment.mjs';

const origin = 'https://agentic-gateway.example.workers.dev';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const revision = 'e'.repeat(40);
const served = { returnedCount: 1, records: [{ value: 1 }], provenance: { publisher: 'Fixture' }, provider: 'data_gov_sg_realtime' };
const toolError = (code, message = code) => json({ jsonrpc: '2.0', id: 1, result: { isError: true, structuredContent: { ok: false, code, message } } });

/** A remote Gateway on a simulated clock. `override` may answer first. */
function remote({ override = () => null, bearer = '' } = {}) {
  let time = 0;
  const calls = [];
  const run = options => verifyGatewayDeployment({
    origin, revision, now: () => time, sleep: async ms => { time += ms; }, ...options,
    fetchImpl: async (url, init) => {
      const { pathname } = new URL(url);
      calls.push(pathname);
      const early = override({ pathname, time, init, count: calls.length });
      if (early instanceof Error) throw early;
      if (early) return early;
      if (pathname === '/healthz' || pathname === '/readyz') return json({ status: 'ok', revision });
      if (pathname === '/mcp') {
        if (bearer && init.headers.Authorization !== `Bearer ${bearer}`) return json({ error: 'unauthorized' }, 401);
        return json({ jsonrpc: '2.0', id: 1, result: { structuredContent: init.headers['Mcp-Name']?.endsWith('singstat_query') ? { ...served, provider: 'singstat_tabledata' } : served } });
      }
      return json({}, 404);
    },
  });
  return { run, calls, elapsed: () => time };
}

test('a new address that answers 404 for two minutes still passes', async () => {
  const site = remote({ override: ({ time }) => time < 120_000 ? json({}, 404) : null });
  assert.deepEqual(await site.run(), { requests: 16, identity: 'verified', data: 'verified' });
  assert.equal(site.elapsed(), 120_000);
});

test('network errors, 5xx answers and a late 404 on another route are retried', async () => {
  const failures = { 1: new TypeError('fetch failed'), 2: json({}, 503), 4: json({}, 404), 6: json({}, 522), 7: json({}, 429) };
  const site = remote({ override: ({ count }) => failures[count] });
  assert.deepEqual(await site.run(), { requests: 9, identity: 'verified', data: 'verified' });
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

test('an earlier revision is retried and a lasting mismatch fails', async () => {
  const site = remote({ override: ({ pathname, count }) => pathname === '/healthz' && count < 3 ? json({ revision: 'f'.repeat(40) }) : null });
  assert.deepEqual(await site.run(), { requests: 6, identity: 'verified', data: 'verified' });
  const stuck = remote({ override: ({ pathname }) => pathname === '/healthz' ? json({ revision: null }) : null });
  await assert.rejects(stuck.run(), /Remote \/healthz failed \(another revision\)/);
  assert.ok(stuck.calls.every(path => path === '/healthz'));
});

test('a data tool must work after deployment unless both publishers are down', async () => {
  const weather = 'gateway.open_data.realtime_environment', stats = 'gateway.open_data.singstat_query';
  const answering = answers => remote({ override: ({ init }) => answers[init.headers?.['Mcp-Name']]?.() });
  const down = () => toolError('OPEN_DATA_HTTP_STATUS', 'Upstream returned HTTP 503');
  const busy = () => toolError('OPEN_DATA_HTTP_STATUS', 'Upstream returned HTTP 429');
  const broken = () => toolError('OPEN_DATA_NETWORK_ERROR', 'Invalid redirect value');

  assert.deepEqual(await answering({ [weather]: down }).run(), { requests: 5, identity: 'verified', data: 'verified' });
  const messages = [];
  assert.deepEqual(await answering({ [weather]: down, [stats]: busy }).run({ log: line => messages.push(line) }), { requests: 5, identity: 'verified', data: 'pending' });
  assert.match(messages.at(-1), /^upstream_unavailable/);
  for (const answers of [
    { [weather]: broken },
    { [weather]: () => json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { provider: served.provider } } }) },
    { [weather]: () => json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { ...served, records: [] } } }) },
    { [weather]: () => json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { ...served, provider: 'unrecognized' } } }) },
    { [weather]: broken, [stats]: broken },
    { [weather]: down, [stats]: broken },
    { [weather]: down, [stats]: () => toolError('OPEN_DATA_HTTP_STATUS', 'Upstream returned HTTP 403') },
    { [weather]: () => json({ jsonrpc: '2.0', id: 1, result: {} }), [stats]: down },
    { [weather]: () => json({ jsonrpc: '2.0', id: 1, error: {} }), [stats]: busy },
  ]) await assert.rejects(answering(answers).run(), /Remote data check failed/);
});

test('the data checks are accepted by the real MCP handler', async () => {
  const { createGatewayMcpHttpServer } = await import('../mcp/http.mjs');
  const env = { AGENTIC_GATEWAY_PROFILE: 'open-data', AGENTIC_GATEWAY_ENABLE_OPEN_DATA: '1' };
  const fixtures = {
    'https://api-open.data.gov.sg': { code: 0, data: { items: [{ timestamp: '2026-05-01T08:00:00+08:00', forecasts: [{ area: 'Bedok', forecast: 'Cloudy' }] }] } },
    'https://tablebuilder.singstat.gov.sg': { Data: { id: 'M085851', row: [{ rowNo: '1', rowText: 'Total', columns: [{ key: '2026-01', value: '1' }] }] } },
  };
  for (const [offline, expected] of [[null, 4], ['https://api-open.data.gov.sg', 5], ['all', 5]]) {
    const fetchImpl = async url => {
      const { origin: source } = new URL(url);
      return offline === 'all' || offline === source ? new Response('', { status: 503 }) : Response.json(fixtures[source]);
    };
    const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env, fetchImpl });
    try {
      const messages = [];
      const result = await verifyGatewayDeployment({ origin, revision, log: line => messages.push(line),
        fetchImpl: (url, init) => new URL(url).pathname === '/mcp' ? fetch(handle.endpoint, init) : json({ status: 'ok', revision }) });
      assert.deepEqual(result, { requests: expected, identity: 'verified', data: offline === 'all' ? 'pending' : 'verified' });
      assert.equal(messages.some(line => line.startsWith('upstream_unavailable')), offline === 'all');
    } finally {
      await handle.close();
    }
  }
});

test('the workflows tag each release and run the runtime test', async () => {
  const read = name => readFile(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
  assert.match(await read('deploy-cloudflare-worker.yml'), /cf deploy .* --tag "\$GITHUB_SHA" --message "agentic-gateway \$GITHUB_SHA"/);
  const gate = await read('integration.yml');
  assert.ok(gate.indexOf('node --test test/cloudflare-runtime.mjs') > gate.indexOf('npm test'));
});

test('the Worker deployment binds no WhatsApp secret and serves no WhatsApp tool', async () => {
  const workflow = await readFile(new URL('../.github/workflows/deploy-cloudflare-worker.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(workflow, /whatsapp|secrets-file|ENABLE_TIER2/i);
  const site = remote({ bearer: 'b' });
  assert.deepEqual(await site.run({ bearer: 'b' }), { requests: 4, identity: 'verified', data: 'verified' });
  assert.deepEqual(site.calls, ['/healthz', '/readyz', '/mcp', '/mcp']);
  const config = await readFile(new URL('../cloudflare.config.ts', import.meta.url), 'utf8');
  const profile = /AGENTIC_GATEWAY_PROFILE: bindings\.text\('([^']+)'\)/.exec(config)[1];
  const tools = createGatewayMcpServer({ env: { AGENTIC_GATEWAY_PROFILE: profile, AGENTIC_GATEWAY_ENABLE_TIER2: '1' } }).listTools();
  assert.ok(tools.length > 0 && !tools.some(tool => tool.name.includes('whatsapp')));
});

test('rollback versions are read from the shape Cloudflare returns', () => {
  const id = 'd92ac28c-812a-4c48-a8f0-1507efe821ee';
  const versions = { items: [{ id, number: 22 }] };
  const live = (...list) => ({ deployments: [{ versions: list.map(([version_id, percentage]) => ({ version_id, percentage })) }] });
  const deployments = live([id, 100]);
  const other = id.replace('d', 'e');
  assert.equal(resolveRollbackVersion({ existing: true, requested: id, versions, deployments }), id);
  assert.equal(resolveRollbackVersion({ existing: false, requested: 'NO_PREVIOUS_WORKER' }), 'NO_PREVIOUS_WORKER');
  for (const input of [
    { existing: false, requested: id },
    { existing: true, requested: 'NO_PREVIOUS_WORKER', versions },
    { existing: true, requested: id.replace('d', 'e'), versions },
    { existing: true, requested: 'latest', versions: { items: [{ id: 'latest' }] } },
    { existing: true, requested: id, versions: [{ id }] },
    { existing: true, requested: id, versions: null },
  ]) assert.throws(() => resolveRollbackVersion({ deployments, ...input }));
  for (const stale of [live([other, 100]), live([id, 50], [other, 50]), live([id, 90]), { deployments: [] }, [], null]) {
    assert.throws(() => resolveRollbackVersion({ existing: true, requested: id, versions, deployments: stale }), /deployment list|serving all traffic/);
  }
});

test('bad settings fail at once without showing their value', async () => {
  for (const options of [{ origin: '' }, { origin: 'https://user:hunter2@example.dev' }, { bearer: 'hunter2\nx' }, { revision: 'hunter2' }, { revision: undefined }]) {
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
    if (request.url !== '/mcp') return response.end(JSON.stringify({ revision }));
    calls += 1;
    if (calls >= 3) return response.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: served } }));
    response.writeHead(200, { 'Content-Length': '100' });
    response.write('{"jsonrpc"');
    if (calls === 2) setTimeout(() => response.destroy(), 20);
  });
  const messages = [];
  await verifyGatewayDeployment({ origin: address, revision, attemptMs: 200, sleep: async () => {}, log: line => messages.push(line) });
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

test('the workflow check step passes a good Gateway and refuses a failing one', { timeout: 20_000 }, async t => {
  let failing = false;
  const origin = await listen(t, (request, response) => {
    if (request.url === '/mcp' && (failing || request.headers.authorization !== 'Bearer b')) response.statusCode = 401;
    response.end(JSON.stringify({ jsonrpc: '2.0', id: 1, revision, result: { structuredContent: served } }));
  });
  const env = { UNTIL: String(Date.now() + 900000), ORIGIN: origin, MCP_BEARER_TOKEN: 'b', GITHUB_SHA: revision };
  const step = 'Verify remote health';
  assert.equal((await runStep(step, env)).code, 0);
  failing = true;
  const refused = await runStep(step, env);
  assert.equal(refused.code, 1);
  assert.match(refused.output, /MCP discovery failed \(401\)/);
});

const r2Usage = (accountId, used) => ({ infrequentAccessPeakBytes: 0, infrequentAccessOperations: 0, freeAllowances: [
  ['r2-standard-peak-bytes/31-days', 10_000_000_000, used], ['r2-class-a-operations/31-days', 1_000_000, 35],
  ['r2-class-b-operations/31-days', 10_000_000, 23],
].map(([unit, limit, amount]) => ({ scope: 'account', accountId, cap: 'owner-margin', unit, limit, used: amount, reserved: 0, requested: 0 })) });

test('the workflow preflight step finds the rollback version of an existing Worker', { timeout: 20_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'preflight-'));
  t.after(() => rm(directory, { recursive: true }));
  const id = 'd92ac28c-812a-4c48-a8f0-1507efe821ee', account = 'a'.repeat(32), revision = 'b'.repeat(40);
  const run = async (existing, requested, r2Used = null, now = Date.UTC(2026, 11, 31, 12)) => {
    const output = join(directory, `${existing}-${requested}-${r2Used}-${now}`), metered = r2Used !== null;
    const receipt = JSON.stringify({ origin, rollbackVersion: requested,
      schema: `agentic-gateway/cloudflare-account/v${metered ? 2 : 1}`, revision, workersPlan: 'Free', accountHardCapUsd: metered ? null : 0,
      paidPlanActive: false, overagesEnabled: metered, ...(metered ? { r2: r2Usage(account, r2Used) } : {}), addOnsActive: false, autoUpgradeEnabled: false, observedAt: now, expiresAt: now + 900_000,
      evidence: { source: 'cloudflare', accountId: account, worker: 'agentic-gateway', metersComplete: true, quotaDenied: true, billableUsagePossible: false },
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
      '/deployments': { result: { deployments: [{ versions: [{ version_id: id, percentage: 100 }] }] } },
    };
    const prelude = `Date.now = () => ${now};
      const answers = ${JSON.stringify(answers)};
      globalThis.fetch = async url => { const key = Object.keys(answers).find(end => String(url).endsWith(end));
        return new Response(JSON.stringify({ success: true, ...answers[key] }), { headers: { 'content-type': 'application/json' }, status: key ? 200 : 404 }); };\n`;
    const { code, output: log } = await runStep('Verify Cloudflare Free plan', {
      ORIGIN: origin, RECEIPT_SIGNATURE: signature(receipt), OBSERVER_PUBLIC_KEY: observerKey,
      ACCOUNT_ID: account, API_TOKEN: 't', ACCOUNT_RECEIPT: receipt, RECEIPT_DIGEST: createHash('sha256').update(receipt).digest('hex'),
      ROLLBACK_VERSION_ID: requested, GITHUB_SHA: revision, GITHUB_OUTPUT: output,
    }, prelude);
    const result = await readFile(output, 'utf8').catch(() => '');
    if (code === 0) assert.ok(result.endsWith(`until=${now + 900_000}\n`));
    if (now === Date.UTC(2026, 11, 31, 23, 55)) assert.match(log, /Insufficient time for upload and verification/);
    return [code, result.replace(/until=\d+\n$/, '')];
  };
  assert.deepEqual(await run(true, id), [0, `existing_worker=true\nrollback_version_id=${id}\n`]);
  assert.deepEqual(await run(true, id, null, Date.UTC(2026, 11, 31, 23, 55)), [1, '']);
  assert.deepEqual(await run(false, 'NO_PREVIOUS_WORKER'), [0, 'existing_worker=false\nrollback_version_id=NO_PREVIOUS_WORKER\n']);
  assert.deepEqual(await run(true, 'NO_PREVIOUS_WORKER'), [1, '']);
  assert.deepEqual(await run(false, 'NO_PREVIOUS_WORKER', 108_796_587), [1, '']);
  assert.deepEqual(await run(false, 'NO_PREVIOUS_WORKER', 5_000_000_001), [1, '']);
});
