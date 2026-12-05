const CAIP2_RE = /^([a-z0-9-]{2,32}):([a-zA-Z0-9._-]{1,64})$/;
const ATOMIC_INT_RE = /^(?:0|[1-9]\d{0,77})$/;
const HEX_EVEN_RE = /^[0-9a-fA-F]+$/;
const XRPL_TX_PREFIX = new Uint8Array([0x54, 0x58, 0x4e, 0x00]);
const encoder = new TextEncoder();

function fail(code, message = code) {
  throw Object.assign(new Error(message === code ? code : `${code}: ${message}`), { code });
}

export function bytesToHex(bytes, upper = false) {
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return upper ? hex.toUpperCase() : hex;
}

export function hexToBytes(hex, code = 'INVALID_HEX') {
  const clean = typeof hex === 'string' && hex.startsWith('0x') ? hex.slice(2) : hex;
  if (typeof clean !== 'string' || !clean.length || clean.length % 2 !== 0 || !HEX_EVEN_RE.test(clean)) fail(code);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function parseCaip2Network(network, aliases = undefined) {
  if (typeof network !== 'string' || network.trim() !== network || !network) fail('NETWORK_MISMATCH', 'Invalid network');
  const mapped = aliases && Object.hasOwn(aliases, network) ? aliases[network] : network;
  const match = typeof mapped === 'string' ? CAIP2_RE.exec(mapped) : null;
  if (!match) fail('NETWORK_MISMATCH', `Invalid CAIP-2 network: ${String(mapped)}`);
  return Object.freeze({ caip2: `${match[1]}:${match[2]}`, namespace: match[1], reference: match[2] });
}

export function atomicAmount(value, code = 'INVALID_AMOUNT') {
  if (typeof value !== 'string' || !ATOMIC_INT_RE.test(value)) fail(code, `Expected integer atomic string, got ${typeof value}`);
  return value;
}

export function generatePaymentNonce32() {
  return `0x${bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(32)))}`;
}

export function canonicalJson(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('INVALID_CANONICAL_JSON', 'Non-finite JSON number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  fail('INVALID_CANONICAL_JSON', `Unsupported JSON type: ${typeof value}`);
}

export async function canonicalJsonSha256Hex(value) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(canonicalJson(value)));
  return bytesToHex(new Uint8Array(digest));
}

export async function xrplTransactionHash(signedTxBlobHex) {
  const clean = typeof signedTxBlobHex === 'string' && signedTxBlobHex.startsWith('0x') ? signedTxBlobHex.slice(2) : signedTxBlobHex;
  if (typeof clean !== 'string' || clean.length < 2 || clean.length > 32_768) fail('INVALID_SIGNATURE', 'Invalid XRPL blob');
  const txBytes = hexToBytes(clean, 'INVALID_SIGNATURE');
  const preimage = new Uint8Array(XRPL_TX_PREFIX.length + txBytes.length);
  preimage.set(XRPL_TX_PREFIX, 0);
  preimage.set(txBytes, XRPL_TX_PREFIX.length);
  const digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-512', preimage));
  return bytesToHex(digest.slice(0, 32), true);
}

function secretBytes(hmacSecret) {
  if (hmacSecret instanceof Uint8Array) {
    if (hmacSecret.byteLength < 16) fail('INVALID_HMAC_SECRET');
    return hmacSecret;
  }
  if (typeof hmacSecret === 'string') {
    if (hmacSecret.length >= 32 && hmacSecret.length % 2 === 0 && HEX_EVEN_RE.test(hmacSecret)) return hexToBytes(hmacSecret);
    const raw = encoder.encode(hmacSecret);
    if (raw.byteLength < 16) fail('INVALID_HMAC_SECRET');
    return raw;
  }
  fail('INVALID_HMAC_SECRET');
}

export async function signQuoteCommitment(claims, hmacSecret) {
  const key = await globalThis.crypto.subtle.importKey('raw', secretBytes(hmacSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return bytesToHex(new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(canonicalJson(claims)))));
}

export async function verifyQuoteCommitment(claims, commitmentHex, hmacSecret) {
  if (typeof commitmentHex !== 'string' || !/^[0-9a-fA-F]{64}$/.test(commitmentHex)) return false;
  const expected = hexToBytes(await signQuoteCommitment(claims, hmacSecret));
  const actual = hexToBytes(commitmentHex);
  let diff = expected.length ^ actual.length;
  for (let i = 0; i < Math.min(expected.length, actual.length); i += 1) diff |= expected[i] ^ actual[i];
  return diff === 0;
}

const sameAddress = (a, b, ns) => typeof a === 'string' && typeof b === 'string' && (ns === 'eip155' ? a.toLowerCase() === b.toLowerCase() : a === b);
function resourceUrlOf(req) {
  const direct = typeof req?.resource === 'string' ? req.resource : req?.resource?.url;
  if (typeof direct === 'string' && direct) return direct;
  const ext = req?.extra?.resource ?? req?.extra?.resourceUrl;
  return typeof ext === 'string' ? ext : ext?.url;
}

async function defaultExtractSchemeDetails(matched, namespace, payload, nowMs) {
  if (namespace === 'eip155' || payload?.authorization) {
    const auth = payload?.authorization;
    if (!auth || typeof auth !== 'object' || typeof payload?.signature !== 'string' || !/^0x[0-9a-fA-F]{2,}$/.test(payload.signature)) {
      return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'missing_evm_authorization' };
    }
    if (atomicAmount(auth.value) !== matched.amount) return { ok: false, errorCode: 'INVALID_AMOUNT', reason: 'authorization_value_mismatch' };
    if (!sameAddress(auth.to, matched.payTo, namespace)) return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'payee_mismatch' };
    if (typeof auth.from !== 'string' || !auth.from || typeof auth.nonce !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(auth.nonce)) {
      return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'invalid_evm_nonce_or_from' };
    }
    const validBefore = Number(atomicAmount(String(auth.validBefore ?? '0'), 'EXPIRED_PAYMENT'));
    const validAfter = auth.validAfter !== undefined ? Number(atomicAmount(String(auth.validAfter), 'EXPIRED_PAYMENT')) : 0;
    const nowSec = nowMs / 1000;
    if (nowSec > validBefore || nowSec < validAfter) return { ok: false, errorCode: 'EXPIRED_PAYMENT', reason: 'authorization_window' };
    return { ok: true, payer: auth.from, nonce: auth.nonce.toLowerCase(), expiresAt: validBefore * 1000 };
  }
  const fallbackExp = nowMs + Number(matched.maxTimeoutSeconds ?? 60) * 1000;
  if (namespace === 'solana') {
    if (typeof payload?.transaction !== 'string' || payload.transaction.length < 16) {
      return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'missing_svm_transaction' };
    }
    return { ok: true, payer: String(payload.payer ?? 'svm-payer'), nonce: await canonicalJsonSha256Hex({ network: matched.network, tx: payload.transaction }), expiresAt: fallbackExp };
  }
  if (namespace === 'lightning' || typeof payload?.preimage === 'string') {
    if (typeof payload?.preimage !== 'string' || !/^(?:0x)?[0-9a-fA-F]{64}$/.test(payload.preimage)) {
      return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'invalid_preimage' };
    }
    return { ok: true, payer: String(payload.payer ?? 'lightning-payer'), nonce: payload.preimage.toLowerCase(), expiresAt: fallbackExp };
  }
  if (namespace === 'xrpl') {
    if (typeof payload?.signedTxBlob !== 'string') return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'missing_xrpl_blob' };
    const txHash = await xrplTransactionHash(payload.signedTxBlob);
    if (payload.txHash && String(payload.txHash).toUpperCase() !== txHash) return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'xrpl_tx_hash_mismatch' };
    return { ok: true, payer: String(payload.account ?? payload.payer ?? 'xrpl-payer'), nonce: txHash, expiresAt: fallbackExp };
  }
  return { ok: false, errorCode: 'INVALID_SIGNATURE', reason: `unsupported_scheme_namespace:${namespace}` };
}

export async function qualifyPaymentSubmission({
  offered, submission, nowMs = Date.now(), hmacSecret, expectedTaskId, expectedInputDigest,
  reserveNonce, networkAliases, schemeValidators,
}) {
  try {
    if (!Array.isArray(offered) || !offered.length || typeof reserveNonce !== 'function') {
      return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'invalid_qualification_config' });
    }
    const subReq = submission?.x402Version === 2 ? submission.accepted : submission;
    if (!subReq || typeof subReq !== 'object') return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'missing_accepted_requirement' });
    const subNet = parseCaip2Network(subReq.network, networkAliases);
    const normalizedOffered = offered.map(item => ({
      ...item, network: parseCaip2Network(item.network, networkAliases).caip2, amount: atomicAmount(item.amount ?? item.maxAmountRequired),
    }));
    const networkMatches = normalizedOffered.filter(item => item.network === subNet.caip2);
    if (!networkMatches.length) return Object.freeze({ ok: false, errorCode: 'NETWORK_MISMATCH', reason: `network_not_offered:${subNet.caip2}` });
    const submittedAmount = subReq.amount !== undefined
      ? atomicAmount(subReq.amount)
      : (submission.payload?.authorization?.value !== undefined ? atomicAmount(submission.payload.authorization.value) : null);
    const topSubRes = resourceUrlOf(submission), accSubRes = resourceUrlOf(subReq);
    if (topSubRes && accSubRes && topSubRes !== accSubRes) {
      return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'conflicting_submission_resource' });
    }
    const subResource = topSubRes ?? accSubRes;
    const tupleCandidates = networkMatches.filter(item =>
      item.scheme === subReq.scheme &&
      (subReq.asset === undefined || sameAddress(item.asset, subReq.asset, subNet.namespace)) &&
      (subReq.payTo === undefined || sameAddress(item.payTo, subReq.payTo, subNet.namespace)) &&
      (!subResource || !resourceUrlOf(item) || resourceUrlOf(item) === subResource));
    if (!tupleCandidates.length) return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'requirement_tuple_mismatch' });
    const matched = submittedAmount === null
      ? (tupleCandidates.length === 1 ? tupleCandidates[0] : null)
      : tupleCandidates.find(item => item.amount === submittedAmount) ?? null;
    if (!matched) return Object.freeze({ ok: false, errorCode: 'INVALID_AMOUNT', reason: 'submitted_amount_not_offered' });
    const extra = matched.extra ?? subReq.extra ?? {};
    const quoteExtra = (hmacSecret !== undefined && subReq.extra?.quoteCommitment) ? subReq.extra : extra;
    const quoteId = quoteExtra.quoteId ?? extra.quoteId;
    const issuedAt = quoteExtra.issuedAt ?? extra.issuedAt;
    const expiresAt = quoteExtra.expiresAt ?? extra.expiresAt;
    if (expiresAt !== undefined && nowMs >= Number(expiresAt)) return Object.freeze({ ok: false, errorCode: 'EXPIRED_PAYMENT', reason: 'quote_expired' });
    if (hmacSecret !== undefined || extra.quoteCommitment !== undefined || subReq.extra?.quoteCommitment !== undefined) {
      const commitment = subReq.extra?.quoteCommitment ?? extra.quoteCommitment;
      const claims = (hmacSecret === undefined ? extra.quoteClaims : null) ?? (quoteId ? {
        amount: matched.amount, asset: matched.asset, expiresAt,
        inputDigest: expectedInputDigest ?? extra.inputDigest ?? quoteExtra.inputDigest,
        issuedAt, network: matched.network, payTo: matched.payTo, quoteId,
        resource: resourceUrlOf(matched) ?? subResource, scheme: matched.scheme,
        taskId: expectedTaskId ?? extra.taskId ?? quoteExtra.taskId,
      } : null);
      if (hmacSecret !== undefined) {
        if (!commitment || !claims || !(await verifyQuoteCommitment(claims, commitment, hmacSecret))) {
          return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'quote_commitment_invalid' });
        }
      } else if (subReq.extra?.quoteCommitment && extra.quoteCommitment && subReq.extra.quoteCommitment !== extra.quoteCommitment) {
        return Object.freeze({ ok: false, errorCode: 'INVALID_SIGNATURE', reason: 'quote_commitment_mismatch' });
      }
    }
    const validator = schemeValidators?.[`${matched.scheme}:${subNet.namespace}`] ?? schemeValidators?.[matched.scheme];
    const schemeRes = validator
      ? await validator({ matched, namespace: subNet.namespace, payload: submission.payload, nowMs })
      : await defaultExtractSchemeDetails(matched, subNet.namespace, submission.payload, nowMs);
    if (!schemeRes.ok) return Object.freeze(schemeRes);
    const reserved = await reserveNonce({
      network: matched.network, asset: matched.asset, payer: schemeRes.payer, nonce: schemeRes.nonce, expiresAt: schemeRes.expiresAt,
    });
    if (reserved !== true) return Object.freeze({ ok: false, errorCode: 'DUPLICATE_NONCE', reason: 'duplicate_nonce' });
    return Object.freeze({ ok: true, matchedRequirement: matched, payer: schemeRes.payer, nonce: schemeRes.nonce, paymentFlow: extra.paymentFlow ?? 'authorization' });
  } catch (err) {
    const code = ['NETWORK_MISMATCH', 'INVALID_AMOUNT', 'EXPIRED_PAYMENT', 'DUPLICATE_NONCE', 'INVALID_SIGNATURE'].includes(err?.code) ? err.code : 'INVALID_SIGNATURE';
    return Object.freeze({ ok: false, errorCode: code, reason: err?.message ?? code });
  }
}

export function selectAcceptableRequirement(accepts, grant) {
  if (!Array.isArray(accepts) || !grant || typeof grant !== 'object') return null;
  const candidates = [];
  for (const raw of accepts) {
    try {
      const net = parseCaip2Network(raw.network).caip2;
      const amount = atomicAmount(raw.amount ?? raw.maxAmountRequired);
      const flow = raw.extra?.paymentFlow ?? 'authorization';
      if (Array.isArray(grant.allowedNetworks) && !grant.allowedNetworks.includes(net)) continue;
      if (Array.isArray(grant.allowedAssets) && !grant.allowedAssets.includes(raw.asset)) continue;
      if (Array.isArray(grant.allowedPayees) && !grant.allowedPayees.includes(raw.payTo)) continue;
      if (flow !== 'authorization' && grant.allowUpfrontFlow !== true) continue;
      candidates.push({ ...raw, network: net, amount, _rank: flow === 'authorization' ? 0 : 1 });
    } catch { /* skip invalid entry */ }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => (a._rank - b._rank) || (BigInt(a.amount) < BigInt(b.amount) ? -1 : BigInt(a.amount) > BigInt(b.amount) ? 1 : 0));
  const { _rank, ...winner } = candidates[0];
  return winner;
}

export async function verifySpendMandateGrant(grant, signatureHex, ownerPublicKey) {
  if (!grant || typeof grant !== 'object' || grant.schema !== 'agentic-x402-spend-grant/v1') return false;
  if (typeof signatureHex !== 'string' || !ownerPublicKey) return false;
  try {
    const sigBytes = hexToBytes(signatureHex), data = encoder.encode(canonicalJson(grant));
    let key = ownerPublicKey, verifyAlg = { name: 'Ed25519' };
    if (!(ownerPublicKey instanceof CryptoKey)) {
      if (ownerPublicKey.kty === 'OKP' && ownerPublicKey.crv === 'Ed25519') {
        key = await globalThis.crypto.subtle.importKey('jwk', ownerPublicKey, { name: 'Ed25519' }, false, ['verify']);
      } else if (ownerPublicKey.kty === 'EC' && ownerPublicKey.crv === 'P-256') {
        key = await globalThis.crypto.subtle.importKey('jwk', ownerPublicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        verifyAlg = { name: 'ECDSA', hash: 'SHA-256' };
      } else return false;
    } else if (key.algorithm?.name === 'ECDSA') verifyAlg = { name: 'ECDSA', hash: 'SHA-256' };
    return await globalThis.crypto.subtle.verify(verifyAlg, key, sigBytes, data);
  } catch { return false; }
}

export async function qualifyOutboundSpend({
  accepted, grant = null, grantSignatureHex, ownerPublicKey, callerType,
  nowMs = Date.now(), quoteExpiresAtMs, cartContents, intentKey, budgetLedger,
}) {
  if (!grant) return Object.freeze({ decision: 'deny', code: 'OUTBOUND_SPEND_DISABLED' });
  if (callerType !== 'direct') return Object.freeze({ decision: 'deny', code: 'SANDBOX_SPEND_FORBIDDEN' });
  if (typeof intentKey !== 'string' || !intentKey) return Object.freeze({ decision: 'deny', code: 'INVALID_INTENT_KEY' });
  const net = parseCaip2Network(accepted.network).caip2, amountStr = atomicAmount(accepted.amount);
  const maxPerCall = BigInt(atomicAmount(grant.maxPerCallAtomic)), maxWindow = BigInt(atomicAmount(grant.maxWindowAtomic));
  const amount = BigInt(amountStr);
  if (!(await verifySpendMandateGrant(grant, grantSignatureHex, ownerPublicKey))) return Object.freeze({ decision: 'deny', code: 'INVALID_GRANT_SIGNATURE' });
  if (!Number.isFinite(quoteExpiresAtMs) || nowMs < Number(grant.issuedAt) || nowMs >= Number(grant.expiresAt) || nowMs >= quoteExpiresAtMs) {
    return Object.freeze({ decision: 'deny', code: 'EXPIRED_GRANT_OR_QUOTE' });
  }
  if (!grant.allowedNetworks?.includes(net) || !grant.allowedAssets?.includes(accepted.asset)) {
    return Object.freeze({ decision: 'deny', code: 'SCOPE_NOT_ALLOWED' });
  }
  if (amount > maxWindow || (grant.maxEscalationAtomic !== undefined && amount > BigInt(atomicAmount(grant.maxEscalationAtomic)))) {
    return Object.freeze({ decision: 'deny', code: 'AMOUNT_EXCEEDS_HARD_CAP' });
  }
  const flow = accepted.extra?.paymentFlow ?? 'authorization';
  const reviewPayload = { intentKey, grantId: grant.grantId, accepted, ...(cartContents ? { cartHash: await canonicalJsonSha256Hex(cartContents) } : {}) };
  if (grant.userCartConfirmationRequired === true || cartContents?.user_cart_confirmation_required === true) {
    return Object.freeze({ decision: 'require_human_review', reason: 'cart_confirmation_required', reviewPayload });
  }
  if (!grant.allowedPayees?.includes(accepted.payTo)) return Object.freeze({ decision: 'require_human_review', reason: 'unlisted_payee', reviewPayload });
  if (flow !== 'authorization' && grant.allowUpfrontFlow !== true) return Object.freeze({ decision: 'require_human_review', reason: 'upfront_flow_requires_review', reviewPayload });
  if (amount > maxPerCall) return Object.freeze({ decision: 'require_human_review', reason: 'exceeds_per_call_cap', reviewPayload });
  if (budgetLedger) {
    const ok = await budgetLedger.reserve({ grantId: grant.grantId, intentKey, amountAtomic: amountStr, maxWindowAtomic: grant.maxWindowAtomic });
    if (ok !== true) return Object.freeze({ decision: 'deny', code: 'WINDOW_BUDGET_EXHAUSTED' });
  }
  return Object.freeze({ decision: 'allow_autonomous', grantId: grant.grantId, delegateKeyId: grant.delegateKeyId });
}
