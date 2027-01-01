import { atomicAmount, bytesToHex, parseCaip2Network, xrplTransactionHash } from './x402-qualification.mjs';
import x402Profile from './profiles/a2a-x402.json' with { type: 'json' };

export { xrplTransactionHash };

const MAX_BYTES = 480_000;
const TIMEOUT_MS = 30_000;
const ALLOWED_RPC_METHODS = new Set(['eth_call', 'eth_getTransactionReceipt', 'getSignatureStatuses', 'server_info', 'tx']);
const encoder = new TextEncoder();
function fail(code, message = code) { throw Object.assign(new Error(message), { code }); }

export const x402Manifest = Object.freeze({
  ...x402Profile,
  routes: Object.freeze([...x402Profile.routes]),
  features: Object.freeze([...x402Profile.features]),
  losses: Object.freeze([...x402Profile.losses]),
  requirements: Object.freeze(Object.fromEntries(
    Object.entries(x402Profile.requirements).map(([k, v]) => [k, Object.freeze([...v])]),
  )),
});

function validateEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint.trim()) fail('X402_ENDPOINT_REQUIRED');
  let url;
  try { url = new URL(endpoint); } catch { fail('X402_INVALID_ENDPOINT'); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) fail('X402_INSECURE_ENDPOINT');
  if (url.username || url.password) fail('X402_ENDPOINT_CREDENTIALS_FORBIDDEN');
  return url;
}

function parseBoundedJson(wireText) {
  if (typeof wireText !== 'string' || wireText.length > MAX_BYTES || encoder.encode(wireText).byteLength > MAX_BYTES) {
    fail('X402_RESPONSE_TOO_LARGE');
  }
  try { return JSON.parse(wireText); } catch { fail('X402_INVALID_WIRE'); }
}

function mapFacilitatorReason(reason) {
  const r = String(reason ?? '').toLowerCase();
  if (r.includes('insufficient_funds') || r.includes('insufficient')) return 'INSUFFICIENT_FUNDS';
  if (r.includes('expired')) return 'EXPIRED_PAYMENT';
  if (r.includes('nonce') || r.includes('duplicate')) return 'DUPLICATE_NONCE';
  if (r.includes('network')) return 'NETWORK_MISMATCH';
  if (r.includes('amount')) return 'INVALID_AMOUNT';
  if (r.includes('signature') || r.includes('invalid_payload')) return 'INVALID_SIGNATURE';
  return 'SETTLEMENT_FAILED';
}

export function buildFacilitatorVerifyRequest(endpoint, { x402Version, paymentPayload, paymentRequirements }) {
  const base = validateEndpoint(endpoint);
  const url = new URL(base.pathname.replace(/\/$/, '') + '/verify', base).href;
  return Object.freeze({
    url, method: 'POST', headers: Object.freeze({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ x402Version, paymentPayload, paymentRequirements }),
  });
}
export function projectFacilitatorVerifyResponse(wireText) {
  const data = parseBoundedJson(wireText);
  if (!data || typeof data.isValid !== 'boolean') fail('X402_INVALID_VERIFY_RESPONSE');
  return Object.freeze({
    isValid: data.isValid, ...(typeof data.payer === 'string' ? { payer: data.payer } : {}),
    ...(data.invalidReason ? { invalidReason: String(data.invalidReason), errorCode: mapFacilitatorReason(data.invalidReason) } : {}),
  });
}
export function buildFacilitatorSettleRequest(endpoint, { x402Version, paymentPayload, paymentRequirements }) {
  const base = validateEndpoint(endpoint);
  const url = new URL(base.pathname.replace(/\/$/, '') + '/settle', base).href;
  return Object.freeze({
    url, method: 'POST', headers: Object.freeze({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ x402Version, paymentPayload, paymentRequirements }),
  });
}
export function projectFacilitatorSettleResponse(wireText, fallbackNetwork) {
  const data = parseBoundedJson(wireText);
  if (!data || typeof data.success !== 'boolean') fail('X402_INVALID_SETTLE_RESPONSE');
  const tx = typeof data.transaction === 'string' ? data.transaction : '';
  const network = data.network ? parseCaip2Network(data.network).caip2 : parseCaip2Network(fallbackNetwork).caip2;
  if (data.amount !== undefined) atomicAmount(data.amount);
  const isPending = data.success === false && data.errorReason === 'settlement_pending' && tx.length > 0;
  const protocolViolation = data.success === false && data.errorReason === 'settlement_pending' && tx.length === 0;
  return Object.freeze({
    success: data.success, transaction: tx, network,
    ...(typeof data.payer === 'string' ? { payer: data.payer } : {}),
    ...(data.amount !== undefined ? { amount: data.amount } : {}),
    ...(data.errorReason ? { errorReason: String(data.errorReason) } : {}),
    pending: isPending,
    ...(data.success === false && !isPending ? { errorCode: protocolViolation ? 'SETTLEMENT_FAILED' : mapFacilitatorReason(data.errorReason) } : {}),
  });
}
export function projectFacilitatorSupportedResponse(wireText) {
  const data = parseBoundedJson(wireText);
  if (!data || !Array.isArray(data.kinds)) fail('X402_INVALID_SUPPORTED_RESPONSE');
  return Object.freeze({ kinds: Object.freeze(data.kinds.map(k => Object.freeze({ ...k }))) });
}
export function buildJsonRpcCallRequest(endpoint, method, params, id = '1') {
  const url = validateEndpoint(endpoint).href;
  if (!ALLOWED_RPC_METHODS.has(method) || !Array.isArray(params)) fail('X402_UNSUPPORTED_RPC_METHOD');
  return Object.freeze({
    url, method: 'POST', headers: Object.freeze({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
}

async function sha256UpperHex(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(text));
  return bytesToHex(new Uint8Array(digest), true);
}

export async function reconcileXrplPayment({ serverInfoWire, txWire, expectedTxHash, requirements }) {
  const netMatch = /^xrpl:([0-9]+)$/.exec(requirements?.network ?? '');
  if (!netMatch) fail('NETWORK_MISMATCH', 'Expected CAIP-2 xrpl:<networkId>');
  const info = parseBoundedJson(serverInfoWire)?.result?.info;
  if (!info || Number(info.network_id) !== Number(netMatch[1])) fail('NETWORK_MISMATCH', 'XRPL network_id mismatch');
  const txRes = parseBoundedJson(txWire)?.result;
  if (!txRes || txRes.error === 'txnNotFound' || txRes.validated !== true) {
    return Object.freeze({ success: false, pending: true, errorReason: 'settlement_pending', transaction: expectedTxHash, network: requirements.network });
  }
  const meta = txRes.meta ?? txRes.metaData;
  const txJson = txRes.tx_json ?? txRes;
  if (meta?.TransactionResult !== 'tesSUCCESS' || txJson.TransactionType !== 'Payment') {
    return Object.freeze({ success: false, pending: false, errorReason: meta?.TransactionResult ?? 'invalid_tx', errorCode: 'SETTLEMENT_FAILED', transaction: expectedTxHash, network: requirements.network });
  }
  const reqAmount = atomicAmount(requirements.amount);
  const delivered = meta?.delivered_amount ?? meta?.deliveredAmount;
  const deliveredVal = typeof delivered === 'string' ? delivered : delivered?.value;
  const txAmt = txJson.DeliverMax ?? txJson.Amount;
  const txAmtVal = typeof txAmt === 'string' ? txAmt : txAmt?.value;
  if (txJson.Destination !== requirements.payTo || txAmtVal !== reqAmount || deliveredVal !== reqAmount) {
    return Object.freeze({ success: false, pending: false, errorReason: 'amount_or_destination_mismatch', errorCode: 'INVALID_AMOUNT', transaction: expectedTxHash, network: requirements.network });
  }
  const extra = requirements.extra ?? {};
  if (extra.sourceTag !== undefined && txJson.SourceTag !== extra.sourceTag) {
    return Object.freeze({ success: false, pending: false, errorReason: 'source_tag_mismatch', errorCode: 'INVALID_SIGNATURE', transaction: expectedTxHash, network: requirements.network });
  }
  if (extra.destinationTag !== undefined && txJson.DestinationTag !== extra.destinationTag) {
    return Object.freeze({ success: false, pending: false, errorReason: 'destination_tag_mismatch', errorCode: 'INVALID_SIGNATURE', transaction: expectedTxHash, network: requirements.network });
  }
  if (typeof extra.invoiceId === 'string' && extra.invoiceId) {
    const expectedInv = await sha256UpperHex(extra.invoiceId);
    const expectedMemo = bytesToHex(encoder.encode(extra.invoiceId), true);
    const invOk = typeof txJson.InvoiceID === 'string' && txJson.InvoiceID.toUpperCase() === expectedInv;
    const memoOk = Array.isArray(txJson.Memos) && txJson.Memos.some(m => String(m?.Memo?.MemoData ?? '').toUpperCase() === expectedMemo);
    if (!invOk && !memoOk) {
      return Object.freeze({ success: false, pending: false, errorReason: 'invoice_binding_mismatch', errorCode: 'INVALID_SIGNATURE', transaction: expectedTxHash, network: requirements.network });
    }
  }
  return Object.freeze({
    success: true, pending: false, transaction: expectedTxHash, network: requirements.network,
    payer: String(txJson.Account ?? ''), amount: reqAmount,
  });
}

async function readBoundedResponse(response) {
  if (!response.ok) {
    response.body?.cancel?.().catch(() => {});
    throw Object.assign(new Error(`X402_HTTP_${response.status}`), { code: 'X402_HTTP_ERROR', status: response.status });
  }
  const reader = response.body?.getReader?.();
  if (!reader) return parseBoundedJson(await response.text());
  const dec = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > MAX_BYTES) fail('X402_RESPONSE_TOO_LARGE');
      text += done ? dec.decode() : dec.decode(value, { stream: true });
      if (done) break;
    }
  } finally { reader.releaseLock(); }
  return text;
}

export function createX402VerifierGateway(binding, { fetchImpl = globalThis.fetch } = {}) {
  if (!binding || typeof binding !== 'object' || !['facilitator', 'json-rpc', 'xrpl-rpc'].includes(binding.mode)) {
    fail('X402_INVALID_BINDING');
  }
  if (typeof binding.reserve !== 'function') fail('X402_RESERVATION_REQUIRED');
  const endpoint = validateEndpoint(binding.endpoint).href;

  async function dispatch(spec, operation, callerSignal) {
    const reservation = await binding.reserve({ mode: binding.mode, operation, endpoint });
    if (!reservation || reservation.freeTier !== true || reservation.providerHardCapUsd !== 0 ||
        reservation.reservedCalls !== 1 || !Number.isFinite(reservation.expiresAt)) {
      fail('X402_ZERO_COST_RESERVATION_REQUIRED');
    }
    const remaining = reservation.expiresAt - Date.now();
    if (remaining <= 0) fail('X402_RESERVATION_EXPIRED');
    const timeout = AbortSignal.timeout(Math.min(remaining, TIMEOUT_MS));
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
    const res = await fetchImpl(spec.url, { method: spec.method, headers: spec.headers, body: spec.body, redirect: 'manual', signal });
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      await res.body?.cancel().catch(() => {});
      fail('X402_REDIRECT_REFUSED');
    }
    const raw = await readBoundedResponse(res);
    return typeof raw === 'string' ? raw : JSON.stringify(raw);
  }

  return Object.freeze({
    async verify(input, opts = {}) {
      if (binding.mode === 'facilitator') {
        return projectFacilitatorVerifyResponse(await dispatch(buildFacilitatorVerifyRequest(endpoint, input), 'verify', opts.signal));
      }
      if (binding.localVerify) return binding.localVerify(input);
      fail('X402_LOCAL_VERIFY_REQUIRED');
    },
    async settle(input, opts = {}) {
      const net = input.paymentRequirements?.network ?? input.paymentPayload?.accepted?.network;
      if (binding.mode === 'facilitator') {
        return projectFacilitatorSettleResponse(await dispatch(buildFacilitatorSettleRequest(endpoint, input), 'settle', opts.signal), net);
      }
      if (binding.mode === 'xrpl-rpc') {
        const txHash = await xrplTransactionHash(input.paymentPayload.payload.signedTxBlob);
        const serverInfoWire = await dispatch(buildJsonRpcCallRequest(endpoint, 'server_info', [{}], '1'), 'server_info', opts.signal);
        const txWire = await dispatch(buildJsonRpcCallRequest(endpoint, 'tx', [{ api_version: 2, transaction: txHash, binary: false }], '2'), 'tx', opts.signal);
        return reconcileXrplPayment({ serverInfoWire, txWire, expectedTxHash: txHash, requirements: input.paymentRequirements });
      }
      fail('X402_SETTLE_UNSUPPORTED_MODE');
    },
    async checkReceiptFinality({ network, transaction }, opts = {}) {
      const ns = parseCaip2Network(network).namespace;
      if (ns === 'eip155') {
        const wire = await dispatch(buildJsonRpcCallRequest(endpoint, 'eth_getTransactionReceipt', [transaction]), 'checkReceiptFinality', opts.signal);
        const receipt = parseBoundedJson(wire)?.result;
        if (!receipt) return Object.freeze({ finalized: false, reverted: false, raw: null });
        return Object.freeze({ finalized: receipt.status === '0x1', reverted: receipt.status === '0x0', raw: receipt });
      }
      if (ns === 'solana') {
        const wire = await dispatch(buildJsonRpcCallRequest(endpoint, 'getSignatureStatuses', [[transaction], { searchTransactionHistory: true }]), 'checkReceiptFinality', opts.signal);
        const st = parseBoundedJson(wire)?.result?.value?.[0];
        if (!st) return Object.freeze({ finalized: false, reverted: false, raw: null });
        const ok = (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized') && !st.err;
        return Object.freeze({ finalized: ok, reverted: Boolean(st.err), raw: st });
      }
      if (ns === 'xrpl') {
        const wire = await dispatch(buildJsonRpcCallRequest(endpoint, 'tx', [{ api_version: 2, transaction, binary: false }]), 'checkReceiptFinality', opts.signal);
        const txRes = parseBoundedJson(wire)?.result;
        if (!txRes || txRes.error === 'txnNotFound' || txRes.validated !== true) return Object.freeze({ finalized: false, reverted: false, raw: txRes ?? null });
        const code = (txRes.meta ?? txRes.metaData)?.TransactionResult;
        return Object.freeze({ finalized: code === 'tesSUCCESS', reverted: code !== 'tesSUCCESS', raw: txRes });
      }
      fail('X402_UNSUPPORTED_FINALITY_NAMESPACE');
    },
    ...(binding.mode === 'facilitator' ? {
      async supported(opts = {}) {
        const base = validateEndpoint(endpoint);
        const url = new URL(base.pathname.replace(/\/$/, '') + '/supported', base).href;
        const wire = await dispatch({ url, method: 'GET', headers: { Accept: 'application/json' } }, 'supported', opts.signal);
        return projectFacilitatorSupportedResponse(wire);
      },
    } : {}),
  });
}

export async function runX402ClientFlow({
  intentKey, sendRequest, readbackTask, checkFinality, journal, qualifySpend, signer, nowMs = () => Date.now(),
}) {
  if (typeof intentKey !== 'string' || !intentKey) fail('INVALID_INTENT_KEY');
  const nowSec = () => Math.floor(nowMs() / 1000);
  const existing = await journal.get(intentKey);

  if (existing && ['SIGNED_JOURNALED', 'SUBMITTED', 'SETTLEMENT_PENDING'].includes(existing.state) && nowSec() <= existing.validBeforeSec) {
    if (existing.state === 'SETTLEMENT_PENDING' && checkFinality && existing.transaction) {
      const fin = await checkFinality({ network: existing.accepted.network, transaction: existing.transaction });
      if (fin.finalized && !fin.reverted) {
        const recovered = readbackTask && existing.taskId ? await readbackTask(existing.taskId) : await sendRequest(existing.paymentPayload);
        await journal.put({ ...existing, state: 'COMPLETED' });
        return Object.freeze({ status: 'completed', paid: true, nonce: existing.nonce, transaction: existing.transaction, result: recovered });
      }
      return Object.freeze({ status: 'settlement_pending', transaction: existing.transaction, network: existing.accepted.network, holdBudget: true });
    }
    if (readbackTask && existing.taskId) {
      const task = await readbackTask(existing.taskId);
      const pStatus = task?.status?.message?.metadata?.['x402.payment.status'];
      if (pStatus === 'payment-completed') {
        await journal.put({ ...existing, state: 'COMPLETED' });
        return Object.freeze({ status: 'completed', paid: true, nonce: existing.nonce, result: task });
      }
    }
    const replay = await sendRequest(existing.paymentPayload);
    if (replay.type === 'challenge') fail('ERR_X402_RECHALLENGE_AFTER_SUBMIT');
    await journal.put({ ...existing, state: 'COMPLETED' });
    return Object.freeze({ status: 'completed', paid: true, nonce: existing.nonce, receipt: replay.receipt, result: replay.result });
  }

  const first = await sendRequest(undefined);
  if (first.type !== 'challenge') return Object.freeze({ status: 'completed', paid: false, result: first.result });

  const accepted = first.accepted ?? first.challenge?.accepts?.[0];
  if (!accepted) fail('INVALID_PAYMENT_REQUIREMENTS');
  const decision = await qualifySpend(accepted);
  if (decision.decision === 'deny') return Object.freeze({ status: 'denied', code: decision.code });
  if (decision.decision === 'require_human_review') {
    await journal.put({ intentKey, state: 'PAUSED_HUMAN_REVIEW', accepted, reviewPayload: decision.reviewPayload });
    return Object.freeze({ status: 'paused', reason: decision.reason, reviewPayload: decision.reviewPayload });
  }

  const signed = await signer.sign({ accepted, taskId: first.taskId });
  const record = {
    intentKey, state: 'SIGNED_JOURNALED', taskId: first.taskId ?? null,
    accepted, nonce: signed.nonce, paymentPayload: signed.payload, validBeforeSec: signed.validBeforeSec,
  };
  await journal.put(record);
  await journal.put({ ...record, state: 'SUBMITTED' });

  let second;
  try {
    second = await sendRequest(signed.payload);
  } catch (err) {
    if (readbackTask && record.taskId) {
      const task = await readbackTask(record.taskId);
      const pStatus = task?.status?.message?.metadata?.['x402.payment.status'];
      if (pStatus === 'payment-completed') {
        await journal.put({ ...record, state: 'COMPLETED' });
        return Object.freeze({ status: 'completed', paid: true, nonce: signed.nonce, result: task });
      }
      if (pStatus === 'payment-required' && nowSec() < signed.validBeforeSec) {
        second = await sendRequest(signed.payload);
      } else throw err;
    } else if (nowSec() < signed.validBeforeSec) {
      second = await sendRequest(signed.payload);
    } else throw err;
  }

  if (second.type === 'challenge') fail('ERR_X402_RECHALLENGE_AFTER_SUBMIT');
  const receipt = second.receipt;
  if (receipt?.errorReason === 'settlement_pending') {
    if (!receipt.transaction) {
      await journal.put({ ...record, state: 'FAILED_TERMINAL', holdBudgetUntilSec: signed.validBeforeSec });
      return Object.freeze({ status: 'failed', errorCode: 'SETTLEMENT_FAILED', holdBudgetUntilSec: signed.validBeforeSec });
    }
    const pendingRec = { ...record, state: 'SETTLEMENT_PENDING', transaction: receipt.transaction, holdBudget: true };
    await journal.put(pendingRec);
    if (checkFinality) {
      const fin = await checkFinality({ network: accepted.network, transaction: receipt.transaction });
      if (fin.finalized && !fin.reverted) {
        await journal.put({ ...pendingRec, state: 'COMPLETED' });
        return Object.freeze({ status: 'completed', paid: true, nonce: signed.nonce, transaction: receipt.transaction, receipt, result: second.result });
      }
    }
    return Object.freeze({ status: 'settlement_pending', transaction: receipt.transaction, network: accepted.network, holdBudget: true });
  }
  if (receipt && receipt.success === false) {
    await journal.put({ ...record, state: 'FAILED_TERMINAL' });
    return Object.freeze({ status: 'failed', errorCode: receipt.errorCode ?? 'SETTLEMENT_FAILED', receipt });
  }
  await journal.put({ ...record, state: 'COMPLETED' });
  return Object.freeze({ status: 'completed', paid: true, nonce: signed.nonce, receipt, result: second.result });
}
