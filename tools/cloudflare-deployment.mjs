import { readBoundedJsonResponse } from 'agentic-os/context/json';

// Checks used by the Cloudflare deployment workflow around the upload.

// The billing receipt reserves this many requests for the checks after the upload.
export const MAX_VERIFICATION_REQUESTS = 24;
const RETRY_MS = 10_000;
// Cloudflare can answer 404 for up to two minutes before a new workers.dev address works.
// No new attempt starts after this. Slow answers can add about a minute; the workflow step stops at six.
const DEADLINE_MS = 180_000;
const ATTEMPT_MS = 15_000;
// Longer than the Gateway's own 30-second MCP limit, so that a slow publisher is reported by the Gateway.
const DATA_ATTEMPT_MS = 35_000;

/** The Cloudflare API nests versions in `result.items`. Returns the version to restore if the checks fail. */
export function resolveRollbackVersion({ existing, requested, versions, deployments }) {
  if (!existing) {
    if (requested !== 'NO_PREVIOUS_WORKER') throw new Error('Initial deployment must use the NO_PREVIOUS_WORKER rollback marker');
    return requested;
  }
  if (!UUID.test(requested)) throw new Error('An existing Worker requires an exact rollback version UUID');
  if (!Array.isArray(versions?.items)) throw new Error('Cloudflare returned an unreadable version list');
  if (!versions.items.some(version => version?.id === requested)) throw new Error('Rollback version is not present on the Worker');
  // Cloudflare lists deployments newest first. Only the version serving all traffic now may be restored.
  const live = Array.isArray(deployments?.deployments) ? deployments.deployments[0]?.versions : undefined;
  if (!Array.isArray(live)) throw new Error('Cloudflare returned an unreadable deployment list');
  if (live.length !== 1 || live[0]?.version_id !== requested || live[0]?.percentage !== 100) {
    throw new Error('Rollback version is not the version now serving all traffic');
  }
  return requested;
}

// Reads the whole answer within the limit. A plain timer is used because an abort signal can miss a stalled body.
async function readAnswer(fetchImpl, url, init, limitMs) {
  const controller = new AbortController();
  let timer;
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => { reject(new Error('timeout')); controller.abort(); }, limitMs);
  });
  const attempt = (async () => {
    const response = await fetchImpl(url, { ...init, redirect: 'manual', signal: controller.signal });
    return { status: response.status, ok: response.ok, text: await response.text() };
  })();
  attempt.catch(() => {});
  try {
    return await Promise.race([attempt, limit]);
  } finally {
    clearTimeout(timer);
  }
}

const isTemporary = status => status === 404 || status === 429 || status >= 500;

function parseJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

const PROTOCOL = '2026-07-28';
const META = Object.freeze({ 'io.modelcontextprotocol/protocolVersion': PROTOCOL, 'io.modelcontextprotocol/clientCapabilities': {} });
// Two publishers, so that one outage does not block a release.
const DATA_CHECKS = Object.freeze([
  ['gateway.open_data.realtime_environment', 'data_gov_sg_realtime', { feed: 'two-hr-forecast', limit: 1 }],
  ['gateway.open_data.singstat_query', 'singstat_tabledata', { table: 'business_formations', limit: 1 }],
]);

function isSourceOutage(content) {
  if (content?.code === 'OPEN_DATA_RATE_LIMITED') return true;
  const status = content?.code === 'OPEN_DATA_HTTP_STATUS' ? Number(/^Upstream (?:returned )?HTTP (\d{3})$/.exec(content.message ?? '')?.[1]) : NaN;
  return status === 429 || (status >= 500 && status < 600);
}

/** Waits for a new address and short outages. A wrong answer from the Gateway itself fails at once. */
export async function verifyGatewayDeployment({
  origin, revision, reserveRollback = false, until = Infinity, bearer = '', fetchImpl = fetch, now = Date.now, attemptMs = ATTEMPT_MS,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), log = () => {},
}) {
  // Checked here so that a bad setting is not retried, and so that its value never reaches an error message.
  if (!/^https?:\/\/[A-Za-z0-9.:-]+$/.test(origin ?? '')) throw new Error('The Gateway origin is not a plain web address');
  if (!/^[a-f0-9]{40}$/.test(revision ?? '')) throw new Error('The Gateway revision is not a commit SHA');
  if (bearer && !/^[A-Za-z0-9._~+/=-]+$/.test(bearer)) throw new Error('The MCP bearer token has characters a header cannot carry');
  const deadline = now() + DEADLINE_MS;
  let requests = 0;

  async function request(label, path, init = {}, { pending = () => null, limitMs = attemptMs } = {}) {
    for (;;) {
      if (!(now() + limitMs < until)) throw Error('Verification authority expired');
      if (requests >= MAX_VERIFICATION_REQUESTS - (reserveRollback ? 1 : 0)) throw new Error('Remote checks used all their reserved requests');
      requests += 1;
      let failure;
      try {
        const answer = await readAnswer(fetchImpl, new URL(path, origin), init, limitMs);
        failure = isTemporary(answer.status) ? String(answer.status) : pending(answer);
        if (!failure) return answer;
      } catch (error) {
        failure = error?.message === 'timeout' ? 'timeout' : 'network error';
      }
      if (now() + RETRY_MS > deadline) throw new Error(`Remote ${label} failed (${failure})`);
      log(`Remote ${label} is not ready (${failure}); trying again.`);
      await sleep(RETRY_MS);
    }
  }

  // An earlier version can answer for a short time after the upload.
  const stale = answer => answer.ok && parseJson(answer.text)?.revision !== revision ? 'another revision' : null;
  for (const [route, pending] of [['/healthz', stale], ['/readyz', () => null]]) {
    const answer = await request(route, route, {}, { pending });
    if (!answer.ok) throw new Error(`Remote ${route} failed (${answer.status})`);
  }
  const mcp = (label, method, params = {}, limitMs = attemptMs) => request(label, '/mcp', {
    method: 'POST',
    headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'MCP-Protocol-Version': PROTOCOL,
      'Mcp-Method': method, ...(params.name ? { 'Mcp-Name': params.name } : {}), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: META } }),
  }, { limitMs });
  const discovery = await mcp('MCP discovery', 'server/discover');
  const discovered = parseJson(discovery.text);
  if (!discovery.ok || discovered?.jsonrpc !== '2.0' || discovered.id !== 1 || discovered.error || !discovered.result) throw new Error(`Remote MCP discovery failed (${discovery.status})`);

  for (const [name, provider, args] of DATA_CHECKS) {
    const answer = await mcp(name, 'tools/call', { name, arguments: args }, Math.max(attemptMs, DATA_ATTEMPT_MS));
    const reply = parseJson(answer.text);
    const result = answer.ok && reply?.jsonrpc === '2.0' && reply.id === 1 && !reply.error ? reply.result : null;
    const content = result?.structuredContent;
    if (result && !result.isError && content?.ok !== false && content?.provider === provider &&
        content.returnedCount === 1 && Array.isArray(content.records) && content.records.length === 1 &&
        content.records[0] && typeof content.records[0] === 'object' && Object.keys(content.records[0]).length &&
        typeof content.provenance?.publisher === 'string' && content.provenance.publisher.trim()) {
      return { requests, identity: 'verified', data: 'verified' };
    }
    const code = typeof content?.code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(content.code) ? content.code : String(answer.status);
    if (result?.isError !== true || !isSourceOutage(content)) throw new Error(`Remote data check failed (${name}: ${code})`);
    log(`Remote ${name} failed (${code}).`);
  }
  log('upstream_unavailable: both publishers unavailable. Data verification pending.');
  return { requests, identity: 'verified', data: 'pending' };
}

// Private release owner. Never expose arbitrary Cloudflare paths or raw API results as tools.
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const WORKER = '/workers/scripts/agentic-gateway';
const sha = value => /^[a-f0-9]{40}$/.test(value) ? value : null;
async function api(env, path, fetchImpl, body) {
  const { ACCOUNT_ID: account, API_TOKEN: token } = env;
  if (!/^[a-f0-9]{32}$/.test(account) || !token) throw Error('Missing release credentials');
  const response = await fetchImpl('https://api.cloudflare.com/client/v4/accounts/' + account + path, {
    method: body ? 'POST' : 'GET', redirect: 'manual', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error(({401: 'unavailable', 403: 'unavailable', 404: 'missing', 429: 'rate-limited'})[response.status] ?? 'provider failure');
  }
  let data;
  try { data = await readBoundedJsonResponse(response, 32768); }
  catch { throw Error('Invalid or oversized metadata'); }
  if (data?.success !== true || !data.result) throw Error('Invalid metadata');
  return data;
}

export async function releasePreflight(env, fetchImpl = fetch, candidate) {
  const { verifyGatewayFreePlan } = await import('./cloudflare-free-plan.mjs');
  const read = path => api(env, path, fetchImpl);
  const inventory = await read('/subscriptions');
  const { result: scripts, result_info: info } = await read('/workers/scripts');
  if (info && (info.page !== 1 || info.total_count !== scripts.length || info.count !== scripts.length ||
      info.total_pages > 1 || info.cursors?.after)) throw Error('Partial Worker inventory');
  const existing = scripts.some(item => item.id === 'agentic-gateway');
  const requested = candidate ?? env.ROLLBACK_VERSION_ID;
  const versions = existing ? (await read(WORKER + '/versions?deployable=true')).result : null;
  const deployments = existing ? (await read(WORKER + '/deployments')).result : null;
  if (candidate && !versions?.items?.some(v => v.id === env.ROLLBACK_VERSION_ID)) throw Error('Predecessor no longer deployable');
  if (env.VERIFY_ONLY === 'true' && !existing) throw Error('No serving Worker to recheck');
  const rollbackVersion = resolveRollbackVersion({ existing, requested, versions, deployments });
  const authorize = () => verifyGatewayFreePlan({ accountId: env.ACCOUNT_ID, revision: env.GITHUB_SHA,
    signature: env.RECEIPT_SIGNATURE, observerKey: env.OBSERVER_PUBLIC_KEY, origin: env.ORIGIN,
    rollbackVersion: env.ROLLBACK_VERSION_ID, receipt: env.ACCOUNT_RECEIPT, digest: env.RECEIPT_DIGEST, inventory, scripts });
  authorize();
  const { expiresAt } = JSON.parse(env.ACCOUNT_RECEIPT);
  const until = Math.min(expiresAt, (Math.floor(Date.now() / 86400000) + 1) * 86400000);
  if (!candidate && until - Date.now() < 600000) throw Error('Insufficient time for upload and verification');
  return { existing, rollbackVersion, authorize, until };
}

export async function observeGateway(env, fetchImpl = fetch) {
  const read = async path => (await api(env, WORKER + path, fetchImpl)).result;
  const active = (await read('/deployments')).deployments?.[0];
  const live = active?.versions;
  if (!UUID.test(active?.id) || !Array.isArray(live) || !live.length ||
      live.some(v => !UUID.test(v.version_id) || !Number.isFinite(v.percentage) || v.percentage <= 0) ||
      live.reduce((sum, v) => sum + v.percentage, 0) !== 100) throw Error('Unknown traffic');
  const version = live.length === 1 ? live[0].version_id : null;
  const details = version && await read('/versions/' + version);
  if (version && details.id !== version) throw Error('Version mismatch');
  const settings = await read('/settings');
  const exposure = await read('/subdomain');
  const types = new Set(['assets', 'plain_text', 'version_metadata', 'ratelimit', 'secret_text', 'service']);
  if (!Array.isArray(settings.bindings) || typeof exposure.previews_enabled !== 'boolean' ||
      typeof exposure.enabled !== 'boolean') throw Error('Invalid exposure');
  const confirmed = (await read('/deployments')).deployments?.[0];
  if (confirmed?.id !== active.id || JSON.stringify(confirmed.versions) !== JSON.stringify(live)) throw Error('Traffic changed');
  const traces = settings.observability?.traces;
  const tag = version && settings.annotations?.['workers/tag'];
  const versionTag = details?.annotations?.['workers/tag'];
  if (tag && versionTag && tag !== versionTag) throw Error('Conflicting Worker tags');
  return Object.freeze({
    observedAt: Date.now(), worker: 'agentic-gateway', deployment: active.id, version,
    traffic: live.map(v => v.percentage), revision: sha(tag || versionTag),
    redacted: settings.observability?.redact_query_string === true,
    bindingTypes: settings.bindings.map(b => types.has(b?.type) ? b.type : 'other').sort(),
    workersDev: exposure.enabled, previews: exposure.previews_enabled, traces: traces?.enabled === true,
    sampling: Number.isFinite(traces?.head_sampling_rate) ? traces.head_sampling_rate : null,
    cost: 'unverified', authorization: 'read-only',
  });
}

export async function checkCandidate(env, fetchImpl = fetch) {
  const view = await observeGateway(env, fetchImpl);
  if (!view.version || (env.VERIFY_ONLY === 'true' ? view.version !== env.ROLLBACK_VERSION_ID : view.version === env.ROLLBACK_VERSION_ID) ||
      !view.redacted || !view.revision ||
      view.revision !== env.GITHUB_SHA || view.previews || !view.workersDev ||
      !view.traces || view.sampling !== 0.1 ||
      view.bindingTypes.join() !== 'assets,plain_text,plain_text,ratelimit,version_metadata') throw Error('Unverified Worker candidate');
  return view;
}

export async function restoreGateway(env, fetchImpl = fetch) {
  if (env.VERIFY_ONLY === 'true') throw Error('Verification only');
  const previous = env.ROLLBACK_VERSION_ID;
  if (!UUID.test(previous)) throw Error('No authorized predecessor. Manual recovery required');
  const candidate = await checkCandidate(env, fetchImpl);
  if (candidate.version !== env.CANDIDATE || candidate.deployment !== env.DEPLOYMENT) throw Error('Candidate changed');
  const gate = await releasePreflight(env, fetchImpl, candidate.version);
  const latest = (await api(env, WORKER + '/deployments', fetchImpl)).result.deployments?.[0];
  if (latest?.id !== candidate.deployment || latest.versions?.length !== 1 ||
      latest.versions[0].version_id !== candidate.version || latest.versions[0].percentage !== 100) throw Error('Traffic changed');
  gate.authorize();
  await api(env, WORKER + '/deployments', fetchImpl, { strategy: 'percentage',
    versions: [{ version_id: previous, percentage: 100 }], annotations: { 'workers/message': 'Rollback after failed Gateway verification' } });
  const restored = await observeGateway(env, fetchImpl);
  if (restored.version !== previous || restored.previews || !restored.workersDev ||
      restored.bindingTypes.some(type => ['secret_text', 'other', 'service'].includes(type))) throw Error('Recovery unverified');
  gate.authorize();
  const health = await readAnswer(fetchImpl, new URL('/healthz', env.ORIGIN), {}, ATTEMPT_MS);
  const report = parseJson(health.text);
  if (!health.ok || report?.status !== 'ok' || (restored.revision && report.revision !== restored.revision)) throw Error('Recovery unhealthy');
  return restored;
}
