import { atomicAmount, parseCaip2Network } from './x402-qualification.mjs';

export const X402_A2A_EXTENSION_URIS = Object.freeze({
  v0_1: 'https://github.com/google-a2a/a2a-x402/v0.1',
  v0_2: 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2',
  ap2_v0_1: 'https://github.com/google-agentic-commerce/ap2/tree/v0.1',
});
export const AP2_DATA_KEYS = Object.freeze({
  intentMandate: 'ap2.mandates.IntentMandate', cartMandate: 'ap2.mandates.CartMandate',
  paymentMandate: 'ap2.mandates.PaymentMandate', paymentReceipt: 'ap2.PaymentReceipt',
});
export const X402_ERROR_CODES = Object.freeze([
  'INSUFFICIENT_FUNDS', 'INVALID_SIGNATURE', 'EXPIRED_PAYMENT',
  'DUPLICATE_NONCE', 'NETWORK_MISMATCH', 'INVALID_AMOUNT', 'SETTLEMENT_FAILED',
]);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const HEADER_MAX = 65_536, BODY_MAX = 480_000;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
function fail(code, message = code) { throw Object.assign(new Error(message === code ? code : `${code}: ${message}`), { code }); }

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const t = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(t >>> 18) & 63] + B64[(t >>> 12) & 63] + (i + 1 < bytes.length ? B64[(t >>> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[t & 63] : '=');
  }
  return out;
}

function base64ToBytes(b64) {
  if (typeof b64 !== 'string' || !b64.length || b64.length > HEADER_MAX) fail('X402_INVALID_HEADER');
  const clean = b64.trim();
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) fail('X402_INVALID_HEADER');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length * 3) / 4 - pad);
  for (let i = 0, o = 0; i < clean.length; i += 4) {
    const t = (B64.indexOf(clean[i]) << 18) | (B64.indexOf(clean[i + 1]) << 12) |
      ((clean[i + 2] === '=' ? 0 : B64.indexOf(clean[i + 2])) << 6) | (clean[i + 3] === '=' ? 0 : B64.indexOf(clean[i + 3]));
    out[o++] = (t >>> 16) & 255;
    if (o < out.length) out[o++] = (t >>> 8) & 255;
    if (o < out.length) out[o++] = t & 255;
  }
  return out;
}

function encodeBase64Json(value) {
  const bytes = encoder.encode(JSON.stringify(value));
  if (bytes.byteLength > HEADER_MAX) fail('X402_HEADER_TOO_LARGE');
  return bytesToBase64(bytes);
}
function decodeBase64Json(b64) {
  try { return JSON.parse(decoder.decode(base64ToBytes(b64))); }
  catch (err) { if (err?.code) throw err; fail('X402_INVALID_HEADER'); }
}
function parseJsonBounded(text, maxBytes = BODY_MAX) {
  if (typeof text !== 'string' || text.length > maxBytes || encoder.encode(text).byteLength > maxBytes) fail('X402_WIRE_TOO_LARGE');
  try { return JSON.parse(text); } catch { fail('X402_INVALID_WIRE'); }
}
function getHeader(headers, targetLower) {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') { const v = headers.get(targetLower); return v === null ? undefined : v; }
  for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() === targetLower && typeof v === 'string') return v;
  return undefined;
}

function normalizeRequirement(raw, aliases) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('INVALID_PAYMENT_REQUIREMENTS');
  if (typeof raw.scheme !== 'string' || !raw.scheme || typeof raw.asset !== 'string' || !raw.asset || typeof raw.payTo !== 'string' || !raw.payTo) {
    fail('INVALID_PAYMENT_REQUIREMENTS');
  }
  const amount = atomicAmount(raw.amount !== undefined ? raw.amount : raw.maxAmountRequired);
  const normalizedRes = typeof raw.resource === 'string' ? { url: raw.resource } : raw.resource;
  return {
    scheme: raw.scheme, network: parseCaip2Network(raw.network, aliases).caip2, amount, asset: raw.asset, payTo: raw.payTo,
    ...(raw.maxTimeoutSeconds !== undefined ? { maxTimeoutSeconds: raw.maxTimeoutSeconds } : {}),
    ...(normalizedRes ? { resource: normalizedRes } : {}), ...(raw.extra ? { extra: raw.extra } : {}),
  };
}

function normalizeChallenge(raw, aliases) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.accepts) || !raw.accepts.length) fail('INVALID_PAYMENT_REQUIREMENTS');
  const rawTopRes = raw.resource ?? raw.accepts[0]?.resource;
  const topRes = typeof rawTopRes === 'string' ? { url: rawTopRes } : rawTopRes;
  return {
    x402Version: 2, ...(raw.error ? { error: String(raw.error) } : {}), ...(topRes ? { resource: topRes } : {}),
    accepts: raw.accepts.map(item => normalizeRequirement(item, aliases)),
    ...(raw.extensions ? { extensions: raw.extensions } : {}),
  };
}

function normalizePaymentPayload(raw, aliases, allowLegacyV1 = false) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![1, 2].includes(raw.x402Version)) fail('INVALID_SIGNATURE', 'Invalid PaymentPayload');
  if (!raw.payload || typeof raw.payload !== 'object' || Array.isArray(raw.payload)) fail('INVALID_SIGNATURE', 'Missing payload');
  if (raw.payload.authorization?.value !== undefined) atomicAmount(raw.payload.authorization.value);
  if (raw.x402Version === 2) {
    return {
      x402Version: 2, ...(raw.resource ? { resource: raw.resource } : {}),
      accepted: normalizeRequirement(raw.accepted, aliases),
      payload: raw.payload, ...(raw.extensions ? { extensions: raw.extensions } : {}),
    };
  }
  if (typeof raw.scheme !== 'string' || !raw.scheme || typeof raw.network !== 'string' || !raw.network) fail('INVALID_SIGNATURE');
  const network = allowLegacyV1 && !aliases && !raw.network.includes(':') ? raw.network : parseCaip2Network(raw.network, aliases).caip2;
  return { x402Version: 1, scheme: raw.scheme, network, payload: raw.payload };
}

export function buildAgentCardX402Extension({
  version = 'v0.2', required = false, description = 'Supports payments using the x402 protocol for on-chain settlement.',
} = {}) {
  return Object.freeze({ uri: version === 'v0.1' ? X402_A2A_EXTENSION_URIS.v0_1 : X402_A2A_EXTENSION_URIS.v0_2, description, required: Boolean(required) });
}
export function negotiateA2aX402Header(requestHeaders, {
  required = false, acceptedUris = [X402_A2A_EXTENSION_URIS.v0_2, X402_A2A_EXTENSION_URIS.v0_1],
} = {}) {
  const requested = (getHeader(requestHeaders, 'x-a2a-extensions') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const activatedUri = acceptedUris.find(uri => requested.includes(uri)) ?? null;
  if (!activatedUri && required) fail('EXTENSION_REQUIRED');
  return Object.freeze({ active: activatedUri !== null, activatedUri, responseHeaders: Object.freeze(activatedUri ? { 'X-A2A-Extensions': activatedUri } : {}) });
}

export function encodeHttp402Challenge(challenge, { version = challenge?.x402Version ?? 2 } = {}) {
  if (!challenge || !Array.isArray(challenge.accepts) || !challenge.accepts.length) fail('INVALID_PAYMENT_REQUIREMENTS');
  for (const item of challenge.accepts) atomicAmount(item.amount ?? item.maxAmountRequired);
  const body = JSON.stringify(challenge);
  if (encoder.encode(body).byteLength > BODY_MAX) fail('X402_WIRE_TOO_LARGE');
  const headers = version === 1
    ? Object.freeze({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    : Object.freeze({ 'PAYMENT-REQUIRED': encodeBase64Json(challenge), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  return Object.freeze({ status: 402, headers, body });
}

export function decodeHttp402Challenge({ status, headers, bodyText, networkAliases }) {
  if (status !== 402) fail('INVALID_HTTP_STATUS', `Expected 402, got ${status}`);
  const reqHeader = getHeader(headers, 'payment-required');
  return normalizeChallenge(reqHeader !== undefined ? decodeBase64Json(reqHeader) : parseJsonBounded(bodyText ?? ''), networkAliases);
}

export function encodeHttpPaymentSignature(payload, { version = payload?.x402Version ?? 2 } = {}) {
  normalizePaymentPayload(payload, undefined, version === 1);
  const b64 = encodeBase64Json(payload);
  return Object.freeze(version === 1 ? { 'X-PAYMENT': b64 } : { 'PAYMENT-SIGNATURE': b64 });
}

export function decodeHttpPaymentSignature(headers, { networkAliases } = {}) {
  const v2 = getHeader(headers, 'payment-signature');
  if (v2 !== undefined) return Object.freeze({ version: 2, headerName: 'payment-signature', payload: normalizePaymentPayload(decodeBase64Json(v2), networkAliases) });
  const v1 = getHeader(headers, 'x-payment');
  if (v1 !== undefined) return Object.freeze({ version: 1, headerName: 'x-payment', payload: normalizePaymentPayload(decodeBase64Json(v1), networkAliases, !networkAliases) });
  return null;
}

export function encodeHttpPaymentResponse(receipt, { version = 2 } = {}) {
  if (!receipt || typeof receipt.success !== 'boolean' || typeof receipt.transaction !== 'string') fail('INVALID_SETTLE_RESPONSE');
  if (receipt.amount !== undefined) atomicAmount(receipt.amount);
  const b64 = encodeBase64Json(receipt);
  return Object.freeze(version === 1 ? { 'X-PAYMENT-RESPONSE': b64 } : { 'PAYMENT-RESPONSE': b64 });
}

export function decodeHttpPaymentResponse(headers) {
  const raw = getHeader(headers, 'payment-response') ?? getHeader(headers, 'x-payment-response');
  if (raw === undefined) return null;
  const receipt = decodeBase64Json(raw);
  if (!receipt || typeof receipt.success !== 'boolean' || typeof receipt.transaction !== 'string') fail('INVALID_SETTLE_RESPONSE');
  if (receipt.amount !== undefined) atomicAmount(receipt.amount);
  return receipt;
}

export function buildA2aPaymentRequiredTask({
  taskId, contextId, messageText = 'Payment is required.', challenge, flow = 'standalone', cartMandate,
}) {
  if (typeof taskId !== 'string' || !taskId) fail('INVALID_TASK_ID');
  normalizeChallenge(challenge);
  if (flow === 'embedded') {
    const mandate = cartMandate ?? {
      contents: {
        id: `cart_${taskId}`, user_cart_confirmation_required: false,
        payment_request: {
          method_data: [{ supported_methods: 'https://www.x402.org/', data: challenge }],
          details: { id: `order_${taskId}`, total: { label: 'Total', amount: { currency: 'USD', value: 0 } } },
        },
      },
    };
    return {
      kind: 'task', id: taskId, ...(contextId ? { contextId } : {}),
      status: { state: 'input-required', message: { kind: 'message', messageId: `msg-${taskId}-req`, role: 'agent', parts: [{ kind: 'text', text: messageText }], metadata: { 'x402.payment.status': 'payment-required' } } },
      artifacts: [{ artifactId: `cart-mandate-${taskId}`, name: 'AP2 CartMandate', extensions: [X402_A2A_EXTENSION_URIS.ap2_v0_1, X402_A2A_EXTENSION_URIS.v0_2], parts: [{ kind: 'data', data: { [AP2_DATA_KEYS.cartMandate]: mandate } }] }],
    };
  }
  return {
    kind: 'task', id: taskId, ...(contextId ? { contextId } : {}),
    status: { state: 'input-required', message: { kind: 'message', messageId: `msg-${taskId}-req`, role: 'agent', parts: [{ kind: 'text', text: messageText }], metadata: { 'x402.payment.status': 'payment-required', 'x402.payment.required': challenge } } },
  };
}

export function extractA2aPaymentChallenge(task, { networkAliases } = {}) {
  if (!task || typeof task !== 'object' || typeof task.id !== 'string') return null;
  for (const artifact of task.artifacts ?? []) {
    for (const part of artifact?.parts ?? []) {
      const rawMandate = part?.kind === 'data' ? part.data?.[AP2_DATA_KEYS.cartMandate] : undefined;
      if (!rawMandate || typeof rawMandate !== 'object') continue;
      const contents = rawMandate.contents ?? rawMandate;
      const method = (contents?.payment_request?.method_data ?? []).find(m => m?.supported_methods === 'https://www.x402.org/' || m?.supported_methods === 'x402');
      if (!method) continue;
      const challenge = normalizeChallenge(method.data?.['x402.payment.required'] ?? method.data, networkAliases);
      const auth = rawMandate.merchant_authorization ?? rawMandate.merchant_signature;
      return Object.freeze({ taskId: task.id, flow: 'embedded', challenge, cartContents: contents, ...(typeof auth === 'string' ? { merchantAuthorization: auth } : {}) });
    }
  }
  const req = task.status?.message?.metadata?.['x402.payment.required'];
  return req ? Object.freeze({ taskId: task.id, flow: 'standalone', challenge: normalizeChallenge(req, networkAliases) }) : null;
}

export function buildA2aPaymentSubmissionMessage({
  taskId, messageId = `msg-${taskId}-sub`, payload, flow = 'standalone', paymentMandate, text = 'Payment submitted.',
}) {
  if (typeof taskId !== 'string' || !taskId) fail('INVALID_TASK_ID');
  normalizePaymentPayload(payload, undefined, payload?.x402Version === 1);
  if (flow === 'embedded') {
    const mandate = paymentMandate ?? {
      payment_mandate_contents: {
        payment_mandate_id: `pm_${taskId}`, payment_details_id: `order_${taskId}`,
        payment_response: { request_id: `order_${taskId}`, method_name: 'https://www.x402.org/', details: payload },
        timestamp: new Date().toISOString(),
      },
    };
    return { kind: 'message', messageId, taskId, role: 'user', metadata: { 'x402.payment.status': 'payment-submitted' }, parts: [{ kind: 'data', data: { [AP2_DATA_KEYS.paymentMandate]: mandate } }] };
  }
  return { kind: 'message', messageId, taskId, role: 'user', metadata: { 'x402.payment.status': 'payment-submitted', 'x402.payment.payload': payload }, parts: [{ kind: 'text', text }] };
}

export function buildA2aPaymentRejectedMessage({ taskId, messageId = `msg-${taskId}-rej`, reason = 'Payment rejected.' }) {
  if (typeof taskId !== 'string' || !taskId) fail('INVALID_TASK_ID');
  return { kind: 'message', messageId, taskId, role: 'user', metadata: { 'x402.payment.status': 'payment-rejected', 'x402.payment.error': String(reason) }, parts: [{ kind: 'text', text: String(reason) }] };
}

export function extractA2aPaymentSubmission(message, { expectedTaskId, networkAliases } = {}) {
  if (!message || typeof message.taskId !== 'string' || !message.taskId) fail('TASK_CORRELATION_MISMATCH');
  if (expectedTaskId !== undefined && message.taskId !== expectedTaskId) fail('TASK_CORRELATION_MISMATCH');
  if (message.metadata?.['x402.payment.status'] === 'payment-rejected') {
    return Object.freeze({ taskId: message.taskId, flow: 'standalone', status: 'payment-rejected', payload: null });
  }
  for (const part of message.parts ?? []) {
    const rawPm = part?.kind === 'data' ? (part.data?.[AP2_DATA_KEYS.paymentMandate] ?? part.data?.signed_payment_mandate) : undefined;
    if (!rawPm || typeof rawPm !== 'object') continue;
    const rawDetails = rawPm.payment_mandate_contents?.payment_response?.details ?? rawPm.payment_details?.payment_method?.data;
    return Object.freeze({
      taskId: message.taskId, flow: 'embedded', status: 'payment-submitted', payload: normalizePaymentPayload(rawDetails, networkAliases),
      ...(typeof rawPm.user_authorization === 'string' ? { userAuthorization: rawPm.user_authorization } : {}),
    });
  }
  if (message.metadata?.['x402.payment.payload']) {
    return Object.freeze({ taskId: message.taskId, flow: 'standalone', status: 'payment-submitted', payload: normalizePaymentPayload(message.metadata['x402.payment.payload'], networkAliases, !networkAliases) });
  }
  fail('INVALID_SIGNATURE', 'Missing payment submission payload');
}

export function appendA2aSettlementReceipt({ task, receipt, status, taskState, errorCode, artifacts }) {
  const resolvedState = taskState ?? (status === 'payment-completed' ? 'completed' : status === 'payment-failed' ? 'failed' : 'working');
  const prevMeta = { ...(task?.status?.message?.metadata ?? {}) };
  const prevReceipts = Array.isArray(prevMeta['x402.payment.receipts']) ? prevMeta['x402.payment.receipts'] : [];
  const nextMeta = { ...prevMeta, 'x402.payment.status': status, 'x402.payment.receipts': [...prevReceipts, receipt] };
  if (errorCode) nextMeta['x402.payment.error'] = errorCode;
  if (resolvedState === 'completed' || resolvedState === 'failed') {
    delete nextMeta['x402.payment.required']; delete nextMeta['x402.payment.payload'];
  }
  const wasEmbedded = (task?.artifacts ?? []).some(a => a?.parts?.some(p => p?.kind === 'data' && p.data?.[AP2_DATA_KEYS.cartMandate]));
  const nextArtifacts = [...(task?.artifacts ?? []), ...(artifacts ?? [])];
  if (wasEmbedded && (resolvedState === 'completed' || resolvedState === 'failed')) {
    nextArtifacts.push({
      artifactId: `payment-receipt-${task.id}`, name: 'AP2 PaymentReceipt',
      extensions: [X402_A2A_EXTENSION_URIS.ap2_v0_1, X402_A2A_EXTENSION_URIS.v0_2],
      parts: [{ kind: 'data', data: { [AP2_DATA_KEYS.paymentReceipt]: receipt } }],
    });
  }
  return {
    ...task,
    status: { state: resolvedState, message: { ...(task?.status?.message ?? { kind: 'message', messageId: `msg-${task?.id ?? 'task'}-fin`, role: 'agent', parts: [] }), metadata: nextMeta } },
    ...(nextArtifacts.length ? { artifacts: nextArtifacts } : {}),
  };
}

export function buildMcpPaymentRequiredResult(challenge) {
  const normalized = normalizeChallenge(challenge);
  return { isError: true, structuredContent: normalized, content: [{ type: 'text', text: JSON.stringify(normalized) }] };
}
export function extractMcpPaymentSubmission(paramsMeta, { networkAliases } = {}) {
  const raw = paramsMeta?.['x402/payment'];
  return raw === undefined ? null : normalizePaymentPayload(raw, networkAliases, !networkAliases);
}
export function attachMcpPaymentReceipt(result, receipt) {
  if (!receipt || typeof receipt.success !== 'boolean') fail('INVALID_SETTLE_RESPONSE');
  return { ...result, _meta: { ...(result?._meta ?? {}), 'x402/payment-response': receipt } };
}
export function admitWebMcpPaymentSubmission({ confirmed = false, store = false, autonomousTier1 = false } = {}) {
  if (store === true) fail('WEBMCP_PAYMENT_PERSISTENCE_FORBIDDEN');
  if (confirmed !== true && autonomousTier1 !== true) fail('WEBMCP_USER_CONFIRMATION_REQUIRED');
  return Object.freeze({ admitted: true, mode: confirmed === true ? 'confirmed' : 'autonomous-mandate' });
}
