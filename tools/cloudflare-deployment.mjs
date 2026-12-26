// Checks used by the Cloudflare deployment workflow around the upload.
import { createHmac } from 'node:crypto';

// The billing receipt reserves this many requests for the checks after the upload.
export const MAX_VERIFICATION_REQUESTS = 24;
const RETRY_MS = 10_000;
// Cloudflare can answer 404 for up to two minutes before a new workers.dev address works.
// No new attempt starts after this. Slow answers can add about a minute; the workflow step stops at six.
const DEADLINE_MS = 180_000;
const ATTEMPT_MS = 15_000;

/** The Cloudflare API nests versions in `result.items`. Returns the version to restore if the checks fail. */
export function resolveRollbackVersion({ existing, requested, versions }) {
  if (!existing) {
    if (requested !== 'NO_PREVIOUS_WORKER') throw new Error('Initial deployment must use the NO_PREVIOUS_WORKER rollback marker');
    return requested;
  }
  if (!/^[0-9a-f-]{36}$/i.test(requested)) throw new Error('An existing Worker requires an exact rollback version UUID');
  if (!Array.isArray(versions?.items)) throw new Error('Cloudflare returned an unreadable version list');
  if (!versions.items.some(version => version?.id === requested)) throw new Error('Rollback version is not present on the Worker');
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

/** Waits for a new address and short outages. A wrong answer from the Gateway itself fails at once. */
export async function verifyGatewayDeployment({
  origin, bearer = '', whatsappAppSecret = '', fetchImpl = fetch, now = Date.now, attemptMs = ATTEMPT_MS,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), log = () => {},
}) {
  // Checked here so that a bad setting is not retried, and so that its value never reaches an error message.
  if (!/^https?:\/\/[A-Za-z0-9.:-]+$/.test(origin ?? '')) throw new Error('The Gateway origin is not a plain web address');
  if (bearer && !/^[A-Za-z0-9._~+/=-]+$/.test(bearer)) throw new Error('The MCP bearer token has characters a header cannot carry');
  const deadline = now() + DEADLINE_MS;
  let requests = 0;

  async function request(label, path, init = {}) {
    for (;;) {
      if (requests >= MAX_VERIFICATION_REQUESTS) throw new Error('Remote checks used all their reserved requests');
      requests += 1;
      let failure;
      try {
        const answer = await readAnswer(fetchImpl, new URL(path, origin), init, attemptMs);
        if (!isTemporary(answer.status)) return answer;
        failure = String(answer.status);
      } catch (error) {
        failure = error?.message === 'timeout' ? 'timeout' : 'network error';
      }
      if (now() + RETRY_MS > deadline) throw new Error(`Remote ${label} failed (${failure})`);
      log(`Remote ${label} is not ready (${failure}); trying again.`);
      await sleep(RETRY_MS);
    }
  }

  for (const route of ['/healthz', '/readyz']) {
    const answer = await request(route, route);
    if (!answer.ok) throw new Error(`Remote ${route} failed (${answer.status})`);
  }
  const discover = authorization => request('MCP discovery', '/mcp', {
    method: 'POST',
    headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', 'MCP-Protocol-Version': '2026-07-28',
      'Mcp-Method': 'server/discover', ...(authorization ? { Authorization: authorization } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    } } }),
  });
  const discovery = await discover(bearer ? `Bearer ${bearer}` : null);
  const mcp = parseJson(discovery.text);
  if (!discovery.ok || mcp?.id !== 1 || !mcp.result) throw new Error(`Remote MCP discovery failed (${discovery.status})`);
  if (whatsappAppSecret) {
    const anonymous = await discover(null);
    if (anonymous.status !== 401) throw new Error(`Remote MCP answered an anonymous caller (${anonymous.status})`);
    const raw = Buffer.from(JSON.stringify({ object: 'whatsapp_business_account', entry: [] }));
    const signature = `sha256=${createHmac('sha256', whatsappAppSecret).update(raw).digest('hex')}`;
    const webhook = await request('WhatsApp webhook', '/webhooks/whatsapp-cloud', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature }, body: raw,
    });
    if (!webhook.ok || parseJson(webhook.text)?.verifiedSignature !== true) throw new Error('Remote signed WhatsApp webhook verification failed');
  }
  return { requests };
}
