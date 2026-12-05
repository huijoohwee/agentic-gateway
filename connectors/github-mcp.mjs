// Offline + guarded local stdio connector for GitHub's official FOSS MCP server
// (github/github-mcp-server, MIT, installed via `brew install github-mcp-server`).
// The host owns credentials, $0 hard-cap reservations, and execution grants.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

export const GITHUB_MCP_PROVIDER = 'github';
export const GITHUB_MCP_BINARY = 'github-mcp-server';
export const GITHUB_MCP_HOMEBREW_FORMULA = 'github-mcp-server';
export const GITHUB_MCP_REPOSITORY = 'https://github.com/github/github-mcp-server';
export const GITHUB_MCP_LICENSE = 'MIT';
export const GITHUB_MCP_PROTOCOL_VERSION = '2025-11-25';
export const GITHUB_MCP_TOKEN_ENV = 'GITHUB_PERSONAL_ACCESS_TOKEN';
export const GITHUB_MCP_MAX_BYTES = 480_000;

export const GITHUB_MCP_TOOLSETS = Object.freeze([
  'actions',
  'code_quality',
  'code_security',
  'context',
  'copilot',
  'copilot_automations',
  'copilot_issue_intents',
  'dependabot',
  'discussions',
  'gists',
  'git',
  'governance',
  'issues',
  'labels',
  'notifications',
  'orgs',
  'projects',
  'pull_requests',
  'repos',
  'secret_protection',
  'security_advisories',
  'stargazers',
  'users',
]);

// Safe read-only default excludes Copilot toolsets to keep $0/FOSS boundaries explicit.
export const GITHUB_MCP_DEFAULT_TOOLSETS = Object.freeze([
  'context',
  'issues',
  'pull_requests',
  'repos',
  'users',
]);

export const GITHUB_MCP_PAID_RISK_TOOLSETS = Object.freeze([
  'copilot',
  'copilot_automations',
  'copilot_issue_intents',
]);

export const githubMcp = Object.freeze({
  provider: GITHUB_MCP_PROVIDER,
  binary: GITHUB_MCP_BINARY,
  homebrewFormula: GITHUB_MCP_HOMEBREW_FORMULA,
  repository: GITHUB_MCP_REPOSITORY,
  license: GITHUB_MCP_LICENSE,
  transport: 'stdio',
  protocolVersion: GITHUB_MCP_PROTOCOL_VERSION,
  tokenEnv: GITHUB_MCP_TOKEN_ENV,
  defaultReadOnly: true,
  defaultToolsets: GITHUB_MCP_DEFAULT_TOOLSETS,
  toolsets: GITHUB_MCP_TOOLSETS,
  paidRiskToolsets: GITHUB_MCP_PAID_RISK_TOOLSETS,
  costUsd: 0,
});

const TOOLSET_SET = new Set(GITHUB_MCP_TOOLSETS);
const PAID_RISK_SET = new Set(GITHUB_MCP_PAID_RISK_TOOLSETS);
const BARE_BINARY = /^[A-Za-z0-9._-]{1,128}$/;
const ABS_BINARY = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
const SERVER_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const TOKEN_VALUE = /^[!-~]{1,4096}$/;
const ALLOWED_METHODS = new Set(['initialize', 'tools/list', 'tools/call']);
const OPTION_KEYS = Object.freeze([
  'binary',
  'serverName',
  'toolsets',
  'tools',
  'excludeTools',
  'readOnly',
  'lockdownMode',
  'host',
  'tokenEnv',
  'contentWindowSize',
  'allowCopilotToolsets',
]);
const BINDING_KEYS = Object.freeze([...OPTION_KEYS, 'reserve', 'clientInfo']);
const ENCODER = new TextEncoder();

function reject(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

function plain(value, code = 'MCP_UNEXPECTED_FIELDS') {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    reject(code);
  }
  return value;
}

function exactKeys(value, allowed, code = 'MCP_UNEXPECTED_FIELDS') {
  plain(value, code);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) reject(code);
  }
  return value;
}

function validateBinary(binary) {
  if (typeof binary !== 'string' || binary.length === 0 || binary.length > 512) {
    reject('MCP_INVALID_BINARY');
  }
  if (BARE_BINARY.test(binary) && binary !== '.' && binary !== '..') return binary;
  if (ABS_BINARY.test(binary) && !binary.split('/').includes('..') && !binary.split('/').includes('.')) {
    return binary;
  }
  reject('MCP_INVALID_BINARY');
}

function validateHost(host) {
  if (typeof host !== 'string' || host.trim() !== host || host.length === 0 || host.length > 256) {
    reject('MCP_INVALID_HOST');
  }
  let parsed;
  try {
    parsed = new URL(host);
  } catch {
    reject('MCP_INVALID_HOST');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    (parsed.pathname !== '/' && parsed.pathname !== '') ||
    parsed.search ||
    parsed.hash
  ) {
    reject('MCP_INVALID_HOST');
  }
  return parsed.origin;
}

function validateToolList(list, code) {
  if (!Array.isArray(list) || list.length === 0 || list.length > 64) reject(code);
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (!Object.hasOwn(list, i)) reject(code);
    const name = list[i];
    if (typeof name !== 'string' || !TOOL_NAME.test(name) || seen.has(name)) reject(code);
    seen.add(name);
    out.push(name);
  }
  return Object.freeze(out);
}

function validateToolsets(toolsets, allowCopilotToolsets) {
  if (!Array.isArray(toolsets) || toolsets.length === 0 || toolsets.length > GITHUB_MCP_TOOLSETS.length) {
    reject('MCP_INVALID_TOOLSETS');
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < toolsets.length; i++) {
    if (!Object.hasOwn(toolsets, i)) reject('MCP_INVALID_TOOLSETS');
    const name = toolsets[i];
    if (typeof name !== 'string' || !TOOLSET_SET.has(name) || seen.has(name)) {
      reject('MCP_INVALID_TOOLSETS');
    }
    if (PAID_RISK_SET.has(name) && !allowCopilotToolsets) {
      reject('MCP_COPILOT_TOOLSET_UNAPPROVED');
    }
    seen.add(name);
    out.push(name);
  }
  return Object.freeze(out);
}

export function validateGitHubMcpOptions(options = {}) {
  exactKeys(options, OPTION_KEYS);
  const readOnly = Object.hasOwn(options, 'readOnly') ? options.readOnly : true;
  if (typeof readOnly !== 'boolean') reject('MCP_INVALID_OPTIONS');
  const lockdownMode = Object.hasOwn(options, 'lockdownMode') ? options.lockdownMode : false;
  if (typeof lockdownMode !== 'boolean') reject('MCP_INVALID_OPTIONS');
  const allowCopilotToolsets = Object.hasOwn(options, 'allowCopilotToolsets')
    ? options.allowCopilotToolsets
    : false;
  if (typeof allowCopilotToolsets !== 'boolean') reject('MCP_INVALID_OPTIONS');
  const binary = Object.hasOwn(options, 'binary') ? validateBinary(options.binary) : GITHUB_MCP_BINARY;
  const serverName = Object.hasOwn(options, 'serverName') ? options.serverName : GITHUB_MCP_PROVIDER;
  if (typeof serverName !== 'string' || !SERVER_NAME.test(serverName)) reject('MCP_INVALID_SERVER_NAME');
  const tokenEnv = Object.hasOwn(options, 'tokenEnv') ? options.tokenEnv : GITHUB_MCP_TOKEN_ENV;
  if (typeof tokenEnv !== 'string' || !ENV_NAME.test(tokenEnv)) reject('MCP_INVALID_TOKEN_ENV');
  const toolsets = Object.hasOwn(options, 'toolsets')
    ? validateToolsets(options.toolsets, allowCopilotToolsets)
    : GITHUB_MCP_DEFAULT_TOOLSETS;
  const tools = Object.hasOwn(options, 'tools') ? validateToolList(options.tools, 'MCP_INVALID_TOOLS') : null;
  const excludeTools = Object.hasOwn(options, 'excludeTools')
    ? validateToolList(options.excludeTools, 'MCP_INVALID_EXCLUDE_TOOLS')
    : null;
  const host = Object.hasOwn(options, 'host') ? validateHost(options.host) : null;
  let contentWindowSize = null;
  if (Object.hasOwn(options, 'contentWindowSize')) {
    const size = options.contentWindowSize;
    if (!Number.isSafeInteger(size) || size < 1 || size > 100_000) reject('MCP_INVALID_OPTIONS');
    contentWindowSize = size;
  }
  return Object.freeze({
    binary,
    serverName,
    toolsets,
    tools,
    excludeTools,
    readOnly,
    lockdownMode,
    host,
    tokenEnv,
    contentWindowSize,
    allowCopilotToolsets,
  });
}

export function buildGitHubMcpStdioArgs(options = {}) {
  const cfg = validateGitHubMcpOptions(options);
  const args = ['stdio', '--toolsets=' + cfg.toolsets.join(',')];
  if (cfg.readOnly) args.push('--read-only');
  if (cfg.lockdownMode) args.push('--lockdown-mode');
  if (cfg.tools) args.push('--tools=' + cfg.tools.join(','));
  if (cfg.excludeTools) args.push('--exclude-tools=' + cfg.excludeTools.join(','));
  if (cfg.host) args.push('--gh-host=' + cfg.host);
  if (cfg.contentWindowSize !== null) args.push('--content-window-size=' + cfg.contentWindowSize);
  return Object.freeze(args);
}

export function githubMcpClientConfig(options = {}) {
  const cfg = validateGitHubMcpOptions(options);
  const args = buildGitHubMcpStdioArgs(options);
  const env = Object.freeze({
    [cfg.tokenEnv]: '${' + cfg.tokenEnv + '}',
    ...(cfg.host ? { GITHUB_HOST: cfg.host } : {}),
  });
  return Object.freeze({
    provider: GITHUB_MCP_PROVIDER,
    transport: 'stdio',
    protocolVersion: GITHUB_MCP_PROTOCOL_VERSION,
    readOnly: cfg.readOnly,
    lockdownMode: cfg.lockdownMode,
    toolsets: cfg.toolsets,
    install: Object.freeze({
      manager: 'homebrew',
      formula: GITHUB_MCP_HOMEBREW_FORMULA,
      command: Object.freeze(['brew', 'install', GITHUB_MCP_HOMEBREW_FORMULA]),
      repository: GITHUB_MCP_REPOSITORY,
      license: GITHUB_MCP_LICENSE,
    }),
    mcpServers: Object.freeze({
      [cfg.serverName]: Object.freeze({
        command: cfg.binary,
        args,
        env,
      }),
    }),
  });
}

export function buildGitHubMcpWireRequest(frame) {
  exactKeys(frame, ['id', 'method', 'params']);
  const { id, method } = frame;
  const validId =
    (Number.isSafeInteger(id) && id >= 0) ||
    (typeof id === 'string' && id.length > 0 && id.length <= 128 && !/[\u0000-\u001f\u007f]/.test(id));
  if (!validId) reject('MCP_INVALID_REQUEST_ID');
  if (typeof method !== 'string' || !ALLOWED_METHODS.has(method)) reject('MCP_UNSUPPORTED_METHOD');
  const params = Object.hasOwn(frame, 'params') ? plain(frame.params, 'MCP_INVALID_ARGUMENTS') : {};
  const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
  if (ENCODER.encode(payload).byteLength > GITHUB_MCP_MAX_BYTES) reject('MCP_REQUEST_TOO_LARGE');
  return payload + '\n';
}

export function parseGitHubMcpWireReply(line, expectedId) {
  if (typeof line !== 'string') reject('MCP_INVALID_RESPONSE');
  if (ENCODER.encode(line).byteLength > GITHUB_MCP_MAX_BYTES) reject('MCP_RESPONSE_TOO_LARGE');
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    reject('MCP_INVALID_RESPONSE');
  }
  plain(message, 'MCP_INVALID_RESPONSE');
  if (message.jsonrpc !== '2.0') reject('MCP_INVALID_RESPONSE');
  if (
    !Object.hasOwn(message, 'id') &&
    typeof message.method === 'string' &&
    message.method.startsWith('notifications/')
  ) {
    return undefined;
  }
  if (
    message.id !== expectedId ||
    Object.hasOwn(message, 'method') ||
    Object.hasOwn(message, 'result') === Object.hasOwn(message, 'error')
  ) {
    reject('MCP_RESPONSE_CONFLICT');
  }
  if (Object.hasOwn(message, 'error')) {
    throw Object.assign(new Error('MCP_RPC_ERROR'), { code: 'MCP_RPC_ERROR', cause: message.error });
  }
  if (!message.result || typeof message.result !== 'object' || Array.isArray(message.result)) {
    reject('MCP_INVALID_RESULT');
  }
  return message.result;
}

function validateClientInfo(clientInfo) {
  exactKeys(clientInfo, ['name', 'version'], 'MCP_INVALID_OPTIONS');
  const { name, version } = clientInfo;
  if (
    typeof name !== 'string' || !name.trim() || name.length > 64 ||
    typeof version !== 'string' || !version.trim() || version.length > 32
  ) {
    reject('MCP_INVALID_OPTIONS');
  }
  return Object.freeze({ name, version });
}

function validateGrant(grant, effect, readOnly) {
  if (
    !grant ||
    grant.effect !== effect ||
    grant.freeTier !== true ||
    grant.providerHardCapUsd !== 0 ||
    grant.reservedCalls !== 1
  ) {
    reject('MCP_ZERO_COST_RESERVATION_REQUIRED');
  }
  if (!readOnly && grant.writeApproved !== true) {
    reject('MCP_WRITE_APPROVAL_REQUIRED');
  }
  const remainingMs = grant.expiresAt - Date.now();
  if (!Number.isSafeInteger(grant.expiresAt) || remainingMs <= 0) {
    reject('MCP_RESERVATION_EXPIRED');
  }
  if (typeof grant.token !== 'string' || !TOKEN_VALUE.test(grant.token)) {
    reject('MCP_TOKEN_REQUIRED');
  }
  return remainingMs;
}

function runStdioSession({ spawnImpl, binary, args, env, clientInfo, request, timeoutMs, signal }) {
  return new Promise((resolve, rejectPromise) => {
    let settled = false;
    let totalBytes = 0;
    let pending = '';
    const initId = 'init-' + randomUUID();
    const reqId = 'req-' + randomUUID();
    let stage = 'init';
    const child = spawnImpl(binary, args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      try { child.stdin?.end(); } catch {}
      try { child.kill?.('SIGTERM'); } catch {}
    };
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) rejectPromise(error);
      else resolve(value);
    };
    const onAbort = () => finish(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => {
      finish(Object.assign(new Error('MCP_TIMEOUT'), { code: 'MCP_TIMEOUT' }));
    }, timeoutMs);
    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    child.on?.('error', err => {
      finish(Object.assign(new Error('MCP_SPAWN_ERROR'), { code: 'MCP_SPAWN_ERROR', cause: err }));
    });
    child.stdin?.on?.('error', err => {
      finish(Object.assign(new Error('MCP_STDIN_ERROR'), { code: 'MCP_STDIN_ERROR', cause: err }));
    });
    child.on?.('exit', (code, exitSignal) => {
      if (!settled) {
        finish(Object.assign(new Error('MCP_PROCESS_EXITED'), {
          code: 'MCP_PROCESS_EXITED', exitCode: code, signal: exitSignal,
        }));
      }
    });
    child.stdout?.on('data', chunk => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      totalBytes += buf.byteLength;
      if (totalBytes > GITHUB_MCP_MAX_BYTES) {
        finish(Object.assign(new Error('MCP_RESPONSE_TOO_LARGE'), { code: 'MCP_RESPONSE_TOO_LARGE' }));
        return;
      }
      pending += buf.toString('utf8');
      let nl;
      while ((nl = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, nl).replace(/\r$/, '');
        pending = pending.slice(nl + 1);
        if (!line) continue;
        try {
          if (stage === 'init') {
            const initResult = parseGitHubMcpWireReply(line, initId);
            if (initResult === undefined) continue;
            stage = 'request';
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');
            child.stdin.write(buildGitHubMcpWireRequest({ id: reqId, method: request.method, params: request.params }));
          } else {
            const result = parseGitHubMcpWireReply(line, reqId);
            if (result === undefined) continue;
            if (request.method === 'tools/list' && !Array.isArray(result.tools)) {
              reject('MCP_INVALID_RESULT');
            }
            if (request.method === 'tools/call' && !Array.isArray(result.content)) {
              reject('MCP_INVALID_RESULT');
            }
            finish(null, result);
            return;
          }
        } catch (err) {
          finish(err);
          return;
        }
      }
    });
    try {
      child.stdin.write(buildGitHubMcpWireRequest({
        id: initId,
        method: 'initialize',
        params: {
          protocolVersion: GITHUB_MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo,
        },
      }));
    } catch (err) {
      finish(err);
    }
  });
}

export function createGitHubMcpClient(binding, options = {}) {
  exactKeys(binding, BINDING_KEYS);
  if (typeof binding.reserve !== 'function') reject('MCP_RESERVATION_REQUIRED');
  exactKeys(options, ['spawnImpl', 'pathEnv', 'timeoutMs']);
  const spawnImpl = Object.hasOwn(options, 'spawnImpl') ? options.spawnImpl : spawn;
  if (typeof spawnImpl !== 'function') reject('MCP_INVALID_HOST');
  const pathEnv = Object.hasOwn(options, 'pathEnv') ? options.pathEnv : (process.env.PATH ?? '');
  if (typeof pathEnv !== 'string') reject('MCP_INVALID_HOST');
  const timeoutMs = Object.hasOwn(options, 'timeoutMs') ? options.timeoutMs : 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) reject('MCP_INVALID_OPTIONS');

  const optionInput = {};
  for (const key of OPTION_KEYS) {
    if (Object.hasOwn(binding, key)) optionInput[key] = binding[key];
  }
  const cfg = validateGitHubMcpOptions(optionInput);
  const args = buildGitHubMcpStdioArgs(optionInput);
  const clientInfo = Object.hasOwn(binding, 'clientInfo')
    ? validateClientInfo(binding.clientInfo)
    : Object.freeze({ name: 'agentic-gateway', version: '0.1.0' });
  const allowedTools = cfg.tools ? new Set(cfg.tools) : null;
  const excludedTools = cfg.excludeTools ? new Set(cfg.excludeTools) : null;

  async function dispatch(method, tool, params, signal) {
    const argumentsJson = JSON.stringify(params);
    if (ENCODER.encode(argumentsJson).byteLength > GITHUB_MCP_MAX_BYTES) reject('MCP_REQUEST_TOO_LARGE');
    const effect = Object.freeze({
      provider: GITHUB_MCP_PROVIDER,
      transport: 'stdio',
      binary: cfg.binary,
      readOnly: cfg.readOnly,
      lockdownMode: cfg.lockdownMode,
      toolsets: cfg.toolsets,
      host: cfg.host,
      method,
      tool,
      argumentsJson,
    });
    signal?.throwIfAborted();
    const grant = await binding.reserve(effect);
    const remainingMs = validateGrant(grant, effect, cfg.readOnly);
    signal?.throwIfAborted();
    const env = {
      PATH: pathEnv,
      [cfg.tokenEnv]: grant.token,
      ...(cfg.host ? { GITHUB_HOST: cfg.host } : {}),
    };
    return runStdioSession({
      spawnImpl,
      binary: cfg.binary,
      args,
      env,
      clientInfo,
      request: { method, params },
      timeoutMs: Math.min(timeoutMs, remainingMs),
      signal,
    });
  }

  async function listTools({ signal } = {}) {
    return dispatch('tools/list', null, {}, signal);
  }

  async function callTool(request, { signal } = {}) {
    exactKeys(request, ['tool', 'arguments']);
    const { tool } = request;
    if (typeof tool !== 'string' || !TOOL_NAME.test(tool)) reject('MCP_UNSUPPORTED_TOOL');
    if (allowedTools && !allowedTools.has(tool)) reject('MCP_UNSUPPORTED_TOOL');
    if (excludedTools && excludedTools.has(tool)) reject('MCP_UNSUPPORTED_TOOL');
    const toolArgs = Object.hasOwn(request, 'arguments')
      ? plain(request.arguments, 'MCP_INVALID_ARGUMENTS')
      : {};
    const frozenArgs = JSON.parse(JSON.stringify(toolArgs));
    return dispatch('tools/call', tool, { name: tool, arguments: frozenArgs }, signal);
  }

  return Object.freeze({
    describe: () => Object.freeze({ ...cfg, args }),
    listTools,
    callTool,
  });
}
