import { LARK_DATABASE_LIMITS, requireLark, plain, keys, text, identifier, canonical, json, freeze, createLarkDatabaseWire } from './lark-base-database-wire.mjs';
import { createLarkCliFetch, createLarkCliReserve } from './lark-cli.mjs';
export { LARK_DATABASE_ORIGIN, LARK_DATABASE_LIMITS } from './lark-base-database-wire.mjs';

function readContract(value) {
  requireLark(plain(value) && identifier(value.functionId) && value.functionType === 'sql'
    && value.access === 'read' && value.schemaStatus === 'ready' && value.agentTool === true, 'READ_CONTRACT_REQUIRED');
  let schema = value.inputSchema;
  if (typeof schema === 'string') {
    requireLark(schema.length <= LARK_DATABASE_LIMITS.maxRequestBytes, 'CONTRACT_TOO_LARGE');
    try { schema = JSON.parse(schema); } catch { requireLark(false, 'INVALID_SCHEMA'); }
  }
  requireLark(plain(schema) && schema.type === 'object' && plain(schema.properties), 'INVALID_SCHEMA');
  requireLark(schema.required === undefined || (Array.isArray(schema.required)
    && schema.required.every(name => typeof name === 'string' && Object.hasOwn(schema.properties, name))), 'INVALID_SCHEMA');
  return canonical({ ...value, inputSchema: schema });
}

export async function digestLarkDatabaseReadContract(value) {
  const bytes = new TextEncoder().encode(json(readContract(value), LARK_DATABASE_LIMITS.maxBytes));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return 'sha256:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function validParameter(value, schema, depth = 0) {
  requireLark(depth <= 4 && plain(schema), 'UNSUPPORTED_PARAMETER_SCHEMA');
  const anyOf = schema.anyOf;
  if (anyOf !== undefined) {
    requireLark(Array.isArray(anyOf) && anyOf.length > 0, 'UNSUPPORTED_PARAMETER_SCHEMA');
    if (!anyOf.some(option => validParameter(value, option, depth + 1))) return false;
  }
  if (schema.type !== undefined || anyOf === undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    requireLark(types.length > 0 && types.every(type => ['null', 'string', 'number', 'integer', 'boolean', 'array'].includes(type)), 'UNSUPPORTED_PARAMETER_SCHEMA');
    const matches = types.some(type => type === 'null' ? value === null
      : type === 'integer' ? Number.isSafeInteger(value)
        : type === 'number' ? typeof value === 'number' && Number.isFinite(value)
          : type === 'array' ? Array.isArray(value) : typeof value === type);
    if (!matches) return false;
  }
  if (schema.enum !== undefined) {
    requireLark(Array.isArray(schema.enum), 'UNSUPPORTED_PARAMETER_SCHEMA');
    if (!schema.enum.some(item => JSON.stringify(item) === JSON.stringify(value))) return false;
  }
  if (typeof value === 'string') {
    const length = [...value].length;
    if (schema.minLength !== undefined && length < schema.minLength) return false;
    if (schema.maxLength !== undefined && length > schema.maxLength) return false;
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) return false;
    if (schema.maximum !== undefined && value > schema.maximum) return false;
  }
  if (Array.isArray(value)) {
    if (value.length > 200) return false;
    if ((schema.items !== undefined || anyOf === undefined) && !value.every(item => validParameter(item, schema.items, depth + 1))) return false;
    if (schema.minItems !== undefined && value.length < schema.minItems) return false;
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return false;
  }
  return true;
}

function validateParams(params, schema) {
  requireLark(Object.keys(params).every(name => Object.hasOwn(schema.properties, name)), 'UNDECLARED_PARAMETER');
  requireLark((schema.required || []).every(name => Object.hasOwn(params, name)), 'MISSING_PARAMETER');
  for (const [name, value] of Object.entries(params)) requireLark(validParameter(value, schema.properties[name]), 'INVALID_PARAMETER');
}

export function createLarkDatabaseClient(binding, { fetchImpl = globalThis.fetch, timeoutMs = LARK_DATABASE_LIMITS.timeoutMs } = {}) {
  keys(binding, ['sourceId', 'siteToken', 'environment', 'identity', 'principalId', 'functions', 'reserve']);
  requireLark(identifier(binding.sourceId) && identifier(binding.siteToken) && text(binding.principalId, 256), 'INVALID_BINDING');
  requireLark(['prod', 'preview'].includes(binding.environment) && ['user', 'bot'].includes(binding.identity), 'IDENTITY_REQUIRED');
  requireLark(typeof binding.reserve === 'function' && typeof fetchImpl === 'function', 'HOST_REQUIRED');
  requireLark(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= LARK_DATABASE_LIMITS.timeoutMs, 'INVALID_TIMEOUT');
  requireLark(Array.isArray(binding.functions) && binding.functions.length > 0 && binding.functions.length <= 64, 'FUNCTIONS_REQUIRED');
  const functions = new Map();
  for (const entry of binding.functions) {
    keys(entry, ['functionId', 'contractDigest']);
    requireLark(identifier(entry.functionId) && typeof entry.contractDigest === 'string'
      && /^sha256:[a-f0-9]{64}$/u.test(entry.contractDigest) && !functions.has(entry.functionId), 'INVALID_FUNCTION_PIN');
    functions.set(entry.functionId, Object.freeze({ ...entry }));
  }
  const { sourceId, siteToken, environment, identity, principalId, reserve } = binding;
  const wire = createLarkDatabaseWire(Object.freeze({ sourceId, siteToken, environment, identity, principalId, reserve }), fetchImpl);

  async function read(request, { signal } = {}) {
    keys(request, ['functionId', 'params']);
    const { functionId } = request;
    const pin = functions.get(functionId);
    requireLark(pin && plain(request.params), 'FUNCTION_NOT_ALLOWLISTED');
    const bodyJson = json({ params: request.params });
    const params = JSON.parse(bodyJson).params;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const operationSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const budget = { remaining: LARK_DATABASE_LIMITS.maxBytes };
    try {
      const data = await wire({ functionId, operation: 'detail', bodyJson: null, contractDigest: pin.contractDigest }, budget, operationSignal);
      const contract = readContract(data.function);
      requireLark(contract.functionId === functionId && await digestLarkDatabaseReadContract(contract) === pin.contractDigest, 'CONTRACT_DRIFT');
      validateParams(params, contract.inputSchema);
      const result = await wire({ functionId, operation: 'invoke', bodyJson, contractDigest: pin.contractDigest }, budget, operationSignal);
      requireLark(Array.isArray(result.rows) && result.rows.length <= LARK_DATABASE_LIMITS.maxRows
        && Number.isSafeInteger(result.row_count) && result.row_count === result.rows.length
        && result.rows.every(row => plain(row)), 'INVALID_RESULT');
      requireLark(result.has_more === undefined || result.has_more === false, 'INCOMPLETE_RESULT');
      requireLark(result.page_token === undefined || result.page_token === null || result.page_token === '', 'INCOMPLETE_RESULT');
      const logId = result.log_id ?? null;
      requireLark(logId === null || (text(logId, 256) && /^[A-Za-z0-9_-]+$/u.test(logId)), 'INVALID_RESULT');
      return freeze({ provider: 'lark', sourceId, functionId, fetchedAt: new Date().toISOString(),
        completeness: 'query-window', rowCount: result.rows.length, rows: result.rows, logId });
    } finally { clearTimeout(timer); controller.abort(); }
  }
  return Object.freeze({ read });
}

export function createLarkDatabaseCliClient(binding, {
  timeoutMs = LARK_DATABASE_LIMITS.timeoutMs,
  binary,
  profile,
  cwd,
  env,
  expiresInMs,
  cacheMs,
  now,
  execFileImpl,
  authorize,
} = {}) {
  keys(binding, ['sourceId', 'siteToken', 'environment', 'identity', 'principalId', 'functions']);
  requireLark(identifier(binding.sourceId) && identifier(binding.siteToken) && text(binding.principalId, 256), 'INVALID_BINDING');
  requireLark(['prod', 'preview'].includes(binding.environment) && ['user', 'bot'].includes(binding.identity), 'IDENTITY_REQUIRED');
  requireLark(Array.isArray(binding.functions) && binding.functions.length > 0 && binding.functions.length <= 64, 'FUNCTIONS_REQUIRED');
  for (const entry of binding.functions) {
    keys(entry, ['functionId', 'contractDigest']);
    requireLark(identifier(entry.functionId) && typeof entry.contractDigest === 'string'
      && /^sha256:[a-f0-9]{64}$/u.test(entry.contractDigest), 'INVALID_FUNCTION_PIN');
  }
  const cliOptions = { identity: binding.identity, binary, profile, cwd, env, timeoutMs, execFileImpl };
  return createLarkDatabaseClient({
    ...binding,
    reserve: createLarkCliReserve({
      ...cliOptions,
      principalId: binding.identity === 'user' ? binding.principalId : undefined,
      expiresInMs,
      cacheMs,
      now,
      authorize,
    }),
  }, {
    timeoutMs,
    fetchImpl: createLarkCliFetch(cliOptions),
  });
}
