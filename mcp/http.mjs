// Stateless Streamable HTTP MCP transport (2026-07-28 & 2025-11-25) with DNS-rebinding & Origin guards.
import { createServer } from 'node:http';
import {
  createGatewayMcpServer, hasModernMetadata, hasValidModernMetadata, LEGACY_PROTOCOL_VERSION, MODERN_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
} from './server.mjs';
import {
  formatRpcError, invalidRequest, isAbortError, isPlainObject, MAX_WIRE_BYTES, parseError, RPC_CODES, RpcError, unsupportedProtocolVersion,
} from './schemas.mjs';

export const MCP_HTTP_PATH = '/mcp';
export const MCP_HTTP_MAX_BYTES = MAX_WIRE_BYTES;
export const MCP_HTTP_DEFAULT_TIMEOUT_MS = 30_000;
export const MCP_HTTP_SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
});

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const MCP_BEARER_TOKEN_RE = /^[A-Za-z0-9._~+/=-]{32,512}$/;
export const MCP_BEARER_TOKEN_ENV = 'AGENTIC_GATEWAY_MCP_BEARER_TOKEN';
const BEARER_RE = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i;

// Tier 2 tools act with host credentials, so HTTP callers must authenticate even on loopback: a local proxy or
// tunnel can forward remote callers with a local Host header. `anonymousLoopback` is an explicit development opt-in.
export function resolveMcpHttpAccess(mcpServer, { callerAuth = null, env = globalThis.process?.env, anonymousLoopback = false } = {}) {
  let auth = callerAuth;
  const token = env?.[MCP_BEARER_TOKEN_ENV];
  if (!auth && token !== undefined && token !== '') {
    if (typeof token !== 'string' || !MCP_BEARER_TOKEN_RE.test(token)) {
      throw Object.assign(new Error(`${MCP_BEARER_TOKEN_ENV} must be 32 to 512 bearer-token characters`), { code: 'MCP_BEARER_TOKEN_INVALID' });
    }
    auth = { type: 'bearer', token };
  }
  // A registry that does not state its tier is treated as Tier 2.
  const anonymousTier2 = !auth && mcpServer.toolRegistry?.enableTier2 !== false;
  if (anonymousTier2 && anonymousLoopback !== true) {
    throw Object.assign(
      new Error(`Tier 2 MCP tools over HTTP require caller authentication; set ${MCP_BEARER_TOKEN_ENV} or pass callerAuth`),
      { code: 'MCP_AUTH_REQUIRED' },
    );
  }
  return Object.freeze({ callerAuth: auth, requireLoopbackHost: anonymousTier2 });
}

async function authenticateCaller(headers, callerAuth) {
  if (!callerAuth) return { ok: true };
  // Only an exact true admits a caller; a failing authenticator denies instead of ending the process.
  if (typeof callerAuth === 'function') {
    try { return { ok: await callerAuth(headers) === true }; } catch { return { ok: false }; }
  }
  const auth = headers?.authorization;
  if (typeof auth !== 'string') return { ok: false };
  const match = BEARER_RE.exec(auth.trim());
  if (!match) return { ok: false };
  const expected = callerAuth.token;
  const provided = match[1];
  if (typeof expected !== 'string' || expected.length < 16 || provided.length !== expected.length) return { ok: false };
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0 ? { ok: true } : { ok: false };
}

function extractHostName(hostHeader) {
  if (typeof hostHeader !== 'string' || !hostHeader.trim() || hostHeader.length > 320) return null;
  try { return new URL(`http://${hostHeader.trim()}`).hostname.toLowerCase(); } catch { return null; }
}

export function validateMcpHttpOriginAndHost(headers, { loopbackOnly = false, allowedOrigins = null } = {}) {
  const rawHost = headers?.host ?? '';
  const hostName = extractHostName(rawHost);
  if (!hostName) return { ok: false, status: 400, error: 'invalid_host' };
  if (loopbackOnly && !LOOPBACK_HOSTS.has(hostName)) return { ok: false, status: 403, error: 'forbidden_host' };

  const rawOrigin = headers?.origin;
  if (rawOrigin === undefined) return { ok: true, corsOrigin: null };
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim() || rawOrigin.length > 512) {
    return { ok: false, status: 403, error: 'forbidden_origin' };
  }
  let parsedOrigin;
  try { parsedOrigin = new URL(rawOrigin); } catch { return { ok: false, status: 403, error: 'forbidden_origin' }; }
  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return { ok: false, status: 403, error: 'forbidden_origin' };
  }
  if (Array.isArray(allowedOrigins) && allowedOrigins.length > 0) {
    return allowedOrigins.includes(parsedOrigin.origin)
      ? { ok: true, corsOrigin: parsedOrigin.origin }
      : { ok: false, status: 403, error: 'forbidden_origin' };
  }
  return parsedOrigin.host.toLowerCase() === rawHost.trim().toLowerCase()
    ? { ok: true, corsOrigin: parsedOrigin.origin }
    : { ok: false, status: 403, error: 'forbidden_origin' };
}

function buildCorsHeaders(corsOrigin) {
  if (!corsOrigin) return {};
  return {
    'Access-Control-Allow-Origin': corsOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Method, Mcp-Name',
    'Access-Control-Expose-Headers': 'MCP-Protocol-Version',
    Vary: 'Origin',
  };
}

function resolveResponseMode(acceptHeader) {
  if (typeof acceptHeader !== 'string' || !acceptHeader.trim()) return 'json';
  const lower = acceptHeader.toLowerCase();
  if (lower.includes('application/json') || lower.includes('*/*')) return 'json';
  if (lower.includes('text/event-stream')) return 'sse';
  return null;
}

async function readBoundedBody(request, maxBytes, signal) {
  const declared = request.headers['content-length'];
  if (declared !== undefined && (!/^\d+$/.test(String(declared).trim()) || Number(declared) > maxBytes)) {
    throw Object.assign(new Error(`Request body exceeds ${maxBytes} byte MCP HTTP cap`), { statusCode: 413 });
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    signal?.throwIfAborted?.();
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw Object.assign(new Error(`Request body exceeds ${maxBytes} byte MCP HTTP cap`), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

function sendJson(response, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  response.writeHead(status, { ...MCP_HTTP_SECURITY_HEADERS, ...extraHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(body.byteLength) });
  response.end(body);
}

function isModernMessage(item, headerVersion) {
  return isPlainObject(item) && (hasModernMetadata(item) || item.method === 'server/discover' || headerVersion === MODERN_PROTOCOL_VERSION);
}

const NAME_FIELD = Object.freeze({ 'tools/call': 'name', 'prompts/get': 'name', 'resources/read': 'uri' });
const BASE64_HEADER_RE = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/;

function headerMatches(header, value) {
  if (typeof header !== 'string' || !/^[\t\x20-\x7e]*$/.test(header)) return false;
  const encoded = BASE64_HEADER_RE.exec(header);
  return (encoded ? Buffer.from(encoded[1], 'base64').toString('utf8') : header) === value;
}

// 2026-07-28 mirrors body fields into headers so that intermediaries can route on them. The two must agree.
function modernHeaderError(item, headers, headerVersion) {
  const mismatch = name => new RpcError(RPC_CODES.HEADER_MISMATCH, `Header mismatch: ${name} is missing or does not match the request body`);
  if (!headerVersion) return mismatch('MCP-Protocol-Version');
  const bodyVersion = item.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  if (bodyVersion !== undefined && bodyVersion !== headerVersion) return mismatch('MCP-Protocol-Version');
  if (typeof item.method !== 'string') return null; // The dispatcher reports an invalid envelope.
  if (headers['mcp-method'] !== item.method) return mismatch('Mcp-Method');
  const name = Object.hasOwn(NAME_FIELD, item.method) ? item.params?.[NAME_FIELD[item.method]] : undefined;
  return typeof name === 'string' && !headerMatches(headers['mcp-name'], name) ? mismatch('Mcp-Name') : null;
}

function modernStatus(item, reply) {
  const code = reply?.error?.code;
  if (code === RPC_CODES.METHOD_NOT_FOUND) return 404;
  if ([RPC_CODES.INVALID_REQUEST, RPC_CODES.UNSUPPORTED_PROTOCOL_VERSION].includes(code)) return 400;
  return code === RPC_CODES.INVALID_PARAMS && !hasValidModernMetadata(item) ? 400 : 200;
}

export function createGatewayMcpHttpHandler(mcpServer, options = {}) {
  const server = mcpServer ?? createGatewayMcpServer(options);
  const maxBytes = Number.isSafeInteger(options.maxBytes) && options.maxBytes > 0 ? options.maxBytes : MCP_HTTP_MAX_BYTES;
  const timeoutMs = Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : MCP_HTTP_DEFAULT_TIMEOUT_MS;
  const { callerAuth, requireLoopbackHost } = resolveMcpHttpAccess(server, options);
  const loopbackOnly = Boolean(options.loopbackOnly) || requireLoopbackHost;
  const allowedOrigins = Array.isArray(options.allowedOrigins) ? [...options.allowedOrigins] : null;
  const extraHeaders = options.extraHeaders ?? {};

  return async function handleMcpHttpRequest(request, response) {
    const guard = validateMcpHttpOriginAndHost(request.headers, { loopbackOnly, allowedOrigins });
    if (!guard.ok) { sendJson(response, guard.status, { error: guard.error }, extraHeaders); return; }
    const headersBase = { ...buildCorsHeaders(guard.corsOrigin), ...extraHeaders };

    if (request.method === 'OPTIONS') {
      response.writeHead(204, { ...MCP_HTTP_SECURITY_HEADERS, ...headersBase, Allow: 'POST, OPTIONS', 'Content-Length': '0' });
      response.end();
      return;
    }
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'method_not_allowed' }, { ...headersBase, Allow: 'POST, OPTIONS' });
      return;
    }
    if (callerAuth) {
      const authResult = await authenticateCaller(request.headers, callerAuth);
      if (!authResult.ok) {
        sendJson(response, 401, { error: 'unauthorized' }, { ...headersBase, 'WWW-Authenticate': 'Bearer' });
        return;
      }
    }
    const mode = resolveResponseMode(request.headers.accept);
    if (!mode) { sendJson(response, 406, { error: 'not_acceptable' }, headersBase); return; }
    const contentType = String(request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') { sendJson(response, 415, { error: 'unsupported_media_type' }, headersBase); return; }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new DOMException(`MCP HTTP request timed out after ${timeoutMs}ms`, 'AbortError'));
    }, timeoutMs);
    const onClose = () => {
      if (!response.writableEnded) controller.abort(new DOMException('HTTP client disconnected', 'AbortError'));
    };
    response.once('close', onClose);

    try {
      let rawBody;
      try {
        rawBody = await readBoundedBody(request, maxBytes, controller.signal);
      } catch (err) {
        if (err?.statusCode === 413) {
          sendJson(response, 413, formatRpcError(null, invalidRequest(err.message, { code: 'WIRE_PAYLOAD_TOO_LARGE' })), headersBase);
          return;
        }
        throw err;
      }

      let parsed;
      try { parsed = JSON.parse(rawBody); } catch {
        sendJson(response, 400, formatRpcError(null, parseError('Parse error')), headersBase);
        return;
      }

      const isBatch = Array.isArray(parsed);
      if (isBatch && (parsed.length < 1 || parsed.length > 16)) {
        sendJson(response, 400, formatRpcError(null, invalidRequest('JSON-RPC batch must contain 1..16 messages')), headersBase);
        return;
      }
      if (!isBatch && !isPlainObject(parsed)) {
        sendJson(response, 400, formatRpcError(null, invalidRequest('Invalid Request')), headersBase);
        return;
      }

      const headerVersion = String(request.headers['mcp-protocol-version'] ?? '').trim();
      const items = isBatch ? parsed : [parsed];
      const useModern = items.some(item => isModernMessage(item, headerVersion));

      // A legacy initialize negotiates its version in the body, so only later requests are held to the header.
      if (headerVersion && !SUPPORTED_PROTOCOL_VERSIONS.includes(headerVersion)
        && (useModern || parsed.method !== 'initialize')) {
        sendJson(response, 400, formatRpcError(parsed.id, unsupportedProtocolVersion(headerVersion, SUPPORTED_PROTOCOL_VERSIONS)), headersBase);
        return;
      }
      if (useModern && isBatch) {
        sendJson(response, 400, formatRpcError(null, invalidRequest(`${MODERN_PROTOCOL_VERSION} accepts one message per request`)), headersBase);
        return;
      }
      if (useModern && Object.hasOwn(parsed, 'id')) {
        const headerError = modernHeaderError(parsed, request.headers, headerVersion);
        if (headerError) { sendJson(response, 400, formatRpcError(parsed.id, headerError), headersBase); return; }
      }
      const protocolHeader = useModern ? MODERN_PROTOCOL_VERSION : LEGACY_PROTOCOL_VERSION;

      const replies = [];
      for (const item of items) {
        if (!isPlainObject(item)) {
          replies.push(formatRpcError(null, invalidRequest('Invalid Request')));
          continue;
        }
        const modernItem = isModernMessage(item, headerVersion);
        const reply = await server.handleRequest(item, {
          era: modernItem ? 'modern' : 'legacy',
          allowInitialize: item.method === 'initialize',
          legacyReady: item.method !== 'initialize',
          signal: controller.signal,
        });
        if (reply !== null) replies.push(reply);
      }

      if (replies.length === 0) {
        response.writeHead(202, { ...MCP_HTTP_SECURITY_HEADERS, ...headersBase, 'MCP-Protocol-Version': protocolHeader, 'Content-Length': '0' });
        response.end();
        return;
      }

      const outPayload = isBatch ? replies : replies[0];
      const status = useModern ? modernStatus(parsed, outPayload) : 200;
      if (mode === 'sse') {
        const ssePayload = Buffer.from(`event: message\ndata: ${JSON.stringify(outPayload)}\n\n`, 'utf8');
        response.writeHead(status, { ...MCP_HTTP_SECURITY_HEADERS, ...headersBase, 'MCP-Protocol-Version': protocolHeader, 'Content-Type': 'text/event-stream; charset=utf-8', 'Content-Length': String(ssePayload.byteLength) });
        response.end(ssePayload);
        return;
      }
      sendJson(response, status, outPayload, { ...headersBase, 'MCP-Protocol-Version': protocolHeader });
    } catch (err) {
      if (response.headersSent) { response.destroy(); return; }
      if (isAbortError(err)) {
        const rpcErr = new RpcError(RPC_CODES.INTERNAL_ERROR, `Request timed out after ${timeoutMs}ms`, { code: 'MCP_TIMEOUT' });
        sendJson(response, 504, formatRpcError(null, rpcErr), headersBase);
        return;
      }
      sendJson(response, 500, formatRpcError(null, err), headersBase);
    } finally {
      clearTimeout(timer);
      response.off('close', onClose);
    }
  };
}

export async function createGatewayMcpHttpServer(options = {}) {
  const host = typeof options.host === 'string' && options.host.trim() ? options.host.trim() : '127.0.0.1';
  const port = options.port === undefined ? 0 : Number(options.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Expected an HTTP port from 0 to 65535');
  const loopbackBind = LOOPBACK_HOSTS.has(host.toLowerCase());
  const loopbackOnly = options.loopbackOnly ?? loopbackBind;
  const anonymousLoopback = loopbackBind && options.anonymousLoopback === true;
  const mcpServer = options.mcpServer ?? createGatewayMcpServer(options);
  const mcpHandler = createGatewayMcpHttpHandler(mcpServer, { ...options, loopbackOnly, anonymousLoopback });
  const startedAt = Date.now();

  const httpServer = createServer(async (request, response) => {
    const rawUrl = String(request.url ?? '');
    const qIdx = rawUrl.indexOf('?');
    const pathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
    const hasQuery = qIdx !== -1 && qIdx < rawUrl.length - 1;

    if (pathname === MCP_HTTP_PATH) {
      if (hasQuery) { sendJson(response, 400, { error: 'invalid_query' }); return; }
      await mcpHandler(request, response);
      return;
    }
    if (pathname === '/healthz') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendJson(response, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
        return;
      }
      if (hasQuery) { sendJson(response, 400, { error: 'invalid_query' }); return; }
      const body = Buffer.from(JSON.stringify({
        status: 'ok',
        service: mcpServer.serverInfo.name,
        version: mcpServer.serverInfo.version,
        transport: 'streamable-http',
        endpoint: MCP_HTTP_PATH,
        profile: mcpServer.toolRegistry.profile,
        toolCount: mcpServer.listTools().length,
        uptimeSeconds: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      }), 'utf8');
      response.writeHead(200, {
        ...MCP_HTTP_SECURITY_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(body.byteLength),
      });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }
    sendJson(response, 404, { error: 'not_found', endpoint: MCP_HTTP_PATH });
  });

  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 30_000;

  await new Promise((resolveListen, rejectListen) => {
    httpServer.once('error', rejectListen);
    httpServer.listen(port, host, () => { httpServer.off('error', rejectListen); resolveListen(); });
  });

  const addr = httpServer.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;
  const bracketed = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const origin = `http://${bracketed}:${boundPort}`;
  let closePromise = null;
  const close = () => (closePromise ??= new Promise(resolveClose => {
    httpServer.close(() => resolveClose());
    httpServer.closeIdleConnections?.();
  }));

  return Object.freeze({ server: httpServer, mcpServer, host, port: boundPort, origin, endpoint: `${origin}${MCP_HTTP_PATH}`, close });
}
