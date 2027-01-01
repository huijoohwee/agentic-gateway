// Dual-era (2026-07-28 stateless & 2025-11-25 initialize) JSON-RPC 2.0 MCP Server.
import packageJson from '../package.json' with { type: 'json' };
import { createGatewayPromptStore } from './prompts.mjs';
import { createGatewayResourceStore } from './resources.mjs';
import { SKILLS_EXTENSION, createGatewaySkillStore } from './skills.mjs';
import { createGatewayToolRegistry } from './tools.mjs';
import { TABLES_INSTRUCTIONS } from './tools-tables.mjs';
import { addReviewedApiTools } from './reviewed-api-tools.mjs';
import {
  deepFreeze,
  formatRpcError,
  formatRpcSuccess,
  invalidParams,
  invalidRequest,
  isAbortError,
  isPlainObject,
  isValidRequestId,
  methodNotFound,
  unsupportedProtocolVersion,
} from './schemas.mjs';

export const MODERN_PROTOCOL_VERSION = '2026-07-28';
export const LEGACY_PROTOCOL_VERSION = '2025-11-25';
export const SUPPORTED_PROTOCOL_VERSIONS = Object.freeze([
  MODERN_PROTOCOL_VERSION,
  LEGACY_PROTOCOL_VERSION,
]);

const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const CLIENT_INFO_KEY = 'io.modelcontextprotocol/clientInfo';
const CLIENT_CAPABILITIES_KEY = 'io.modelcontextprotocol/clientCapabilities';
const SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo';

export const DEFAULT_SERVER_INFO = deepFreeze({
  name: packageJson.name,
  version: packageJson.version,
});

// 2026-07-28 requires cache hints here. Lists do not vary by caller; bodies may come from a local owners directory.
const LIST_CACHE = Object.freeze({ ttlMs: 300_000, cacheScope: 'public' });
const READ_CACHE = Object.freeze({ ttlMs: 300_000, cacheScope: 'private' });

export const DEFAULT_INSTRUCTIONS =
  'Use resources/* and gateway.* Tier 1 read-only offline tools at $0 cost; credentials and live dispatch stay host-owned.';

function onlyKeys(value, allowed) {
  return Object.keys(value).every(key => allowed.includes(key));
}

function validateImplementation(value, field) {
  if (
    !isPlainObject(value) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 128 ||
    typeof value.version !== 'string' ||
    !value.version.trim() ||
    value.version.length > 64
  ) {
    throw invalidParams(`${field} must contain non-empty name and version strings`);
  }
}

export function validateModernMeta(params) {
  if (!isPlainObject(params?._meta)) throw invalidParams('params._meta is required');
  const meta = params._meta;
  const requested = meta[VERSION_KEY];
  if (typeof requested !== 'string') throw invalidParams(`${VERSION_KEY} is required`);
  if (requested !== MODERN_PROTOCOL_VERSION) {
    throw unsupportedProtocolVersion(requested, SUPPORTED_PROTOCOL_VERSIONS);
  }
  if (!isPlainObject(meta[CLIENT_CAPABILITIES_KEY])) {
    throw invalidParams(`${CLIENT_CAPABILITIES_KEY} is required and must be an object`);
  }
  if (Object.hasOwn(meta, CLIENT_INFO_KEY)) {
    validateImplementation(meta[CLIENT_INFO_KEY], CLIENT_INFO_KEY);
  }
}

export function hasModernMetadata(message) {
  const meta = message?.params?._meta;
  return isPlainObject(meta) && [VERSION_KEY, CLIENT_CAPABILITIES_KEY, CLIENT_INFO_KEY].some(key => Object.hasOwn(meta, key));
}

export function hasValidModernMetadata(message) {
  try {
    validateModernMeta(message?.params);
    return true;
  } catch {
    return false;
  }
}

function validateEnvelope(message) {
  if (
    !isPlainObject(message) ||
    message.jsonrpc !== '2.0' ||
    typeof message.method !== 'string' ||
    !message.method.length ||
    (Object.hasOwn(message, 'params') && message.params !== undefined && !isPlainObject(message.params)) ||
    Object.hasOwn(message, 'result') ||
    Object.hasOwn(message, 'error')
  ) {
    throw invalidRequest('Invalid Request');
  }
  if (Object.hasOwn(message, 'id') && !isValidRequestId(message.id)) {
    throw invalidRequest('Invalid Request');
  }
}

function validateLegacyInitialize(params) {
  if (!isPlainObject(params) || typeof params.protocolVersion !== 'string' || !params.protocolVersion.trim()) {
    throw invalidParams('initialize requires protocolVersion and capabilities');
  }
  if (!isPlainObject(params.capabilities)) {
    throw invalidParams('initialize requires capabilities object');
  }
  validateImplementation(params.clientInfo, 'clientInfo');
}

// Any legacy request may carry _meta, for example a progress token.
function hasOptionalMeta(params) {
  return params._meta === undefined || isPlainObject(params._meta);
}

function validateListParams(params, modern) {
  const p = params ?? {};
  if (!isPlainObject(p) || !onlyKeys(p, ['_meta', 'cursor']) || (!modern && !hasOptionalMeta(p))) {
    throw invalidParams('Unexpected list parameters');
  }
  if (Object.hasOwn(p, 'cursor') && p.cursor !== undefined) {
    throw invalidParams('Unknown pagination cursor');
  }
}

export function createGatewayMcpServer(options = {}) {
  const serverInfo = options.serverInfo
    ? deepFreeze({ name: String(options.serverInfo.name), version: String(options.serverInfo.version) })
    : DEFAULT_SERVER_INFO;
  const serverMeta = deepFreeze({ [SERVER_INFO_KEY]: serverInfo });
  const capabilities = deepFreeze({ tools: {}, resources: {}, prompts: {} });

  const resourceStore = options.resourceStore ?? createGatewayResourceStore(options);
  const promptStore = options.promptStore ?? createGatewayPromptStore(options);
  const baseToolRegistry = options.toolRegistry ?? createGatewayToolRegistry({
    ...options,
    resourceStore,
    promptStore,
  });
  const toolRegistry = addReviewedApiTools(baseToolRegistry, options);
  const instructions = options.instructions ??
    (toolRegistry.servesTables ? `${DEFAULT_INSTRUCTIONS} ${TABLES_INSTRUCTIONS}` : DEFAULT_INSTRUCTIONS);
  // The extension needs 2026-07-28. A host with its own package reader, such as the Worker, may not carry the skill files.
  const skillStore = createGatewaySkillStore(toolRegistry.listTools().map(tool => tool.name),
    options.readPackageText ? options.packagedSkills ?? {} : undefined);
  const modernCapabilities = skillStore ? deepFreeze({ ...capabilities, extensions: { [SKILLS_EXTENSION]: {} } }) : capabilities;

  // Default stateful session for direct handleRequest() callers when connection era isn't supplied.
  let defaultEra = 'unselected';
  let defaultLegacyPhase = 'none';

  async function dispatchModern(message, signal) {
    if (message.method === 'initialize') {
      throw methodNotFound('This MCP session is using modern stateless MCP', {
        supported: [MODERN_PROTOCOL_VERSION],
      });
    }
    const params = message.params;
    validateModernMeta(params);

    switch (message.method) {
      case 'server/discover':
        if (!onlyKeys(params, ['_meta'])) throw invalidParams('server/discover accepts only _meta');
        return {
          resultType: 'complete',
          supportedVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
          capabilities: modernCapabilities,
          _meta: serverMeta,
          instructions,
          ...LIST_CACHE,
        };
      case 'ping':
        if (!onlyKeys(params, ['_meta'])) throw invalidParams('ping accepts only _meta');
        return { resultType: 'complete', _meta: serverMeta };
      case 'tools/list':
        validateListParams(params, true);
        return {
          resultType: 'complete',
          tools: toolRegistry.listTools(),
          ...LIST_CACHE,
          _meta: serverMeta,
        };
      case 'tools/call':
        return toolRegistry.callTool(params, { signal, modern: true, serverMeta });
      case 'resources/list':
        validateListParams(params, true);
        return {
          resultType: 'complete',
          ...resourceStore.listResources({ signal }),
          ...LIST_CACHE,
          _meta: serverMeta,
        };
      case 'resources/templates/list':
        validateListParams(params, true);
        return {
          resultType: 'complete',
          ...resourceStore.listResourceTemplates({ signal }),
          ...LIST_CACHE,
          _meta: serverMeta,
        };
      case 'resources/read':
        return {
          resultType: 'complete',
          ...(await (skillStore && String(params.uri).startsWith('skill://') && onlyKeys(params, ['uri', '_meta'])
            ? skillStore.read(params.uri)
            : resourceStore.readResource(params, { signal }))),
          ...READ_CACHE,
          _meta: serverMeta,
        };
      case 'prompts/list':
        validateListParams(params, true);
        return {
          resultType: 'complete',
          ...(await promptStore.listPrompts({ signal })),
          ...LIST_CACHE,
          _meta: serverMeta,
        };
      case 'prompts/get':
        return {
          resultType: 'complete',
          ...(await promptStore.getPrompt(params, { signal })),
          _meta: serverMeta,
        };
      case 'skills/list':
        if (!skillStore) throw methodNotFound('Method not found');
        validateListParams(params, true);
        return { resultType: 'complete', skills: await skillStore.list(), ...LIST_CACHE, _meta: serverMeta };
      case 'skills/get':
        if (!skillStore) throw methodNotFound('Method not found');
        if (!onlyKeys(params, ['uri', '_meta'])) throw invalidParams('skills/get accepts only uri');
        return { resultType: 'complete', skill: await skillStore.get(params.uri), ...LIST_CACHE, _meta: serverMeta };
      default:
        throw methodNotFound('Method not found');
    }
  }

  async function dispatchLegacy(message, { allowInitialize, legacyReady, signal }) {
    const params = message.params ?? {};
    if (message.method === 'initialize') {
      if (!allowInitialize) throw invalidRequest('Legacy session is already initialized');
      validateLegacyInitialize(params);
      return {
        protocolVersion: LEGACY_PROTOCOL_VERSION,
        capabilities,
        serverInfo,
        instructions,
      };
    }
    if (message.method === 'ping') {
      if (!onlyKeys(params, ['_meta']) || !hasOptionalMeta(params)) throw invalidParams('ping accepts only _meta');
      return {};
    }
    if (!legacyReady) {
      throw invalidRequest('Legacy initialization is not complete');
    }
    switch (message.method) {
      case 'tools/list':
        validateListParams(params, false);
        return { tools: toolRegistry.listTools() };
      case 'tools/call':
        return toolRegistry.callTool(params, { signal, modern: false });
      case 'resources/list':
        validateListParams(params, false);
        return resourceStore.listResources({ signal });
      case 'resources/templates/list':
        validateListParams(params, false);
        return resourceStore.listResourceTemplates({ signal });
      case 'resources/read':
        return resourceStore.readResource(params, { signal });
      case 'prompts/list':
        validateListParams(params, false);
        return promptStore.listPrompts({ signal });
      case 'prompts/get':
        return promptStore.getPrompt(params, { signal });
      default:
        throw methodNotFound('Method not found');
    }
  }

  async function handleRequest(message, callOptions = {}) {
    let id;
    const explicitEra = callOptions.era;
    try {
      validateEnvelope(message);
      if (!Object.hasOwn(message, 'id')) {
        if (explicitEra === undefined && message.method === 'notifications/initialized') {
          if (defaultEra === 'legacy' && defaultLegacyPhase === 'responded') defaultLegacyPhase = 'ready';
        }
        return null;
      }
      id = message.id;
      const signal = callOptions.signal;
      signal?.throwIfAborted?.();

      if (explicitEra !== undefined) {
        const result = explicitEra === 'legacy'
          ? await dispatchLegacy(message, {
              allowInitialize: Boolean(callOptions.allowInitialize),
              legacyReady: Boolean(callOptions.legacyReady),
              signal,
            })
          : await dispatchModern(message, signal);
        return formatRpcSuccess(id, result);
      }

      if (defaultEra === 'unselected') {
        if (message.method === 'initialize') defaultEra = 'legacy';
        else if (hasModernMetadata(message)) defaultEra = 'modern';
      } else if (defaultEra === 'legacy' && hasModernMetadata(message)) {
        throw invalidRequest('Modern and legacy MCP cannot be interleaved in one session');
      }

      if (defaultEra === 'legacy') {
        const allowInit = message.method === 'initialize' &&
          (defaultLegacyPhase === 'none' || defaultLegacyPhase === 'failed');
        if (allowInit) defaultLegacyPhase = 'pending';
        try {
          const result = await dispatchLegacy(message, {
            allowInitialize: allowInit,
            legacyReady: defaultLegacyPhase === 'ready',
            signal,
          });
          if (allowInit) defaultLegacyPhase = 'responded';
          return formatRpcSuccess(id, result);
        } catch (err) {
          if (allowInit) defaultLegacyPhase = 'failed';
          throw err;
        }
      }

      const result = await dispatchModern(message, signal);
      return formatRpcSuccess(id, result);
    } catch (error) {
      if (isAbortError(error)) throw error;
      // Only unexpected failures reach here without a protocol code; their detail never goes to the caller.
      if (!Number.isInteger(error?.code)) callOptions.onInternalError?.(error);
      return formatRpcError(id, error);
    }
  }

  return Object.freeze({
    serverInfo,
    serverMeta,
    capabilities,
    resourceStore,
    promptStore,
    toolRegistry,
    handleRequest,
    listTools: () => toolRegistry.listTools(),
    listResources: opts => resourceStore.listResources(opts),
    listResourceTemplates: opts => resourceStore.listResourceTemplates(opts),
    listPrompts: opts => promptStore.listPrompts(opts),
    callTool: (name, args = {}, opts = {}) => toolRegistry.executeRaw(name, args, opts),
  });
}
