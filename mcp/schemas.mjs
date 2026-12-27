// Zero-dependency JSON Schema validation, MCP tool naming, annotations, and error envelopes.
const ENCODER = new TextEncoder();

export const MAX_WIRE_BYTES = 262_144;
export const TOOL_NAME_PATTERN = /^[a-z0-9_.-]{1,64}$/;

export const RPC_CODES = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  HEADER_MISMATCH: -32020,
  UNSUPPORTED_PROTOCOL_VERSION: -32022,
  SERVER_OVERLOADED: -31000,
});

export function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

export const EMPTY_OBJECT_SCHEMA = deepFreeze({
  type: 'object',
  properties: {},
  additionalProperties: false,
});

export const STRUCTURED_OUTPUT_SCHEMA = deepFreeze({
  type: 'object',
  additionalProperties: true,
});

export function createToolAnnotations({
  readOnlyHint = true,
  destructiveHint = false,
  idempotentHint = true,
  openWorldHint = false,
} = {}) {
  return deepFreeze({
    readOnlyHint: Boolean(readOnlyHint),
    destructiveHint: Boolean(destructiveHint),
    idempotentHint: Boolean(idempotentHint),
    openWorldHint: Boolean(openWorldHint),
  });
}

export const TIER1_ANNOTATIONS = createToolAnnotations({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

export const TIER2_READ_ANNOTATIONS = createToolAnnotations({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
});

export function utf8Bytes(text) {
  return ENCODER.encode(String(text)).byteLength;
}

export function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  );
}

export function isValidRequestId(value) {
  return (
    (typeof value === 'string' && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value)) ||
    Number.isSafeInteger(value)
  );
}

export class RpcError extends Error {
  constructor(code, message, data) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}

export function parseError(message = 'Parse error', data) {
  return new RpcError(RPC_CODES.PARSE_ERROR, message, data);
}

export function invalidRequest(message = 'Invalid Request', data) {
  return new RpcError(RPC_CODES.INVALID_REQUEST, message, data);
}

export function methodNotFound(message = 'Method not found', data) {
  return new RpcError(RPC_CODES.METHOD_NOT_FOUND, message, data);
}

export function invalidParams(message = 'Invalid params', data) {
  return new RpcError(RPC_CODES.INVALID_PARAMS, message, data);
}

export function unsupportedProtocolVersion(requested, supported) {
  return new RpcError(RPC_CODES.UNSUPPORTED_PROTOCOL_VERSION, 'Unsupported protocol version', {
    supported: [...supported],
    requested,
  });
}

export function normalizeMcpToolName(rawId) {
  if (typeof rawId !== 'string' || !rawId.trim()) {
    throw invalidParams('Tool identifier must be a non-empty string');
  }
  const normalized = rawId.trim().replaceAll('/', '.');
  if (!TOOL_NAME_PATTERN.test(normalized)) {
    throw invalidParams(`Invalid MCP tool name: ${rawId}`);
  }
  return normalized;
}

const patternCache = new Map();
function getRegex(pattern) {
  let compiled = patternCache.get(pattern);
  if (!compiled) {
    compiled = new RegExp(pattern, 'u');
    patternCache.set(pattern, compiled);
  }
  return compiled;
}

function matchesType(type, value) {
  switch (type) {
    case 'object': return isPlainObject(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'integer': return typeof value === 'number' && Number.isSafeInteger(value);
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return false;
  }
}

export function validateJsonSchema(schema, value, path = '$') {
  if (!isPlainObject(schema)) throw new TypeError(`Invalid schema at ${path}`);

  if (Object.hasOwn(schema, 'const') && !Object.is(value, schema.const)) {
    throw invalidParams(`${path} must equal ${JSON.stringify(schema.const)}`, { path });
  }
  if (Array.isArray(schema.enum) && !schema.enum.some(item => Object.is(value, item))) {
    throw invalidParams(`${path} must be one of ${JSON.stringify(schema.enum)}`, { path });
  }
  if (Array.isArray(schema.anyOf)) {
    const passed = schema.anyOf.some(branch => {
      try { validateJsonSchema(branch, value, path); return true; } catch { return false; }
    });
    if (!passed) throw invalidParams(`${path} did not match any allowed schema`, { path });
  }
  if (Array.isArray(schema.oneOf)) {
    let matches = 0;
    for (const branch of schema.oneOf) {
      try { validateJsonSchema(branch, value, path); matches += 1; } catch { /* branch mismatch */ }
    }
    if (matches !== 1) throw invalidParams(`${path} must match exactly one schema`, { path });
  }

  if (Object.hasOwn(schema, 'type')) {
    const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowedTypes.some(type => matchesType(type, value))) {
      throw invalidParams(`${path} must be of type ${allowedTypes.join('|')}`, { path });
    }
  }

  if (typeof value === 'string') {
    if (typeof value.isWellFormed === 'function' && !value.isWellFormed()) {
      throw invalidParams(`${path} must be well-formed UTF-8`, { path });
    }
    if (schema.allowControlChars !== true && /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
      throw invalidParams(`${path} contains disallowed control characters`, { path });
    }
    if (Number.isInteger(schema.minLength) && value.length < schema.minLength) {
      throw invalidParams(`${path} length must be >= ${schema.minLength}`, { path });
    }
    if (Number.isInteger(schema.maxLength) && value.length > schema.maxLength) {
      throw invalidParams(`${path} length must be <= ${schema.maxLength}`, { path });
    }
    if (typeof schema.pattern === 'string' && !getRegex(schema.pattern).test(value)) {
      throw invalidParams(`${path} does not match required pattern`, { path });
    }
  } else if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      throw invalidParams(`${path} must be >= ${schema.minimum}`, { path });
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      throw invalidParams(`${path} must be <= ${schema.maximum}`, { path });
    }
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.hasOwn(value, i)) throw invalidParams(`${path}[${i}] must not be sparse`, { path });
    }
    if (Number.isInteger(schema.minItems) && value.length < schema.minItems) {
      throw invalidParams(`${path} must have at least ${schema.minItems} items`, { path });
    }
    if (Number.isInteger(schema.maxItems) && value.length > schema.maxItems) {
      throw invalidParams(`${path} must have at most ${schema.maxItems} items`, { path });
    }
    if (schema.uniqueItems === true) {
      const seen = new Set(value.map(item => JSON.stringify(item)));
      if (seen.size !== value.length) throw invalidParams(`${path} items must be unique`, { path });
    }
    if (isPlainObject(schema.items)) {
      for (let i = 0; i < value.length; i += 1) {
        validateJsonSchema(schema.items, value[i], `${path}[${i}]`);
      }
    }
  } else if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (Number.isInteger(schema.maxProperties) && keys.length > schema.maxProperties) {
      throw invalidParams(`${path} exceeds maxProperties (${schema.maxProperties})`, { path });
    }
    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.hasOwn(value, req) || value[req] === undefined) {
          throw invalidParams(`${path}.${req} is required`, { path: `${path}.${req}` });
        }
      }
    }
    const props = isPlainObject(schema.properties) ? schema.properties : {};
    for (const key of keys) {
      if (Object.hasOwn(props, key)) {
        validateJsonSchema(props[key], value[key], `${path}.${key}`);
      } else if (schema.additionalProperties === false) {
        throw invalidParams(`${path}.${key} is not an allowed property`, { path: `${path}.${key}` });
      } else if (isPlainObject(schema.additionalProperties)) {
        validateJsonSchema(schema.additionalProperties, value[key], `${path}.${key}`);
      }
    }
  }
  return value;
}

export function enforceWireCap(serialized, label = 'MCP wire payload') {
  const bytes = utf8Bytes(serialized);
  if (bytes > MAX_WIRE_BYTES) {
    throw Object.assign(new Error(`${label} exceeds ${MAX_WIRE_BYTES} bytes (${bytes})`), {
      code: 'WIRE_PAYLOAD_TOO_LARGE',
    });
  }
  return serialized;
}

export function isAbortError(error) {
  return Boolean(
    error &&
    (error.name === 'AbortError' || error.code === 'ABORT_ERR' || error.message === 'CAPTURE_ABORTED')
  );
}

export function normalizeDomainFailure(error) {
  if (isPlainObject(error) && error.ok === false && typeof error.reason === 'string') {
    return { ok: false, code: error.reason, message: error.reason };
  }
  if (typeof error?.code === 'string' && error.code.length > 0 && error.code.length <= 128) {
    const message = typeof error.message === 'string' && error.message.length > 0
      ? error.message.slice(0, 1024)
      : error.code;
    return { ok: false, code: error.code, message };
  }
  if (typeof error?.message === 'string' && /^[A-Z][A-Z0-9_]{1,127}$/.test(error.message)) {
    return { ok: false, code: error.message, message: error.message };
  }
  const code = error instanceof TypeError ? 'INVALID_INPUT' : 'EXECUTION_REFUSED';
  const message = typeof error?.message === 'string' && error.message.trim()
    ? error.message.slice(0, 1024)
    : 'Operation refused';
  return { ok: false, code, message };
}

export function formatToolResult(payload, { modern = false, serverMeta } = {}) {
  const text = enforceWireCap(JSON.stringify(payload), 'Tool result');
  const envelope = {
    ...(modern ? { resultType: 'complete' } : {}),
    content: [{ type: 'text', text }],
    structuredContent: payload,
    isError: false,
    ...(modern && serverMeta ? { _meta: serverMeta } : {}),
  };
  enforceWireCap(JSON.stringify(envelope), 'Tool envelope');
  return envelope;
}

export function formatToolError(error, { modern = false, serverMeta } = {}) {
  if (isAbortError(error)) throw error;
  const structured = normalizeDomainFailure(error);
  const text = JSON.stringify(structured);
  return {
    ...(modern ? { resultType: 'complete' } : {}),
    content: [{ type: 'text', text }],
    structuredContent: structured,
    isError: true,
    ...(modern && serverMeta ? { _meta: serverMeta } : {}),
  };
}

export function formatRpcSuccess(id, result) {
  const response = { jsonrpc: '2.0', id, result };
  enforceWireCap(JSON.stringify(response), 'JSON-RPC response');
  return response;
}

export function formatRpcError(id, error) {
  const known = Number.isInteger(error?.code);
  const response = {
    jsonrpc: '2.0',
    id: isValidRequestId(id) ? id : null,
    error: {
      code: known ? error.code : RPC_CODES.INTERNAL_ERROR,
      message: known && typeof error.message === 'string' ? error.message : 'Internal error',
      ...(error?.data !== undefined ? { data: error.data } : {}),
    },
  };
  return response;
}
