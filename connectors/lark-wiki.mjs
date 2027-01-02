import { LARK_DATABASE_ORIGIN, LARK_DATABASE_LIMITS, requireLark, plain, keys, text, identifier, json, freeze, requestLarkRead } from './lark-base-database-wire.mjs';
import { createLarkCliFetch, createLarkCliReserve } from './lark-cli.mjs';

export const LARK_WIKI_LIMITS = Object.freeze({
  maxBytes: LARK_DATABASE_LIMITS.maxBytes,
  maxContentBytes: 400_000,
  timeoutMs: LARK_DATABASE_LIMITS.timeoutMs,
});

const SUPPORTED_OBJ_TYPES = new Set(['docx', 'doc', 'sheet', 'bitable']);

export function createLarkWikiClient(binding, { fetchImpl = globalThis.fetch, timeoutMs = LARK_WIKI_LIMITS.timeoutMs } = {}) {
  keys(binding, ['sourceId', 'spaceId', 'nodeToken', 'identity', 'principalId', 'reserve']);
  requireLark(identifier(binding.sourceId) && identifier(binding.spaceId) && identifier(binding.nodeToken), 'INVALID_BINDING');
  requireLark(binding.identity === 'user' && text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  requireLark(typeof binding.reserve === 'function' && typeof fetchImpl === 'function', 'HOST_REQUIRED');
  requireLark(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= LARK_WIKI_LIMITS.timeoutMs, 'INVALID_TIMEOUT');
  const { sourceId, spaceId, nodeToken, identity, principalId, reserve } = binding;
  const source = freeze({ provider: 'lark-wiki', sourceId, spaceId, nodeToken, identity, principalId });

  async function read(request = {}, { signal } = {}) {
    keys(request, ['refresh']);
    requireLark(request.refresh === undefined || typeof request.refresh === 'boolean', 'INVALID_REQUEST');
    requireLark(!signal?.aborted, 'ABORTED');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const operationSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      const nodeUrl = new URL(`/open-apis/wiki/v2/spaces/${encodeURIComponent(spaceId)}/nodes/${encodeURIComponent(nodeToken)}`, LARK_DATABASE_ORIGIN);
      const nodeEffect = Object.freeze({ provider: 'lark', sourceId, spaceId, nodeToken, identity, principalId,
        operation: 'wiki-node', endpoint: nodeUrl.href, method: 'GET', bodyJson: null });
      const budget = { remaining: LARK_WIKI_LIMITS.maxBytes };
      const nodeData = await requestLarkRead(nodeEffect, effect => reserve.call(binding, effect), fetchImpl, budget, operationSignal);
      requireLark(plain(nodeData) && plain(nodeData.data) && plain(nodeData.data.node), 'INVALID_NODE');
      const node = nodeData.data.node;
      requireLark(identifier(node.obj_token) && typeof node.obj_type === 'string' && SUPPORTED_OBJ_TYPES.has(node.obj_type), 'UNSUPPORTED_NODE_TYPE');
      const title = typeof node.title === 'string' ? node.title : '';
      requireLark(title.length <= 1_024, 'TITLE_TOO_LARGE');
      let content = '';
      if (node.obj_type === 'docx' || node.obj_type === 'doc') {
        const contentUrl = new URL(`/open-apis/docx/v1/documents/${encodeURIComponent(node.obj_token)}/raw_content`, LARK_DATABASE_ORIGIN);
        const contentEffect = Object.freeze({ provider: 'lark', sourceId, documentId: node.obj_token, identity, principalId,
          operation: 'doc-raw-content', endpoint: contentUrl.href, method: 'GET', bodyJson: null });
        const contentData = await requestLarkRead(contentEffect, effect => reserve.call(binding, effect), fetchImpl, budget, operationSignal);
        requireLark(plain(contentData) && plain(contentData.data) && typeof contentData.data.content === 'string', 'INVALID_RESULT');
        content = contentData.data.content;
      }
      requireLark(new TextEncoder().encode(content).byteLength <= LARK_WIKI_LIMITS.maxContentBytes, 'CONTENT_TOO_LARGE');
      const snapshot = { contract: 'wiki-node/v1', source, fetchedAt: new Date().toISOString(),
        completeness: 'query-window', transactionallyConsistent: false,
        spaceId, nodeToken, objType: node.obj_type, objToken: node.obj_token, title, content, losses: [] };
      json(snapshot, LARK_WIKI_LIMITS.maxBytes);
      return freeze(snapshot);
    } finally { clearTimeout(timer); controller.abort(); }
  }
  return Object.freeze({ read });
}

export function createLarkWikiCliClient(binding, {
  timeoutMs = LARK_WIKI_LIMITS.timeoutMs, binary, profile, cwd, env, expiresInMs, cacheMs, now, execFileImpl, authorize,
} = {}) {
  keys(binding, ['sourceId', 'spaceId', 'nodeToken', 'principalId']);
  requireLark(identifier(binding.sourceId) && identifier(binding.spaceId) && identifier(binding.nodeToken), 'INVALID_BINDING');
  requireLark(text(binding.principalId, 256) && binding.principalId.trim().length > 0
    && !['__proto__', 'constructor', 'prototype'].includes(binding.principalId.trim()) && !/[\uD800-\uDFFF]/u.test(binding.principalId), 'IDENTITY_REQUIRED');
  const cliOptions = { identity: 'user', binary, profile, cwd, env, timeoutMs, execFileImpl };
  return createLarkWikiClient({
    ...binding, identity: 'user',
    reserve: createLarkCliReserve({ ...cliOptions, principalId: binding.principalId, expiresInMs, cacheMs, now, authorize }),
  }, { timeoutMs, fetchImpl: createLarkCliFetch(cliOptions) });
}
