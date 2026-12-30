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
  if (!/^[0-9a-f-]{36}$/i.test(requested)) throw new Error('An existing Worker requires an exact rollback version UUID');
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
  ['gateway.open_data.realtime_environment', { feed: 'two-hr-forecast', limit: 1 }],
  ['gateway.open_data.singstat_query', { table: 'business_formations', limit: 1 }],
]);

function isSourceOutage(content) {
  if (content?.code === 'OPEN_DATA_RATE_LIMITED') return true;
  const status = content?.code === 'OPEN_DATA_HTTP_STATUS' ? Number(/^Upstream (?:returned )?HTTP (\d{3})$/.exec(content.message ?? '')?.[1]) : NaN;
  return status === 429 || (status >= 500 && status < 600);
}

/** Waits for a new address and short outages. A wrong answer from the Gateway itself fails at once. */
export async function verifyGatewayDeployment({
  origin, revision, bearer = '', fetchImpl = fetch, now = Date.now, attemptMs = ATTEMPT_MS,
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
      if (requests >= MAX_VERIFICATION_REQUESTS) throw new Error('Remote checks used all their reserved requests');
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
  if (!discovery.ok || discovered?.id !== 1 || !discovered.result) throw new Error(`Remote MCP discovery failed (${discovery.status})`);

  const failures = [];
  for (const [name, args] of DATA_CHECKS) {
    const answer = await mcp(name, 'tools/call', { name, arguments: args }, Math.max(attemptMs, DATA_ATTEMPT_MS));
    const reply = parseJson(answer.text);
    const result = answer.ok && reply?.id === 1 ? reply.result : null;
    const content = result?.structuredContent;
    if (result && !result.isError && content?.provider) return { requests };
    const code = typeof content?.code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(content.code) ? content.code : String(answer.status);
    failures.push({ name, code, outage: Boolean(result?.isError) && isSourceOutage(content) });
    log(`Remote ${name} failed (${code}).`);
  }
  if (failures.every(failure => failure.outage)) {
    log('upstream_unavailable: both data publishers are unavailable, so the data check was skipped.');
    return { requests };
  }
  throw new Error(`Remote data check failed (${failures.map(failure => `${failure.name}: ${failure.code}`).join(', ')})`);
}
