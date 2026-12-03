const VERSION = '2026-07-28';
const MAX_BYTES = 480_000;
const CLOUDFLARE_TOOLS = Object.freeze(['whoami', 'docs', 'search', 'execute']);
const SUPABASE_TOOLS = Object.freeze(['list_tables', 'list_extensions', 'list_migrations']);

function requireValue(ok, reason) {
  if (!ok) throw new Error(reason);
}

function fields(value, allowed) {
  requireValue(value && [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
    Object.keys(value).every(key => allowed.includes(key)), 'MCP_UNEXPECTED_FIELDS');
}

function scopeId(value, pattern) {
  return typeof value === 'string' && pattern.test(value) && value.trim() === value;
}

function bindProvider(binding) {
  const {provider, reserve} = binding;
  requireValue(typeof reserve === 'function', 'MCP_RESERVATION_REQUIRED');
  if (provider === 'cloudflare') {
    fields(binding, ['provider', 'accountId', 'reserve']);
    requireValue(scopeId(binding.accountId, /^[0-9a-f]{32}$/), 'MCP_ACCOUNT_REQUIRED');
    return {provider, scope: binding.accountId, endpoint: 'https://mcp.cloudflare.com/mcp',
      tools: CLOUDFLARE_TOOLS, reserve};
  }
  requireValue(provider === 'supabase', 'MCP_UNKNOWN_PROVIDER');
  fields(binding, ['provider', 'projectRef', 'reserve']);
  requireValue(scopeId(binding.projectRef, /^[a-z0-9]{20}$/), 'MCP_PROJECT_REQUIRED');
  const url = new URL('https://mcp.supabase.com/mcp');
  url.search = new URLSearchParams({project_ref: binding.projectRef, read_only: 'true', features: 'database'});
  return {provider, scope: binding.projectRef, endpoint: url.href, tools: SUPABASE_TOOLS, reserve};
}

function toolArguments(binding, tool, args) {
  switch (tool) {
    case 'whoami':
    case 'list_extensions':
    case 'list_migrations':
      fields(args, []);
      return {};
    case 'list_tables': {
      fields(args, ['schemas', 'verbose']);
      const result = {};
      if (Object.hasOwn(args, 'schemas')) {
        requireValue(Array.isArray(args.schemas) && args.schemas.length <= 64, 'MCP_INVALID_SCHEMAS');
        result.schemas = Array.from(args.schemas);
        requireValue(result.schemas.every(name => typeof name === 'string' && name.length > 0 && name.length <= 63),
          'MCP_INVALID_SCHEMAS');
      }
      if (Object.hasOwn(args, 'verbose')) {
        requireValue(typeof args.verbose === 'boolean', 'MCP_INVALID_VERBOSE');
        result.verbose = args.verbose;
      }
      return result;
    }
    case 'docs':
      fields(args, ['query']);
      requireValue(typeof args.query === 'string' && args.query.trim() && args.query.length <= 8192, 'MCP_INVALID_QUERY');
      return {query: args.query};
    case 'search':
    case 'execute': {
      fields(args, tool === 'execute' ? ['code', 'truncate', 'account_id'] : ['code', 'truncate']);
      requireValue(typeof args.code === 'string' && args.code.trim() && args.code.length <= 32_768, 'MCP_INVALID_CODE');
      const result = {code: args.code};
      if (Object.hasOwn(args, 'truncate')) {
        requireValue(typeof args.truncate === 'boolean', 'MCP_INVALID_TRUNCATE');
        result.truncate = args.truncate;
      }
      if (tool === 'execute') {
        requireValue(!Object.hasOwn(args, 'account_id') || args.account_id === binding.scope, 'MCP_SCOPE_CONFLICT');
        result.account_id = binding.scope;
      }
      return result;
    }
    default: throw new Error('MCP_UNSUPPORTED_TOOL');
  }
}

// A notification on the response stream precedes the terminal tool result.
function rpcReply(text, id, stream) {
  const message = JSON.parse(text);
  requireValue(message?.jsonrpc === '2.0', 'MCP_INVALID_RESPONSE');
  if (stream && !Object.hasOwn(message, 'id') && typeof message.method === 'string' &&
      message.method.startsWith('notifications/')) return undefined;
  requireValue(message.id === id && !Object.hasOwn(message, 'method') &&
    Object.hasOwn(message, 'result') !== Object.hasOwn(message, 'error'), 'MCP_RESPONSE_CONFLICT');
  if (Object.hasOwn(message, 'error')) throw new Error('MCP_RPC_ERROR', {cause: message.error});
  const result = message.result;
  if (result?.resultType === 'input_required') {
    requireValue(result.inputRequests && typeof result.inputRequests === 'object' &&
      !Array.isArray(result.inputRequests), 'MCP_INVALID_RESULT');
  } else {
    requireValue(result && (result.resultType === undefined || result.resultType === 'complete') &&
      Array.isArray(result.content), 'MCP_INVALID_RESULT');
  }
  return result;
}

async function readReply(response, id) {
  if (!response.ok) {
    response.body?.cancel().catch(() => {});
    throw Object.assign(new Error('MCP_HTTP_ERROR'), {status: response.status});
  }
  const reader = response.body?.getReader();
  requireValue(reader, 'MCP_MISSING_RESPONSE');
  try {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const stream = type === 'text/event-stream';
    requireValue(stream || type === 'application/json', 'MCP_UNSUPPORTED_RESPONSE');
    const decoder = new TextDecoder('utf-8', {fatal: true});
    let pending = '', bytes = 0, data = [], event = '';
    for (;;) {
      const {done, value} = await reader.read();
      bytes += value?.byteLength ?? 0;
      requireValue(bytes <= MAX_BYTES, 'MCP_RESPONSE_TOO_LARGE');
      pending += done ? decoder.decode() : decoder.decode(value, {stream: true});
      if (stream) {
        let lineEnd;
        while ((lineEnd = pending.search(/[\r\n]/)) !== -1) {
          if (!done && lineEnd === pending.length - 1 && pending[lineEnd] === '\r') break;
          const line = pending.slice(0, lineEnd);
          pending = pending.slice(lineEnd + (pending.startsWith('\r\n', lineEnd) ? 2 : 1));
          if (!line) {
            if (data.length && (!event || event === 'message')) {
              const result = rpcReply(data.join('\n'), id, true);
              if (result !== undefined) return result;
            }
            data = [];
            event = '';
          } else if (line === 'data' || line.startsWith('data:')) {
            data.push(line.slice(5).replace(/^ /, ''));
          } else if (line.startsWith('event:')) {
            event = line.slice(6).replace(/^ /, '');
          }
        }
      }
      if (done) {
        requireValue(!stream, 'MCP_MISSING_RESULT');
        return rpcReply(pending, id, false);
      }
    }
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createHostedMcpGateway(bindings, {fetchImpl = globalThis.fetch} = {}) {
  requireValue(Array.isArray(bindings) && typeof fetchImpl === 'function', 'MCP_INVALID_HOST');
  const routes = new Map();
  for (const config of bindings) {
    const binding = bindProvider(config);
    requireValue(!routes.has(binding.provider), 'MCP_DUPLICATE_PROVIDER');
    routes.set(binding.provider, binding);
  }

  async function callTool(request, {signal} = {}) {
    fields(request, ['provider', 'projectRef', 'tool', 'arguments']);
    const provider = Object.hasOwn(request, 'provider') ? request.provider : 'cloudflare';
    const binding = routes.get(provider);
    requireValue(binding, 'MCP_PROVIDER_UNAVAILABLE');
    if (provider === 'supabase') {
      requireValue(Object.hasOwn(request, 'projectRef') && request.projectRef === binding.scope, 'MCP_PROJECT_MISMATCH');
    } else {
      requireValue(!Object.hasOwn(request, 'projectRef'), 'MCP_SCOPE_CONFLICT');
    }
    const tool = request.tool;
    requireValue(binding.tools.includes(tool), 'MCP_UNSUPPORTED_TOOL');
    const args = toolArguments(binding, tool, Object.hasOwn(request, 'arguments') ? request.arguments : {});
    const {scope, endpoint} = binding;
    const effect = Object.freeze({provider, scope, endpoint, tool, argumentsJson: JSON.stringify(args)});
    signal?.throwIfAborted();
    // Trusted host verifies the credential and provider cap and atomically reserves this exact call.
    const grant = await binding.reserve(effect);
    requireValue(grant?.effect === effect && grant.freeTier === true && grant.providerHardCapUsd === 0 &&
      grant.reservedCalls === 1, 'MCP_ZERO_COST_RESERVATION_REQUIRED');
    const remainingMs = grant.expiresAt - Date.now();
    requireValue(Number.isSafeInteger(grant.expiresAt) && remainingMs > 0, 'MCP_RESERVATION_EXPIRED');
    requireValue(typeof grant.bearerToken === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(grant.bearerToken) &&
      grant.bearerToken.trim() === grant.bearerToken, 'MCP_BEARER_REQUIRED');
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(Math.min(30_000, remainingMs));
    const id = crypto.randomUUID();
    const method = 'tools/call';
    const response = await fetchImpl(endpoint, {
      method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: {Authorization: 'Bearer ' + grant.bearerToken, Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json', 'MCP-Protocol-Version': VERSION, 'Mcp-Method': method, 'Mcp-Name': tool},
      body: JSON.stringify({jsonrpc: '2.0', id, method, params: {name: tool, arguments: args, _meta: {
        'io.modelcontextprotocol/protocolVersion': VERSION,
        'io.modelcontextprotocol/clientInfo': {name: 'agentic-gateway', version: '0.1.0'},
        'io.modelcontextprotocol/clientCapabilities': {},
      }}}),
    });
    return readReply(response, id);
  }
  return Object.freeze({callTool});
}
