import {
  formatToolError,
  formatToolResult,
  deepFreeze,
  invalidParams,
  isPlainObject,
  validateJsonSchema,
} from './schemas.mjs';

export const REVIEWED_API_MAX_OPERATIONS = 32;
export const REVIEWED_API_MAX_RESPONSE_BYTES = 32 * 1024;
const MAX_TIMEOUT_MS = 10_000;
const NAME = /^[a-z0-9][a-z0-9_.-]{0,51}$/u;
const DIGEST = /^[a-f0-9]{64}$/u;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,127}$/u;
const PARAMETER_NAME = /^[A-Za-z0-9_.-]{1,64}$/u;
const READ_ANNOTATIONS = Object.freeze({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });

const refusal = (code, message = code) => Object.assign(new Error(message), { code });
const schemaError = message => refusal('API_PROFILE_INVALID', message);

function normalizeInputSchema(schema) {
  if (!isPlainObject(schema) || schema.type !== 'object' || schema.additionalProperties !== false || !isPlainObject(schema.properties)) {
    throw schemaError('Operation input schema must be a closed object schema.');
  }
  const properties = Object.entries(schema.properties);
  if (properties.length > 12) throw schemaError('Operation input schema exceeds 12 parameters.');
  const normalizedProperties = {};
  for (const [name, property] of properties) {
    if (!PARAMETER_NAME.test(name) || !isPlainObject(property) || !['string', 'integer', 'number', 'boolean'].includes(property.type)) {
      throw schemaError('Only named scalar path and query parameters are supported.');
    }
    const allowed = property.type === 'string'
      ? new Set(['type', 'minLength', 'maxLength', 'enum'])
      : ['integer', 'number'].includes(property.type) ? new Set(['type', 'minimum', 'maximum']) : new Set(['type']);
    if (Object.keys(property).some(key => !allowed.has(key))) throw schemaError(`Unsupported schema keyword for ${name}.`);
    if (property.minLength !== undefined && (!Number.isInteger(property.minLength) || property.minLength < 0 || property.minLength > 1024)) throw schemaError(`Invalid minLength for ${name}.`);
    if (property.maxLength !== undefined && (!Number.isInteger(property.maxLength) || property.maxLength < 1 || property.maxLength > 1024)) throw schemaError(`Invalid maxLength for ${name}.`);
    if (property.minLength !== undefined && property.maxLength !== undefined && property.minLength > property.maxLength) throw schemaError(`Invalid string range for ${name}.`);
    if (property.enum !== undefined && (!Array.isArray(property.enum) || property.enum.length < 1 || property.enum.length > 16 || property.enum.some(value => typeof value !== 'string' || value.length > 128))) throw schemaError(`Invalid enum for ${name}.`);
    for (const bound of ['minimum', 'maximum']) if (property[bound] !== undefined && (typeof property[bound] !== 'number' || !Number.isFinite(property[bound]))) throw schemaError(`Invalid ${bound} for ${name}.`);
    if (property.minimum !== undefined && property.maximum !== undefined && property.minimum > property.maximum) throw schemaError(`Invalid numeric range for ${name}.`);
    if (property.type === 'integer' && ([property.minimum, property.maximum].some(value => value !== undefined && !Number.isInteger(value)))) throw schemaError(`Integer range must use integers for ${name}.`);
    normalizedProperties[name] = {
      type: property.type,
      ...(property.minLength !== undefined ? { minLength: property.minLength } : {}),
      ...(property.maxLength !== undefined ? { maxLength: property.maxLength } : {}),
      ...(property.minimum !== undefined ? { minimum: property.minimum } : {}),
      ...(property.maximum !== undefined ? { maximum: property.maximum } : {}),
      ...(property.enum !== undefined ? { enum: [...property.enum] } : {}),
    };
  }
  const required = schema.required ?? [];
  if (!Array.isArray(required) || required.length > 12 || new Set(required).size !== required.length || required.some(name => typeof name !== 'string' || !Object.hasOwn(schema.properties, name))) {
    throw schemaError('Operation required parameters must match its properties.');
  }
  return deepFreeze({ type: 'object', properties: normalizedProperties, required: [...required], additionalProperties: false });
}

function validateOperation(operation) {
  if (!isPlainObject(operation) || !NAME.test(operation.id ?? '') || operation.method !== 'GET' || operation.reviewed !== true) {
    throw schemaError('Each API operation must have a safe id, method GET, and explicit reviewed=true host configuration.');
  }
  let base;
  try { base = new URL(operation.serverUrl); } catch { throw schemaError('Reviewed API serverUrl must be a valid fixed HTTPS URL.'); }
  if (['api.cloudflare.com', 'mcp.cloudflare.com'].includes(base.hostname.replace(/\.+$/, ''))) {
    throw schemaError('Use the dedicated Cloudflare host for provider operations.');
  }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw schemaError('Reviewed API serverUrl must be a fixed HTTPS URL without credentials, query, or fragment.');
  if (base.hostname.length > 253 || base.href.length > 2048) throw schemaError('Reviewed API serverUrl is out of range.');
  const template = operation.pathTemplate;
  if (typeof template !== 'string' || !template.startsWith('/') || template.length > 1024 || /[?#\\\x00-\x1f]/u.test(template) || template.split('/').some(part => part === '.' || part === '..')) {
    throw schemaError('Reviewed API pathTemplate must be a fixed absolute path without traversal or query.');
  }
  const placeholders = [...template.matchAll(/\{([A-Za-z0-9_.-]+)\}/gu)].map(match => match[1]);
  if (/[{}]/u.test(template.replace(/\{[A-Za-z0-9_.-]+\}/gu, '')) || new Set(placeholders).size !== placeholders.length) throw schemaError('Reviewed API pathTemplate contains an invalid or duplicate placeholder.');
  const inputSchema = normalizeInputSchema(operation.inputSchema);
  const properties = new Set(Object.keys(inputSchema.properties));
  const required = new Set(inputSchema.required);
  if (placeholders.some(name => !properties.has(name) || !required.has(name))) throw schemaError('Every path placeholder must have a required input schema property.');
  const sourceDigest = operation.sourceDigest;
  const operationDigest = operation.operationDigest;
  if (!DIGEST.test(sourceDigest ?? '') || !DIGEST.test(operationDigest ?? '')) throw schemaError('Reviewed API operations require the source and operation digests from an import draft.');
  if (operation.bearerTokenEnv !== undefined && !ENV_NAME.test(operation.bearerTokenEnv)) throw schemaError('bearerTokenEnv must name a host environment binding.');
  if (operation.reviewedBy !== undefined && (typeof operation.reviewedBy !== 'string' || !operation.reviewedBy.trim() || operation.reviewedBy.length > 128)) throw schemaError('reviewedBy must be a non-empty host review label.');
  return deepFreeze({
    id: operation.id,
    toolName: `gateway.api.${operation.id}`,
    title: typeof operation.title === 'string' && operation.title.trim() ? operation.title.trim().slice(0, 80) : `Reviewed API read: ${operation.id}`,
    description: typeof operation.description === 'string' && operation.description.trim() ? operation.description.trim().slice(0, 512) : 'Read from a host-reviewed fixed API operation. The host pins the URL, validates inputs, and reserves one hard-$0 call before dispatch.',
    method: 'GET',
    baseUrl: base.href.replace(/\/$/u, ''),
    pathTemplate: template,
    pathParameters: Object.freeze(placeholders),
    inputSchema,
    sourceDigest,
    operationDigest,
    bearerTokenEnv: operation.bearerTokenEnv ?? null,
  });
}

function makeDescriptor(operation) {
  return deepFreeze({
    name: operation.toolName,
    title: operation.title,
    description: operation.description,
    inputSchema: operation.inputSchema,
    outputSchema: { type: 'object', additionalProperties: true },
    annotations: READ_ANNOTATIONS,
  });
}

function buildUrl(operation, args) {
  const path = operation.pathTemplate.replace(/\{([A-Za-z0-9_.-]+)\}/gu, (_match, name) => {
    const value = args[name];
    if (value === '.' || value === '..') throw refusal('API_PATH_VALUE_INVALID', `Path parameter ${name} cannot be a dot segment.`);
    if (value === undefined || value === null) throw refusal('API_PATH_VALUE_REQUIRED', `Path parameter ${name} is required.`);
    return encodeURIComponent(String(value));
  });
  const base = new URL(operation.baseUrl);
  const basePath = base.pathname.replace(/\/+$/u, '');
  const resolved = new URL(`${basePath}${path}`, base.origin);
  if (resolved.origin !== base.origin || !resolved.pathname.startsWith(`${basePath}/`) && resolved.pathname !== basePath) throw refusal('API_PATH_ESCAPE', 'Resolved API path escaped the host-reviewed base path.');
  for (const [name, value] of Object.entries(args)) {
    if (operation.pathParameters.includes(name)) continue;
    if (value !== undefined) resolved.searchParams.append(name, String(value));
  }
  return resolved;
}

async function readResponse(response) {
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    await response.body?.cancel();
    throw refusal('API_REDIRECT_REJECTED', 'Reviewed API redirects are not followed.');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw refusal('API_UPSTREAM_FAILED', 'Reviewed API returned an unsuccessful status.');
  }
  const declaredLength = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > REVIEWED_API_MAX_RESPONSE_BYTES) throw refusal('API_RESPONSE_TOO_LARGE', `API response exceeds ${REVIEWED_API_MAX_RESPONSE_BYTES} bytes.`);
  if (!response.body?.getReader) throw refusal('API_RESPONSE_INVALID', 'Reviewed API response has no readable body.');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > REVIEWED_API_MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw refusal('API_RESPONSE_TOO_LARGE', `API response exceeds ${REVIEWED_API_MAX_RESPONSE_BYTES} bytes.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const text = new TextDecoder().decode(bytes);
  const contentType = String(response.headers?.get?.('content-type') ?? '').slice(0, 128);
  if (/\b(?:application|text)\/(?:[^;]+\+)?json\b/iu.test(contentType)) {
    try { return { body: JSON.parse(text), contentType }; } catch { throw refusal('API_RESPONSE_INVALID_JSON', 'API declared JSON but returned invalid JSON.'); }
  }
  return { body: text, contentType };
}

async function invokeReviewedOperation(operation, args, { env, fetchImpl, admitCall, signal }) {
  const headers = { accept: 'application/json, text/plain;q=0.9' };
  if (operation.bearerTokenEnv) {
    const token = env?.[operation.bearerTokenEnv];
    if (typeof token !== 'string' || !token.trim() || token.length > 8192 || /[\x00-\x1f\x7f]/u.test(token)) throw refusal('API_HOST_CREDENTIAL_REQUIRED', `Configure a valid host binding ${operation.bearerTokenEnv}.`);
    headers.authorization = `Bearer ${token}`;
  }
  const url = buildUrl(operation, args);
  const fetcher = fetchImpl ?? globalThis.fetch;
  if (typeof fetcher !== 'function') throw refusal('API_FETCH_UNAVAILABLE', 'No host fetch implementation is available.');
  if (typeof admitCall !== 'function') throw refusal('API_ZERO_COST_ADMISSION_REQUIRED', 'Host must reserve exactly one hard-$0 API call before dispatch.');
  const proof = await admitCall({ operationId: operation.id, sourceDigest: operation.sourceDigest, operationDigest: operation.operationDigest, origin: new URL(operation.baseUrl).origin, calls: 1 }, { signal });
  if (proof?.freeTier !== true || proof?.providerHardCapUsd !== 0 || proof?.reservedCalls !== 1) {
    throw refusal('API_ZERO_COST_ADMISSION_DENIED', 'Host admission did not prove a free-tier, hard-$0, one-call reservation.');
  }
  signal?.throwIfAborted?.();
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason ?? new Error('API request cancelled'));
  if (signal?.aborted) abort();
  else signal?.addEventListener?.('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('Reviewed API call timed out.')), MAX_TIMEOUT_MS);
  try {
    const response = await fetcher(url, { method: 'GET', headers, redirect: 'manual', signal: controller.signal });
    const parsed = await readResponse(response);
    if (parsed.body?.success === false) throw refusal('API_UPSTREAM_FAILED', 'Operation refused.');
    return {
      operationId: operation.id,
      status: response.status,
      contentType: parsed.contentType,
      body: parsed.body,
      provenance: { sourceDigest: operation.sourceDigest, operationDigest: operation.operationDigest },
      cost: { actualUsd: null, reservedUsd: 0, hardCapUsd: 0 },
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    if (controller.signal.aborted) throw refusal('API_TIMEOUT', 'Reviewed API call exceeded its 10 second deadline.');
    if (['API_REDIRECT_REJECTED', 'API_RESPONSE_TOO_LARGE', 'API_RESPONSE_INVALID', 'API_RESPONSE_INVALID_JSON'].includes(error?.code)) throw error;
    throw refusal('API_UPSTREAM_FAILED', 'Reviewed API call failed before a bounded response was received.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', abort);
  }
}

export function addReviewedApiTools(registry, options = {}) {
  const rawOperations = options.reviewedApiOperations ?? [];
  if (!Array.isArray(rawOperations) || rawOperations.length > REVIEWED_API_MAX_OPERATIONS) throw schemaError(`Provide at most ${REVIEWED_API_MAX_OPERATIONS} reviewed API operations.`);
  const env = options.env ?? globalThis.process?.env ?? {};
  if (rawOperations.length && (!(options.enableTier2 === true || env.AGENTIC_GATEWAY_ENABLE_TIER2 === '1')
    || !(options.enableReviewedApiOperations === true || env.AGENTIC_GATEWAY_ENABLE_REVIEWED_API_OPERATIONS === '1'))) {
    throw refusal('API_REVIEWED_READS_OPT_IN_REQUIRED', 'Reviewed API tools require explicit Tier 2 and reviewed API tool opt-ins.');
  }
  const operations = rawOperations.map(validateOperation);
  const byName = new Map();
  for (const operation of operations) {
    const alreadyRegistered = typeof registry.hasTool === 'function'
      ? registry.hasTool(operation.toolName)
      : registry.listTools().some(tool => tool.name === operation.toolName);
    if (byName.has(operation.toolName) || alreadyRegistered) throw schemaError(`Duplicate reviewed API tool name ${operation.toolName}.`);
    byName.set(operation.toolName, operation);
  }
  if (byName.size === 0) return registry;
  const descriptors = Object.freeze(operations.map(makeDescriptor));
  return Object.freeze({
    ...registry,
    enableTier2: true,
    listTools: () => Object.freeze([...registry.listTools(), ...descriptors]),
    hasTool: name => byName.has(name) || registry.hasTool(name),
    async executeRaw(name, rawArgs = {}, { signal } = {}) {
      const operation = byName.get(name);
      if (!operation) return registry.executeRaw(name, rawArgs, { signal });
      if (!isPlainObject(rawArgs)) throw invalidParams('Tool arguments must be a JSON object');
      const args = validateJsonSchema(operation.inputSchema, rawArgs);
      signal?.throwIfAborted?.();
      const result = await invokeReviewedOperation(operation, args, {
        env,
        fetchImpl: options.fetchImpl,
        admitCall: options.admitApiCall,
        signal,
      });
      signal?.throwIfAborted?.();
      return result;
    },
    async callTool(params, callOptions = {}) {
      if (!isPlainObject(params) || typeof params.name !== 'string') return registry.callTool(params, callOptions);
      if (!byName.has(params.name)) return registry.callTool(params, callOptions);
      if (Object.keys(params).some(key => !['name', 'arguments', '_meta'].includes(key))) throw invalidParams('Unexpected tools/call field.');
      const rawArgs = params.arguments === undefined ? {} : params.arguments;
      try {
        const result = await this.executeRaw(params.name, rawArgs, { signal: callOptions.signal });
        return formatToolResult(result, { modern: callOptions.modern, serverMeta: callOptions.serverMeta });
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        return formatToolError(error, { modern: callOptions.modern, serverMeta: callOptions.serverMeta });
      }
    },
  });
}
