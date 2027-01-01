import {
  admitGoogleMapsMcpTool, GOOGLE_MAPS_MCP_ENDPOINT, GOOGLE_MAPS_MCP_OAUTH_SCOPE,
  GOOGLE_MAPS_MCP_PROVIDER, GOOGLE_MAPS_MCP_SERVICE, googleMapsMcpTools, validateGoogleMapsProjectId,
} from './google-maps-mcp.mjs';
import {
  TIKTOK_ADS_PROVIDER, tiktokAdsTools, admitTiktokAdsTool, callTiktokAdsReadonly,
} from './tiktok-ads.mjs';
import {
  TIKTOK_ADLIB_PROVIDER, tiktokAdlibTools, describeTiktokAdlibTool, callTiktokAdlibReadonly,
} from './tiktok-adlib.mjs';
import {
  TIKTOK_ASSET_PROVIDER, tiktokAssetTools, describeTiktokAssetTool, buildTiktokAssetRequest, callTiktokAssetReadonly,
} from './tiktok-asset.mjs';

import { cloudflareReadTools } from '../provider-profiles.mjs';

const VERSION = '2026-07-28';
const MAX_BYTES = 480_000;
const CLOUDFLARE_TOOLS = Object.freeze([...cloudflareReadTools, 'execute']);
const BYTEPLUS_SUPABASE_TOOLS = Object.freeze(['list_tables', 'list_extensions', 'list_migrations']);
const BYTEPLUS_SUPABASE_ENDPOINT = 'https://mcp.supabase.bytepluses.com/mcp';
const BYTEPLUS_REGION_PATTERN = /^[a-z]{2}-[a-z]+-\d+$/;
const BYTEPLUS_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9._~+/-]+=*$/;
const API_KEY_PATTERN = /^[A-Za-z0-9._-]{8,256}$/;
// Self-hosted MCP servers (e.g. a Supabase Edge Function MCP) bind to an arbitrary
// HTTPS endpoint. The host operator pins the exact tool allowlist in the binding;
// no vendor-specific scope injection is performed — caller credentials carry identity.
const SELF_HOSTED_ENDPOINT_MAX = 2048;
const SELF_HOSTED_TOOL_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,127}$/;
const SELF_HOSTED_MAX_TOOLS = 64;
const SELF_HOSTED_MAX_ARG_BYTES = 64_000;
// Self-hosted endpoints are untrusted third-party servers; cap wall-clock below the
// global 30s reservation so a slow/hanging host cannot exhaust the grant window.
const SELF_HOSTED_CALL_TIMEOUT_MS = 10_000;
// Hosts with their own reviewed contract are not reachable through the generic path.
const DEDICATED_HOSTS = new Set(['mcp.cloudflare.com', 'api.x.com', 'mcp.facebook.com', 'mcp.stripe.com']);

/** Whether an endpoint belongs to a provider that the generic self-hosted path must not reach. */
export function isDedicatedMcpHost(endpoint) {
  if (typeof endpoint !== 'string' || !URL.canParse(endpoint)) return false;
  return DEDICATED_HOSTS.has(new URL(endpoint).hostname.toLowerCase().replace(/\.+$/, ''));
}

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
  requireValue(binding && typeof binding === 'object' && !Array.isArray(binding), 'MCP_UNEXPECTED_FIELDS');
  const {provider, reserve} = binding;
  requireValue(typeof reserve === 'function', 'MCP_RESERVATION_REQUIRED');
  if (provider === 'cloudflare') {
    fields(binding, ['provider', 'accountId', 'reserve']);
    requireValue(scopeId(binding.accountId, /^[0-9a-f]{32}$/), 'MCP_ACCOUNT_REQUIRED');
    return {provider, scope: binding.accountId, endpoint: 'https://mcp.cloudflare.com/mcp',
      tools: CLOUDFLARE_TOOLS, reserve};
  }
  if (provider === 'byteplus-supabase') {
    fields(binding, ['provider', 'region', 'workspace_id', 'branch_id', 'reserve']);
    requireValue(scopeId(binding.region, BYTEPLUS_REGION_PATTERN), 'MCP_REGION_REQUIRED');
    requireValue(scopeId(binding.workspace_id, BYTEPLUS_ID_PATTERN), 'MCP_WORKSPACE_REQUIRED');
    requireValue(scopeId(binding.branch_id, BYTEPLUS_ID_PATTERN), 'MCP_BRANCH_REQUIRED');
    const url = new URL(BYTEPLUS_SUPABASE_ENDPOINT);
    url.search = new URLSearchParams({
      region: binding.region,
      workspace_id: binding.workspace_id,
      branch_id: binding.branch_id,
      read_only: 'true',
      features: 'database',
    });
    return {
      provider,
      scope: `${binding.region}/${binding.workspace_id}/${binding.branch_id}`,
      region: binding.region,
      workspace_id: binding.workspace_id,
      branch_id: binding.branch_id,
      endpoint: url.href,
      tools: BYTEPLUS_SUPABASE_TOOLS,
      reserve,
    };
  }
  if (provider === TIKTOK_ADS_PROVIDER) {
    fields(binding, ['provider', 'advertiserId', 'reserve']);
    requireValue(scopeId(binding.advertiserId, /^\d{1,32}$/), 'MCP_ADVERTISER_REQUIRED');
    return {
      provider,
      scope: binding.advertiserId,
      advertiserId: binding.advertiserId,
      endpoint: 'https://business-api.tiktok.com/open_api/v1.3/',
      tools: tiktokAdsTools,
      reserve,
    };
  }
  if (provider === TIKTOK_ADLIB_PROVIDER) {
    fields(binding, ['provider', 'reserve']);
    return { provider, scope: TIKTOK_ADLIB_PROVIDER, endpoint: 'https://open.tiktokapis.com/v2/research/adlib/', tools: tiktokAdlibTools, reserve };
  }
  if (provider === TIKTOK_ASSET_PROVIDER) {
    fields(binding, ['provider', 'advertiserId', 'reserve']);
    requireValue(scopeId(binding.advertiserId, /^\d{1,32}$/), 'MCP_ADVERTISER_REQUIRED');
    return { provider, scope: binding.advertiserId, advertiserId: binding.advertiserId, endpoint: 'https://business-api.tiktok.com/open_api/v1.3/', tools: tiktokAssetTools, reserve };
  }
  if (provider === 'self-hosted-mcp') {
    fields(binding, ['provider', 'endpoint', 'tools', 'readOnly', 'reserve']);
    requireValue(typeof binding.endpoint === 'string' && /^https:\/\//.test(binding.endpoint) &&
      binding.endpoint.length <= SELF_HOSTED_ENDPOINT_MAX && URL.canParse(binding.endpoint), 'MCP_ENDPOINT_REQUIRED');
    requireValue(!isDedicatedMcpHost(binding.endpoint), 'MCP_DEDICATED_PROVIDER_REQUIRED');
    requireValue(binding.readOnly === true, 'MCP_READ_ONLY_REQUIRED');
    requireValue(Array.isArray(binding.tools) && binding.tools.length > 0 &&
      binding.tools.length <= SELF_HOSTED_MAX_TOOLS, 'MCP_TOOLS_REQUIRED');
    requireValue(
      binding.tools.every(t => typeof t === 'string' && SELF_HOSTED_TOOL_NAME_PATTERN.test(t)),
      'MCP_INVALID_TOOL_NAME',
    );
    return {
      provider,
      scope: binding.endpoint,
      endpoint: binding.endpoint,
      tools: Object.freeze([...binding.tools]),
      reserve,
    };
  }
  requireValue(provider === GOOGLE_MAPS_MCP_PROVIDER, 'MCP_UNKNOWN_PROVIDER');
  fields(binding, ['provider', 'projectId', 'userProject', 'allowProSku', 'authMode', 'reserve']);
  const projectId = Object.hasOwn(binding, 'projectId')
    ? validateGoogleMapsProjectId(binding.projectId, 'MCP_PROJECT_REQUIRED') : null;
  const userProject = Object.hasOwn(binding, 'userProject')
    ? validateGoogleMapsProjectId(binding.userProject, 'MCP_PROJECT_REQUIRED') : null;
  const allowProSku = Object.hasOwn(binding, 'allowProSku') ? binding.allowProSku : false;
  requireValue(typeof allowProSku === 'boolean', 'MCP_INVALID_PRO_POLICY');
  const authMode = Object.hasOwn(binding, 'authMode') ? binding.authMode : null;
  requireValue(authMode === null || authMode === 'api-key' || authMode === 'oauth-bearer', 'MCP_INVALID_AUTH_MODE');
  return {
    provider,
    scope: projectId ?? userProject ?? GOOGLE_MAPS_MCP_SERVICE,
    projectId,
    userProject,
    allowProSku,
    authMode,
    endpoint: GOOGLE_MAPS_MCP_ENDPOINT,
    tools: googleMapsMcpTools,
    reserve,
  };
}

function toolArguments(binding, tool, args) {
  if (binding.provider === TIKTOK_ADS_PROVIDER) {
    return admitTiktokAdsTool(tool, args, {advertiserId: binding.advertiserId});
  }
  if (binding.provider === TIKTOK_ADLIB_PROVIDER) {
    describeTiktokAdlibTool(tool);
    return { arguments: args ?? {} };
  }
  if (binding.provider === TIKTOK_ASSET_PROVIDER) {
    const built = buildTiktokAssetRequest(tool, args ?? {}, { advertiserId: binding.advertiserId });
    return { arguments: args ?? {}, request: built };
  }
  if (binding.provider === GOOGLE_MAPS_MCP_PROVIDER) {
    return admitGoogleMapsMcpTool(tool, args, {allowProSku: binding.allowProSku});
  }
  if (binding.provider === 'byteplus-supabase') {
    const scopeFields = {region: binding.region, workspace_id: binding.workspace_id, branch_id: binding.branch_id};
    switch (tool) {
      case 'list_extensions':
      case 'list_migrations':
        fields(args, []);
        return {arguments: {...scopeFields}};
      case 'list_tables': {
        fields(args, ['schemas', 'verbose']);
        const result = {...scopeFields};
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
        return {arguments: result};
      }
      default: throw new Error('MCP_UNSUPPORTED_TOOL');
    }
  }
  if (binding.provider === 'self-hosted-mcp') {
    // Caller-supplied arguments pass through verbatim; the binding's tool allowlist
    // (binding.tools) gates which tools may be invoked. Identity comes from the
    // host-reserved bearer token, not scope fields injected here.
    const payload = args ?? {};
    requireValue(payload && typeof payload === 'object' && !Array.isArray(payload), 'MCP_INVALID_ARGUMENTS');
    requireValue(JSON.stringify(payload).length <= SELF_HOSTED_MAX_ARG_BYTES, 'MCP_ARGUMENTS_TOO_LARGE');
    return { arguments: payload };
  }
  switch (tool) {
    case 'whoami':
      fields(args, []);
      return {arguments: {}};
    case 'docs':
      fields(args, ['query']);
      requireValue(typeof args.query === 'string' && args.query.trim() && args.query.length <= 8192, 'MCP_INVALID_QUERY');
      return {arguments: {query: args.query}};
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
      return {arguments: result};
    }
    default: throw new Error('MCP_UNSUPPORTED_TOOL');
  }
}

function authHeaders(binding, grant, skuTier) {
  if (binding.provider !== GOOGLE_MAPS_MCP_PROVIDER) {
    requireValue(scopeId(grant.bearerToken, TOKEN_PATTERN), 'MCP_BEARER_REQUIRED');
    return {Authorization: 'Bearer ' + grant.bearerToken};
  }
  if (skuTier === 'pro') requireValue(grant.allowProSku !== false, 'MCP_PRO_SKU_UNAPPROVED');
  const hasApiKey = Object.hasOwn(grant, 'apiKey') && grant.apiKey !== undefined;
  const hasBearer = Object.hasOwn(grant, 'bearerToken') && grant.bearerToken !== undefined;
  requireValue(!(hasApiKey && hasBearer), 'MCP_AMBIGUOUS_CREDENTIALS');
  requireValue(hasApiKey || hasBearer, 'MCP_CREDENTIAL_REQUIRED');
  const headers = {};
  if (hasApiKey) {
    requireValue(binding.authMode !== 'oauth-bearer', 'MCP_CREDENTIAL_MISMATCH');
    requireValue(!Object.hasOwn(grant, 'oauthScope') || grant.oauthScope === undefined, 'MCP_AMBIGUOUS_CREDENTIALS');
    requireValue(scopeId(grant.apiKey, API_KEY_PATTERN), 'MCP_API_KEY_REQUIRED');
    headers['X-Goog-Api-Key'] = grant.apiKey;
  } else {
    requireValue(binding.authMode !== 'api-key', 'MCP_CREDENTIAL_MISMATCH');
    requireValue(scopeId(grant.bearerToken, TOKEN_PATTERN), 'MCP_BEARER_REQUIRED');
    if (Object.hasOwn(grant, 'oauthScope') && grant.oauthScope !== undefined) {
      requireValue(grant.oauthScope === GOOGLE_MAPS_MCP_OAUTH_SCOPE, 'MCP_INVALID_OAUTH_SCOPE');
    }
    headers.Authorization = 'Bearer ' + grant.bearerToken;
  }
  const grantProject = Object.hasOwn(grant, 'userProject') && grant.userProject !== undefined
    ? validateGoogleMapsProjectId(grant.userProject, 'MCP_PROJECT_REQUIRED') : null;
  requireValue(!binding.userProject || !grantProject || binding.userProject === grantProject, 'MCP_SCOPE_CONFLICT');
  const userProject = grantProject ?? binding.userProject;
  if (userProject) headers['X-Goog-User-Project'] = userProject;
  return headers;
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

// Epoch seconds when a rate-limited caller may try again, or undefined.
function retryAt(response) {
  if (response.status !== 429) return undefined;
  const seconds = name => {
    const value = response.headers.get(name)?.trim();
    return value && /^\d{1,11}$/.test(value) ? Number(value) : undefined;
  };
  const reset = seconds('x-rate-limit-reset');
  if (reset !== undefined) return reset;
  const after = seconds('retry-after');
  return after === undefined ? undefined : Math.ceil(Date.now() / 1000) + after;
}

async function readReply(response, id) {
  if (!response.ok) {
    response.body?.cancel().catch(() => {});
    throw Object.assign(new Error('MCP_HTTP_ERROR'), {status: response.status, retryAt: retryAt(response)});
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
    fields(request, ['provider', 'projectId', 'tool', 'arguments']);
    const provider = Object.hasOwn(request, 'provider') ? request.provider : 'cloudflare';
    const binding = routes.get(provider);
    requireValue(binding, 'MCP_PROVIDER_UNAVAILABLE');
    if (provider === GOOGLE_MAPS_MCP_PROVIDER) {
      if (Object.hasOwn(request, 'projectId')) {
        requireValue(binding.projectId && request.projectId === binding.projectId, 'MCP_PROJECT_MISMATCH');
      }
    } else {
      requireValue(!Object.hasOwn(request, 'projectId'), 'MCP_SCOPE_CONFLICT');
    }
    const tool = request.tool;
    requireValue(binding.tools.includes(tool), 'MCP_UNSUPPORTED_TOOL');
    const admitted = toolArguments(binding, tool, Object.hasOwn(request, 'arguments') ? request.arguments : {});
    const args = admitted.arguments;
    const {scope, endpoint} = binding;
    const effect = Object.freeze(provider === GOOGLE_MAPS_MCP_PROVIDER
      ? {provider, scope, endpoint, tool, skuTier: admitted.skuTier, argumentsJson: JSON.stringify(args)}
      : {provider, scope, endpoint, tool, argumentsJson: JSON.stringify(args)});
    signal?.throwIfAborted();
    // Trusted host verifies the credential and provider cap and atomically reserves this exact call.
    const grant = await binding.reserve(effect);
    requireValue(grant?.effect === effect && grant.freeTier === true && grant.providerHardCapUsd === 0 &&
      grant.reservedCalls === 1, 'MCP_ZERO_COST_RESERVATION_REQUIRED');
    if (provider === 'cloudflare') {
      requireValue(grant.quotaDenied === true && Number.isSafeInteger(grant.remainingAfterReservation) &&
        grant.remainingAfterReservation >= 0, 'MCP_ZERO_COST_RESERVATION_REQUIRED');
    }
    const remainingMs = grant.expiresAt - Date.now();
    requireValue(Number.isSafeInteger(grant.expiresAt) && remainingMs > 0, 'MCP_RESERVATION_EXPIRED');
    if (provider === TIKTOK_ADS_PROVIDER) {
      requireValue(typeof grant.appId === 'string' && grant.appId.trim() &&
        typeof grant.appSecret === 'string' && grant.appSecret.trim(), 'MCP_TIKTOK_CREDENTIALS_REQUIRED');
      return callTiktokAdsReadonly({
        tool,
        arguments: Object.hasOwn(request, 'arguments') ? request.arguments : {},
        advertiserId: binding.advertiserId,
        appId: grant.appId,
        appSecret: grant.appSecret,
        fetchImpl,
        signal,
      });
    }
    if (provider === TIKTOK_ADLIB_PROVIDER) {
      requireValue(typeof grant.bearerToken === 'string' && grant.bearerToken.trim(), 'MCP_BEARER_REQUIRED');
      return callTiktokAdlibReadonly({ tool, arguments: Object.hasOwn(request, 'arguments') ? request.arguments : {}, bearerToken: grant.bearerToken, fetchImpl, signal });
    }
    if (provider === TIKTOK_ASSET_PROVIDER) {
      requireValue(typeof grant.bearerToken === 'string' && grant.bearerToken.trim(), 'MCP_BEARER_REQUIRED');
      return callTiktokAssetReadonly({
        tool,
        arguments: Object.hasOwn(request, 'arguments') ? request.arguments : {},
        advertiserId: binding.advertiserId,
        bearerToken: grant.bearerToken,
        fetchImpl,
        signal,
      });
    }
    const credentialHeaders = authHeaders(binding, grant, admitted.skuTier);
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(Math.min(
      provider === 'self-hosted-mcp' ? SELF_HOSTED_CALL_TIMEOUT_MS : 30_000,
      remainingMs,
    ));
    const id = crypto.randomUUID();
    const method = 'tools/call';
    const response = await fetchImpl(endpoint, {
      method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      headers: {...credentialHeaders, Accept: 'application/json, text/event-stream',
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
