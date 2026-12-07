export const READONLY_MCP_LIMITS = Object.freeze({ maxBytes: 480_000, maxRequestBytes: 16_000, maxRequests: 24, timeoutMs: 30_000 });
const endpoints = Object.freeze({ notion: 'https://mcp.notion.com/mcp', airtable: 'https://mcp.airtable.com/mcp' });
const versions = ['2026-07-28', '2025-06-18'];
const clientInfo = Object.freeze({ name: 'agentic-gateway', version: '0.1.0' });
const forbidden = new Set(['__proto__', 'prototype', 'constructor', 'toJSON']);
const encoder = new TextEncoder();
const brands = new WeakMap();

class ReadonlyMcpError extends Error {
  constructor(code) {
    super(`READONLY_MCP_${code}`);
    this.code = this.message;
    brands.set(this, code);
  }
}
function requireValue(value, code) { if (!value) throw new ReadonlyMcpError(code); }
function redacted(error, fallback = 'REQUEST_FAILED') { return new ReadonlyMcpError(brands.get(error) ?? fallback); }
function plain(value) {
  return value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
function text(value, max = 512) { return typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value); }
function header(value, max = 16_384) { return typeof value === 'string' && value.length <= max && /^[\x21-\x7e]+$/u.test(value); }
function fields(value, allowed) {
  requireValue(plain(value), 'INVALID_INPUT');
  const out = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    requireValue(allowed.includes(key) && descriptor && Object.hasOwn(descriptor, 'value'), 'INVALID_INPUT');
    out[key] = descriptor.value;
  }
  return out;
}

// Only data descriptors are traversed: never invoke getters, iterators or toJSON.
function cloneData(value, limit = READONLY_MCP_LIMITS.maxBytes) {
  const seen = new Set();
  let nodes = 0, units = 0;
  const charge = size => { units += size; requireValue(units <= limit, 'INVALID_JSON'); };
  function copy(item, depth) {
    requireValue(++nodes <= limit && depth <= 64, 'INVALID_JSON');
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'string') { charge(item.length); return item; }
    if (typeof item === 'number') { requireValue(Number.isFinite(item), 'INVALID_JSON'); return item; }
    const array = Array.isArray(item);
    requireValue(array ? Object.getPrototypeOf(item) === Array.prototype : plain(item), 'INVALID_JSON');
    requireValue(!seen.has(item), 'INVALID_JSON');
    seen.add(item);
    const descriptors = Object.getOwnPropertyDescriptors(item);
    const length = array ? descriptors.length.value : 0;
    requireValue(!array || length <= limit, 'INVALID_JSON');
    const out = array ? [] : {};
    let count = 0;
    for (const key of Reflect.ownKeys(descriptors)) {
      if (array && key === 'length') continue;
      const descriptor = descriptors[key];
      requireValue(typeof key === 'string' && !forbidden.has(key) && descriptor.enumerable && Object.hasOwn(descriptor, 'value'), 'INVALID_JSON');
      requireValue(!array || (/^(0|[1-9]\d*)$/u.test(key) && Number(key) < length), 'INVALID_JSON');
      if (!array) charge(key.length);
      out[key] = copy(descriptor.value, depth + 1);
      count++;
    }
    for (const key in item) requireValue(Object.hasOwn(item, key), 'INVALID_JSON');
    requireValue(!array || count === length, 'INVALID_JSON');
    seen.delete(item);
    return out;
  }
  return copy(value, 0);
}

function requestBody(rpcMethod, params, id) {
  const body = JSON.stringify({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method: rpcMethod,
    ...(params === undefined ? {} : { params }) });
  requireValue(encoder.encode(body).byteLength <= READONLY_MCP_LIMITS.maxRequestBytes, 'REQUEST_TOO_LARGE');
  return body;
}

function scope(deadline, deadlineCode, parent) {
  const controller = new AbortController();
  const stop = code => { if (!controller.signal.aborted) controller.abort(new ReadonlyMcpError(code)); };
  const abort = () => stop(brands.get(parent.reason) ?? 'ABORTED');
  const timer = setTimeout(() => stop(deadlineCode), Math.max(0, deadline - Date.now()));
  if (parent) {
    parent.addEventListener('abort', abort, { once: true });
    if (parent.aborted) abort();
  }
  return {
    signal: controller.signal,
    check() {
      if (Date.now() >= deadline) stop(deadlineCode);
      if (controller.signal.aborted) throw redacted(controller.signal.reason, 'ABORTED');
    },
    close() {
      clearTimeout(timer);
      parent?.removeEventListener('abort', abort);
      stop('CLOSED');
    },
  };
}

// Remove the listener on abort as well as settlement, even if work never settles.
function bounded(promise, guard) {
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => { guard.signal.removeEventListener('abort', abort); callback(value); };
    const abort = () => finish(reject, redacted(guard.signal.reason, 'ABORTED'));
    Promise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
    guard.signal.addEventListener('abort', abort, { once: true });
    try { guard.check(); } catch (error) { finish(reject, error); }
  });
}
function cancel(body) {
  try { Promise.resolve(body?.cancel()).catch(() => {}); } catch { /* Cancellation cannot extend a deadline. */ }
}

function rpcReply(body, id, stream) {
  const message = cloneData(JSON.parse(body));
  requireValue(plain(message) && message.jsonrpc === '2.0', 'INVALID_RESPONSE');
  if (stream && !Object.hasOwn(message, 'id') && typeof message.method === 'string' && message.method.startsWith('notifications/')) {
    requireValue(!Object.hasOwn(message, 'result') && !Object.hasOwn(message, 'error') &&
      (!Object.hasOwn(message, 'params') || plain(message.params)), 'INVALID_RESPONSE');
    return undefined;
  }
  requireValue(Object.hasOwn(message, 'id') && message.id === id && !Object.hasOwn(message, 'method') &&
    Object.hasOwn(message, 'result') !== Object.hasOwn(message, 'error'), 'RESPONSE_CONFLICT');
  requireValue(!Object.hasOwn(message, 'error'), 'RPC_ERROR');
  requireValue(plain(message.result), 'INVALID_RESULT');
  return message.result;
}
function parseReply(body, id, stream) {
  if (!stream) return rpcReply(body, id, false);
  let data = [], event = '', result;
  function dispatch() {
    if (data.length) {
      requireValue(!event || event === 'message', 'INVALID_RESPONSE');
      const next = rpcReply(data.join('\n'), id, true);
      if (next !== undefined) { requireValue(result === undefined, 'DUPLICATE_RESPONSE'); result = next; }
    }
    data = []; event = '';
  }
  // Decode the bounded stream before splitting, including CRLF split across chunks.
  for (const line of body.split(/\r\n|\r|\n/u)) {
    if (!line) dispatch();
    else if (line === 'data' || line.startsWith('data:')) data.push(line.slice(5).replace(/^ /u, ''));
    else if (line.startsWith('event:')) event = line.slice(6).replace(/^ /u, '');
  }
  requireValue(data.length === 0 && result !== undefined, 'MISSING_RESULT');
  return result;
}
function toolResult(result) {
  requireValue((!Object.hasOwn(result, 'resultType') || result.resultType === 'complete') && Array.isArray(result.content), 'INVALID_RESULT');
  requireValue(!Object.hasOwn(result, 'isError') || typeof result.isError === 'boolean', 'INVALID_RESULT');
  requireValue(result.isError !== true, 'PROVIDER_ERROR');
  requireValue(!Object.hasOwn(result, 'structuredContent') || plain(result.structuredContent), 'INVALID_RESULT');
  for (const item of result.content) {
    requireValue(plain(item), 'INVALID_CONTENT');
    let valid = false;
    if (item.type === 'text') valid = typeof item.text === 'string';
    if (item.type === 'image' || item.type === 'audio') valid = typeof item.data === 'string' && text(item.mimeType);
    if (item.type === 'resource_link') valid = text(item.uri, READONLY_MCP_LIMITS.maxBytes) && text(item.name);
    if (item.type === 'resource') valid = plain(item.resource) && text(item.resource.uri, READONLY_MCP_LIMITS.maxBytes) &&
      (Object.hasOwn(item.resource, 'text') !== Object.hasOwn(item.resource, 'blob')) &&
      typeof (Object.hasOwn(item.resource, 'text') ? item.resource.text : item.resource.blob) === 'string' &&
      (!Object.hasOwn(item.resource, 'mimeType') || text(item.resource.mimeType));
    requireValue(valid, 'INVALID_CONTENT');
  }
  return result;
}

export function createReadonlyMcpSession(binding, options = {}) {
  let config, fetchImpl, timeoutMs, tools, reserve;
  try {
    config = fields(binding, ['provider', 'endpoint', 'sourceId', 'principalId', 'reserve', 'tools', 'protocolVersion']);
    const opts = fields(options, ['fetchImpl', 'timeoutMs']);
    fetchImpl = opts.fetchImpl === undefined ? globalThis.fetch : opts.fetchImpl;
    timeoutMs = opts.timeoutMs === undefined ? READONLY_MCP_LIMITS.timeoutMs : opts.timeoutMs;
    requireValue(Object.hasOwn(endpoints, config.provider) && config.endpoint === endpoints[config.provider], 'INVALID_ENDPOINT');
    requireValue(versions.includes(config.protocolVersion) && text(config.sourceId) && text(config.principalId), 'INVALID_BINDING');
    requireValue(typeof config.reserve === 'function' && typeof fetchImpl === 'function', 'INVALID_HOST');
    requireValue(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= READONLY_MCP_LIMITS.timeoutMs, 'INVALID_TIMEOUT');
    const allowlist = cloneData(config.tools, READONLY_MCP_LIMITS.maxRequestBytes);
    requireValue(Array.isArray(allowlist) && allowlist.every(tool => header(tool, 128)), 'INVALID_TOOLS');
    tools = new Set(allowlist);
    reserve = config.reserve;
  } catch (error) { throw redacted(error, 'INVALID_INPUT'); }
  const { provider, endpoint, sourceId, principalId, protocolVersion } = config;
  let active = false;

  async function run(operation, runOptions = {}) {
    let state;
    try {
      const { signal } = fields(runOptions, ['signal']);
      requireValue(typeof operation === 'function' && (signal === undefined || signal instanceof AbortSignal), 'INVALID_INPUT');
      requireValue(!active, 'CONCURRENT_RUN');
      const deadline = Date.now() + timeoutMs;
      state = { guard: scope(deadline, 'TIMEOUT', signal), closed: false, remaining: READONLY_MCP_LIMITS.maxBytes,
        requests: 0, cancelers: new Set(), sessionId: null, initialization: null };
      active = true;
      const check = () => { requireValue(!state.closed, 'CLOSED'); state.guard.check(); };

      async function request(rpcMethod, tool, params, id = rpcMethod === 'notifications/initialized' ? undefined : crypto.randomUUID()) {
        let response, reader, requestGuard;
        const cleanup = () => {
          cancel(reader ?? response?.body);
          try { reader?.releaseLock(); } catch { /* Uncooperative readers cannot hold the run open. */ }
        };
        try {
          check();
          const notification = rpcMethod === 'notifications/initialized';
          const bodyJson = requestBody(rpcMethod, params, id);
          requireValue(state.requests < READONLY_MCP_LIMITS.maxRequests, 'REQUEST_LIMIT');
          state.requests++;
          const effect = Object.freeze({ provider, sourceId, principalId, endpoint, method: 'POST', protocolVersion, rpcMethod, tool, bodyJson });
          // This is an exact-effect hook, not independent proof of the host's atomic $0 reservation.
          const grant = await bounded(Promise.resolve().then(() => { check(); return reserve.call(binding, effect); }), state.guard);
          check();
          const permit = fields(grant, ['effect', 'freeTier', 'providerHardCapUsd', 'reservedCalls', 'expiresAt', 'bearerToken']);
          requireValue(permit.effect === effect && permit.freeTier === true && permit.providerHardCapUsd === 0 && permit.reservedCalls === 1, 'ZERO_COST_RESERVATION_REQUIRED');
          requireValue(Number.isSafeInteger(permit.expiresAt) && permit.expiresAt > Date.now(), 'RESERVATION_EXPIRED');
          requireValue(header(permit.bearerToken), 'CREDENTIAL_REQUIRED');
          requestGuard = scope(Math.min(deadline, permit.expiresAt), permit.expiresAt < deadline ? 'RESERVATION_EXPIRED' : 'TIMEOUT', state.guard.signal);
          const headers = { Authorization: `Bearer ${permit.bearerToken}`, Accept: 'application/json, text/event-stream',
            'Content-Type': 'application/json', 'MCP-Protocol-Version': protocolVersion, 'Mcp-Method': rpcMethod,
            ...(tool === null ? {} : { 'Mcp-Name': tool }), ...(state.sessionId === null ? {} : { 'Mcp-Session-Id': state.sessionId }) };
          const fetching = Promise.resolve().then(() => {
            requestGuard.check();
            return fetchImpl(endpoint, { method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
              referrerPolicy: 'no-referrer', signal: requestGuard.signal, headers, body: bodyJson });
          });
          try { response = await bounded(fetching, requestGuard); }
          catch (error) { fetching.then(late => cancel(late?.body)).catch(() => {}); throw error; }
          state.cancelers.add(cleanup);
          requestGuard.check();
          requireValue(response?.ok && !response.redirected && (!response.url || response.url === endpoint) && response.status === (notification ? 202 : 200), 'HTTP_ERROR');
          const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
          requireValue(notification || type === 'application/json' || type === 'text/event-stream', 'INVALID_RESPONSE');
          const length = response.headers.get('content-length');
          requireValue(length === null || (/^\d+$/u.test(length) && Number(length) <= state.remaining), 'RESPONSE_TOO_LARGE');
          const returnedVersion = response.headers.get('MCP-Protocol-Version');
          requireValue(returnedVersion === null || returnedVersion === protocolVersion, 'PROTOCOL_MISMATCH');
          reader = response.body?.getReader();
          requireValue(notification || reader, 'MISSING_RESULT');
          let body = '';
          const decoder = new TextDecoder('utf-8', { fatal: true });
          while (reader) {
            requestGuard.check();
            const { done, value } = await bounded(reader.read(), requestGuard);
            requestGuard.check();
            if (value !== undefined) {
              requireValue(value instanceof Uint8Array, 'INVALID_RESPONSE');
              state.remaining -= value.byteLength;
              requireValue(state.remaining >= 0, 'RESPONSE_TOO_LARGE');
              body += decoder.decode(value, { stream: true });
            }
            if (done) { body += decoder.decode(); break; }
          }
          requestGuard.check();
          if (notification) { requireValue(body.trim() === '', 'INVALID_RESPONSE'); return; }
          const result = parseReply(body, id, type === 'text/event-stream');
          requestGuard.check();
          if (rpcMethod === 'initialize') {
            requireValue(result.protocolVersion === protocolVersion && plain(result.capabilities) && plain(result.serverInfo) &&
              text(result.serverInfo.name) && text(result.serverInfo.version), 'PROTOCOL_MISMATCH');
            const sessionId = response.headers.get('Mcp-Session-Id');
            requireValue(sessionId === null || header(sessionId), 'INVALID_SESSION');
            state.sessionId = sessionId;
            return;
          }
          const validated = toolResult(result);
          requestGuard.check();
          return validated;
        } catch (error) { throw redacted(error); }
        finally { cleanup(); state.cancelers.delete(cleanup); requestGuard?.close(); }
      }

      const callTool = (tool, args) => {
        const task = (async () => {
          try {
            check();
            requireValue(typeof tool === 'string' && tools.has(tool), 'UNSUPPORTED_TOOL');
            const admitted = cloneData(args, READONLY_MCP_LIMITS.maxRequestBytes);
            requireValue(plain(admitted), 'INVALID_ARGUMENTS');
            const params = { name: tool, arguments: admitted };
            if (protocolVersion === '2026-07-28') params._meta = {
              'io.modelcontextprotocol/protocolVersion': protocolVersion,
              'io.modelcontextprotocol/clientInfo': clientInfo,
              'io.modelcontextprotocol/clientCapabilities': {},
            };
            const id = crypto.randomUUID();
            requestBody('tools/call', params, id); // Admit the entire tool request before legacy initialization.
            if (protocolVersion === '2025-06-18') {
              state.initialization ??= (async () => {
                await request('initialize', null, { protocolVersion, capabilities: {}, clientInfo });
                await request('notifications/initialized', null);
              })();
              await state.initialization;
            }
            check();
            return await request('tools/call', tool, params, id);
          } catch (error) { throw redacted(error, 'INVALID_INPUT'); }
        })();
        // A caller abandoning work is still bounded and cleaned up when run closes.
        task.catch(() => {});
        return task;
      };
      check();
      const value = await bounded(Promise.resolve().then(() => { check(); return operation(callTool); }), state.guard);
      check();
      return value;
    } catch (error) { throw redacted(error, 'OPERATION_FAILED'); }
    finally {
      if (state) {
        state.closed = true;
        state.guard.close();
        for (const cleanup of state.cancelers) cleanup();
        state.cancelers.clear();
        state.sessionId = null;
        state.initialization = null;
        active = false;
      }
    }
  }
  return Object.freeze({ run });
}
