// Cloudflare Worker adapter for the shared Gateway router.
import { createGatewayMcpHttpHandler, MCP_HTTP_PATH } from '../mcp/http.mjs';
import { createRateLimiter, edgeRateLimiter } from '../mcp/rate-limit.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { createGatewayHandler, logFailure, MAX_ASSET_BYTES } from './gateway-http.mjs';

const MAX_REQUEST_BYTES = 262_144;
const gatewayByEnv = new WeakMap();
const mcpByEnv = new WeakMap();
// One limiter per isolate, even when the runtime passes a new env object for each request.
const rateLimiter = createRateLimiter();

const PACKAGE_FILES = new Set([
  'references/index.json',
  'references/pin.json',
  'references/browse.json',
  'catalog/index.json',
  'catalog/pin.json',
  'connectors/profiles.json',
  'connectors/moomoo-catalog.json',
  'connectors/moomoo-fields.json',
  'qualification/hyperframes/index.html',
  'qualification/hyperframes/open-studio/index.html',
]);
const PRESET_BODY_PATH = /^catalog\/bodies\/[a-f0-9]{64}\.txt$/u;
const ROUTE_ASSET_PATHS = new Set([
  '/reference-view.css',
  '/reference-view.mjs',
  '/resolver.mjs',
  '/vendor/agentic-base/record-links.mjs',
  '/transfer/browser-files.mjs',
  '/transfer/record-export.mjs',
  '/connectors/web-app-manifest.mjs',
  '/connectors/web-app-capabilities.mjs',
  '/shared/base.css',
  '/shared/base.js',
  '/shared/annotation-targets.js',
]);

function assetKeyForLabel(label) {
  if (label === 'package.json') return '__gateway-runtime/package.json';
  if (label === '/presets/index.json') return '__gateway-runtime/catalog/index.json';
  if (label === '/presets/pin.json') return '__gateway-runtime/catalog/pin.json';
  const bodyMatch = /^\/presets\/bodies\/([a-f0-9]{64})\.txt$/u.exec(label);
  if (bodyMatch) return `__gateway-runtime/catalog/bodies/${bodyMatch[1]}.txt`;
  if (label.startsWith('/references/')) return label.slice(1);
  if (ROUTE_ASSET_PATHS.has(label)) return label.slice(1);
  throw new Error('Worker asset path is not allowlisted');
}

async function readAsset(env, key, bound = MAX_ASSET_BYTES - 1) {
  if (!env?.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    throw new Error('Cloudflare ASSETS binding is unavailable');
  }
  const response = await env.ASSETS.fetch(new Request(`https://gateway-assets.localhost/${key}`));
  if (!response.ok) throw new Error(`Gateway asset is unavailable (${response.status})`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > bound) throw new RangeError('Gateway asset exceeds the byte budget');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function createPackageReader(env) {
  return async relativePath => {
    if (typeof relativePath !== 'string' || relativePath.startsWith('/') || relativePath.includes('..')) {
      throw new Error('Worker package path is not allowlisted');
    }
    if (!PACKAGE_FILES.has(relativePath) && !PRESET_BODY_PATH.test(relativePath)) {
      throw new Error('Worker package path is not allowlisted');
    }
    const bytes = await readAsset(env, relativePath.startsWith('references/') ? relativePath : `__gateway-runtime/${relativePath}`);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  };
}

function createReadOnlyEnv(env) {
  return new Proxy(env, {
    get(target, property, receiver) {
      if (property === 'AGENTIC_GATEWAY_OWNERS_DIR') return undefined;
      return Reflect.get(target, property, receiver);
    },
  });
}

function mcpOptionsFor(env) {
  return {
    env: createReadOnlyEnv(env),
    ownersDir: null,
    omitUnavailableTools: true,
    rateLimitClient: 'cf-connecting-ip',
    rateLimiter: edgeRateLimiter(env.GATEWAY_BURST, rateLimiter),
    readPackageText: createPackageReader(env),
    packagedSkills: typeof __GATEWAY_GUIDE__ === 'undefined' ? undefined : {
      manifest: __GATEWAY_GUIDE__,
      read: (path, size) => readAsset(env, '__gateway-runtime/' + path, size),
    },
  };
}

function requireEnv(env) {
  if (!env || typeof env !== 'object') throw new TypeError('Cloudflare Worker env is required');
}

// Workers Free allows 10 ms of CPU per request, so a tool request must not wait for the web pages to be prepared.
function getMcpHandler(env) {
  requireEnv(env);
  let handler = mcpByEnv.get(env);
  if (!handler) {
    const options = mcpOptionsFor(env);
    handler = createGatewayMcpHttpHandler(createGatewayMcpServer(options), { logFailure, ...options });
    mcpByEnv.set(env, handler);
  }
  return handler;
}

async function getGateway(env) {
  requireEnv(env);
  let pending = gatewayByEnv.get(env);
  if (!pending) {
    const readAssetByLabel = label => readAsset(env, assetKeyForLabel(label));
    const tag = env.CF_VERSION_METADATA?.tag;
    pending = createGatewayHandler({
      assetReader: readAssetByLabel,
      // Deployment tags each version with its commit SHA.
      revision: typeof tag === 'string' && /^[a-f0-9]{40}$/u.test(tag) ? tag : null,
      mcpOptions: mcpOptionsFor(env),
    });
    gatewayByEnv.set(env, pending);
    void pending.catch(() => gatewayByEnv.delete(env));
  }
  return pending;
}

async function readRequestBody(request) {
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/u.test(declared.trim()) || Number(declared) > MAX_REQUEST_BYTES)) {
    throw Object.assign(new Error('request_too_large'), { status: 413 });
  }
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw Object.assign(new Error('request_too_large'), { status: 413 });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = Buffer.alloc(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function createNodeRequest(request, body) {
  const listeners = new Map();
  const headers = Object.fromEntries(request.headers.entries());
  const { host, pathname, search } = new URL(request.url);
  headers.host ??= host;
  let bodyStarted = false;
  let destroyed = false;

  function emit(name, value) {
    for (const listener of listeners.get(name) ?? []) listener(value);
  }

  const adapted = {
    method: request.method,
    // The shared router takes the path form that Node supplies, not an absolute URL.
    url: pathname + search,
    headers,
    on(name, listener) {
      const group = listeners.get(name) ?? new Set();
      group.add(listener);
      listeners.set(name, group);
      return adapted;
    },
    once(name, listener) {
      let wrapped;
      wrapped = value => {
        listeners.get(name)?.delete(wrapped);
        listener(value);
      };
      return adapted.on(name, wrapped);
    },
    destroy() {
      destroyed = true;
      emit('aborted');
    },
    startBody() {
      if (bodyStarted) return;
      bodyStarted = true;
      queueMicrotask(() => {
        if (destroyed) return;
        if (body.byteLength) emit('data', body);
        emit('end');
      });
    },
    async *[Symbol.asyncIterator]() {
      if (body.byteLength) yield body;
    },
  };
  return adapted;
}

function createNodeResponse() {
  const listeners = new Map();
  let resolveResponse;
  let rejectResponse;
  const result = new Promise((resolve, reject) => {
    resolveResponse = resolve;
    rejectResponse = reject;
  });
  const adapted = {
    headersSent: false,
    writableEnded: false,
    statusCode: 200,
    headers: new Headers(),
    writeHead(status, headers = {}) {
      adapted.statusCode = status;
      adapted.headers = new Headers(headers);
      adapted.headersSent = true;
      return adapted;
    },
    once(name, listener) {
      const group = listeners.get(name) ?? new Set();
      group.add(listener);
      listeners.set(name, group);
      return adapted;
    },
    off(name, listener) {
      listeners.get(name)?.delete(listener);
      return adapted;
    },
    end(payload) {
      if (adapted.writableEnded) return adapted;
      adapted.writableEnded = true;
      const body = [204, 205, 304].includes(adapted.statusCode) || payload === undefined
        ? null
        : payload instanceof Uint8Array ? payload : String(payload);
      resolveResponse(new Response(body, { status: adapted.statusCode, headers: adapted.headers }));
      queueMicrotask(() => {
        for (const listener of listeners.get('close') ?? []) listener();
      });
      return adapted;
    },
    destroy() {
      if (adapted.writableEnded) return;
      adapted.writableEnded = true;
      rejectResponse(new Error('Gateway response was destroyed'));
    },
    toResponse: () => result,
  };
  return adapted;
}

function requestError(error) {
  const status = error?.status === 413 ? 413 : 400;
  return jsonError(status, status === 413 ? 'request_too_large' : 'invalid_request');
}

function jsonError(status, error) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

// A refused configuration (for example Tier 2 without caller authentication) answers plainly instead of crashing.
function unavailable(error) {
  logFailure('gateway_unavailable', { code: typeof error?.code === 'string' ? error.code : 'GATEWAY_START_FAILED' });
  return jsonError(503, 'gateway_unavailable');
}

export default {
  async fetch(request, env) {
    let body;
    try {
      body = await readRequestBody(request);
    } catch (error) {
      return requestError(error);
    }
    const { pathname, search } = new URL(request.url);
    let handler;
    try {
      // Only the exact prebuilt public paths may bypass dynamic initialization.
      // Worker-first routing protects the package namespace, including encoded aliases.
      const route = typeof __GATEWAY_ROUTES__ === 'undefined' ? null : __GATEWAY_ROUTES__[pathname];
      if (route && (request.method === 'GET' || request.method === 'HEAD')) {
        if (search && !route.allowQuery) return jsonError(400, 'invalid_query');
        const asset = await env.ASSETS.fetch(new Request('https://gateway-assets.localhost' + pathname,
          { method: request.method, redirect: 'manual' }));
        if (asset.status !== 200) throw Error('Public asset unavailable');
        return new Response(request.method === 'HEAD' ? null : asset.body, { headers: route.headers });
      }
      handler = pathname === MCP_HTTP_PATH && !search ? getMcpHandler(env) : (await getGateway(env)).handler;
    } catch (error) {
      return unavailable(error);
    }
    const nodeRequest = createNodeRequest(request, body);
    const nodeResponse = createNodeResponse();
    const handling = handler(nodeRequest, nodeResponse);
    nodeRequest.startBody();
    try {
      await handling;
    } catch (error) {
      logFailure('gateway_http_error', { code: typeof error?.code === 'string' ? error.code.slice(0, 64) : 'Error' });
      return jsonError(500, 'internal_error');
    }
    return nodeResponse.toResponse();
  },
};
