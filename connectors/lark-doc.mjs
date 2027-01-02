import { LARK_DATABASE_ORIGIN, LARK_DATABASE_LIMITS, requireLark, plain, keys, text, identifier, json, freeze, requestLarkRead } from './lark-base-database-wire.mjs';
import { createLarkCliFetch, createLarkCliReserve } from './lark-cli.mjs';

export const LARK_DOC_LIMITS = Object.freeze({
  maxBytes: LARK_DATABASE_LIMITS.maxBytes,
  maxContentBytes: 400_000,
  timeoutMs: LARK_DATABASE_LIMITS.timeoutMs,
});

export function createLarkDocClient(binding, { fetchImpl = globalThis.fetch, timeoutMs = LARK_DOC_LIMITS.timeoutMs } = {}) {
  keys(binding, ['sourceId', 'documentId', 'identity', 'principalId', 'reserve']);
  requireLark(identifier(binding.sourceId) && identifier(binding.documentId), 'INVALID_BINDING');
  requireLark(binding.identity === 'user' && text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  requireLark(typeof binding.reserve === 'function' && typeof fetchImpl === 'function', 'HOST_REQUIRED');
  requireLark(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= LARK_DOC_LIMITS.timeoutMs, 'INVALID_TIMEOUT');
  const { sourceId, documentId, identity, principalId, reserve } = binding;
  const source = freeze({ provider: 'lark-doc', sourceId, documentId, identity, principalId });

  async function read(request = {}, { signal } = {}) {
    keys(request, ['refresh']);
    requireLark(request.refresh === undefined || typeof request.refresh === 'boolean', 'INVALID_REQUEST');
    requireLark(!signal?.aborted, 'ABORTED');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const operationSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      const url = new URL(`/open-apis/docx/v1/documents/${encodeURIComponent(documentId)}/raw_content`, LARK_DATABASE_ORIGIN);
      const effect = Object.freeze({ provider: 'lark', sourceId, documentId, identity, principalId,
        operation: 'doc-raw-content', endpoint: url.href, method: 'GET', bodyJson: null });
      const budget = { remaining: LARK_DOC_LIMITS.maxBytes };
      const data = await requestLarkRead(effect, effect => reserve.call(binding, effect), fetchImpl, budget, operationSignal);
      requireLark(plain(data) && plain(data.data) && typeof data.data.content === 'string', 'INVALID_RESULT');
      const content = data.data.content;
      requireLark(new TextEncoder().encode(content).byteLength <= LARK_DOC_LIMITS.maxContentBytes, 'CONTENT_TOO_LARGE');
      const snapshot = { contract: 'doc-content/v1', source, fetchedAt: new Date().toISOString(),
        completeness: 'query-window', transactionallyConsistent: false, documentId, content, losses: [] };
      json(snapshot, LARK_DOC_LIMITS.maxBytes);
      return freeze(snapshot);
    } finally { clearTimeout(timer); controller.abort(); }
  }
  return Object.freeze({ read });
}

export function createLarkDocCliClient(binding, {
  timeoutMs = LARK_DOC_LIMITS.timeoutMs, binary, profile, cwd, env, expiresInMs, cacheMs, now, execFileImpl, authorize,
} = {}) {
  keys(binding, ['sourceId', 'documentId', 'principalId']);
  requireLark(identifier(binding.sourceId) && identifier(binding.documentId), 'INVALID_BINDING');
  requireLark(text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  const cliOptions = { identity: 'user', binary, profile, cwd, env, timeoutMs, execFileImpl };
  return createLarkDocClient({
    ...binding, identity: 'user',
    reserve: createLarkCliReserve({ ...cliOptions, principalId: binding.principalId, expiresInMs, cacheMs, now, authorize }),
  }, { timeoutMs, fetchImpl: createLarkCliFetch(cliOptions) });
}
