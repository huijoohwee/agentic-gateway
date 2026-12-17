// MCP Core execution-backend adapter (ADR-4, design D1–D6,
// docs/mcp-core-backend-design-alibaba-cloud-core.md). Bridges the plugin's
// bundled remote MCP Core server behind the same shared registry + fail-closed
// tier gate as the host CLI bridge. Credential boundary (D2): the MCP Core
// server is remote and server-side-credentialed; the operator establishes the
// connection out-of-band. This adapter passes tool payloads only — it never
// holds, reads, or projects credentials, and refuses secret-bearing payloads.
//
// The transport is injectable (`mcpCallImpl`) so the gate, allowlist, refusal
// codes, async/approval model, and chargeable gate are proven with mocked MCP
// transport (MCP-V1–V5). The default stdio transport is operator-connection
// gated; a live rehearsal is MCP-V6 under separate operator connection authority.

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { ALIBABA_CLOUD_CORE_BACKENDS } from './alibaba-cloud-core-backend.mjs';

export const ALIBABA_CLOUD_CORE_MCP_PROVIDER = 'alibaba-cloud-core';
export const ALIBABA_CLOUD_CORE_MCP_BACKEND = ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE;
export const ALIBABA_CLOUD_CORE_MCP_ENABLE_ENV = 'AGENTIC_GATEWAY_ENABLE_MCP_CORE';
export const ALIBABA_CLOUD_CORE_MCP_COMMAND_ENV = 'AGENTIC_GATEWAY_ALIBABA_MCP_COMMAND';
export const ALIBABA_CLOUD_CORE_MCP_ARGS_ENV = 'AGENTIC_GATEWAY_ALIBABA_MCP_ARGS';
export const ALIBABA_CLOUD_CORE_MCP_WIRE_PREFIX = 'AlibabaCloud___';

const MAX_BUFFER = 512_000;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 300_000;
const SECRET_KEY_PATTERN = /(?:key|secret|token|password|credential)/i;
const SECRET_COMMAND_PATTERN = /(?:--access-key-secret|--access-key-id|--security-token|--password|AccessKeySecret|AccessKeyId)/i;
const SHELL_META_PATTERN = /[|&;<>`$\n\r(){}\\]/;
const READ_ONLY_VERB_PATTERN = /^(?:Describe|List|Get|Query|Search)[A-Za-z0-9]*$/;
const PROCESS_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const REVISION_PATTERN = /^[0-9a-f]{40}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const REGION_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const PROFILE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_ESTIMATE_TTL_MS = 900_000;
const COST_NATURES = Object.freeze(['PAY_NOW', 'FUTURE', 'REFUND', 'FREE', 'NOT_QUOTABLE']);
const MAX_POLL_ITERATIONS = 20;

// Read-only remote allowlist — first increment (design D6). Discovery/docs are
// read-only REMOTE (gated Tier 2), never the $0 offline Tier 1 surface. CallCLI
// is admitted only for read-only commands; GetTask polls an existing process.
const MCP_READ_ONLY_CATALOG = Object.freeze({
  ListProducts: Object.freeze({ payload: 'none' }),
  SearchApis: Object.freeze({ payload: 'query' }),
  GetApiDefinition: Object.freeze({ payload: 'apiDefinition' }),
  SearchDocuments: Object.freeze({ payload: 'query' }),
  CallCLI: Object.freeze({ payload: 'readOnlyCommand' }),
  GetTask: Object.freeze({ payload: 'getTask' }),
});

// Separate chargeable allowlist (design D4/D6): first single admission RunIaC.
// plan is preview-only; apply/destroy ride the full recorded-estimate + approval
// gate. RunScript is a later admission and is NOT allowlisted here.
const MCP_CHARGEABLE_CATALOG = Object.freeze({
  RunIaC: Object.freeze({ product: 'iac', api: 'RunIaC', actions: Object.freeze(['plan', 'apply', 'destroy']) }),
});

export const alibabaCloudCoreMcpTools = Object.freeze(Object.keys(MCP_READ_ONLY_CATALOG));
export const alibabaCloudCoreMcpChargeableTools = Object.freeze(Object.keys(MCP_CHARGEABLE_CATALOG));

export const MCP_NEXT_ACTIONS = Object.freeze({
  NONE: 'None',
  CALL_GET_TASK: 'CallGetTask',
  CALL_GET_TASK_AGAIN: 'CallGetTaskAgain',
  STOP: 'Stop',
  INSPECT_ERROR: 'InspectError',
});
export const MCP_TERMINAL_TASK_STATES = Object.freeze(['Succeeded', 'Failed', 'ApprovalRejected', 'ApprovalExpired', 'Stopped', 'Expired']);

function reject(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

function plain(value, code = 'ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS') {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) reject(code);
  return value;
}

function cleanText(value, max, code = 'ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value.trim();
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isMcpCoreEnabled(enableMcpCore, env) {
  if (enableMcpCore === true) return true;
  const flag = env?.[ALIBABA_CLOUD_CORE_MCP_ENABLE_ENV];
  return flag === '1' || flag === 'true';
}

function guardSecretArguments(rawArgs) {
  const args = plain(rawArgs);
  for (const key of Object.keys(args)) {
    if (SECRET_KEY_PATTERN.test(key)) {
      reject('ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN', `Argument "${key}" looks like credential material; MCP Core credentials stay server-side and operator-owned`);
    }
  }
  return args;
}

function wireName(tool) {
  return `${ALIBABA_CLOUD_CORE_MCP_WIRE_PREFIX}${tool}`;
}

function buildMcpPayload(tool, rawArgs) {
  const meta = MCP_READ_ONLY_CATALOG[tool];
  const args = guardSecretArguments(rawArgs);
  if (meta.payload === 'none') {
    if (Object.keys(args).length > 0) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', `${tool} takes no arguments`);
    return {};
  }
  if (meta.payload === 'query') {
    return { query: cleanText(args.query, 512) };
  }
  if (meta.payload === 'apiDefinition') {
    return { product: cleanText(args.product, 64), api: cleanText(args.api, 128) };
  }
  if (meta.payload === 'readOnlyCommand') {
    const command = cleanText(args.command, 4_096);
    if (!command.startsWith('aliyun ')) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'CallCLI command must start with "aliyun "');
    if (SHELL_META_PATTERN.test(command)) reject('ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN', 'CallCLI command must not contain shell metacharacters or variable expansion');
    if (SECRET_COMMAND_PATTERN.test(command)) reject('ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN', 'CallCLI command must not carry credential flags');
    const tokens = command.split(/\s+/);
    const api = tokens[2];
    if (tokens.length < 3 || !READ_ONLY_VERB_PATTERN.test(api)) {
      reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', 'CallCLI is admitted only for read-only commands (Describe/List/Get/Query/Search)');
    }
    return { command };
  }
  if (meta.payload === 'getTask') {
    const processID = cleanText(args.processID, 128);
    if (!PROCESS_ID_PATTERN.test(processID)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'Invalid processID');
    const payload = { processID };
    if (args.waitTimeoutSeconds !== undefined) {
      if (!Number.isSafeInteger(args.waitTimeoutSeconds) || args.waitTimeoutSeconds < 1 || args.waitTimeoutSeconds > 30) {
        reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'waitTimeoutSeconds must be an integer in [1,30]');
      }
      payload.waitTimeoutSeconds = args.waitTimeoutSeconds;
    }
    if (args.pollIntervalSeconds !== undefined) {
      if (!Number.isSafeInteger(args.pollIntervalSeconds) || args.pollIntervalSeconds < 1 || args.pollIntervalSeconds > 10) {
        reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'pollIntervalSeconds must be an integer in [1,10]');
      }
      payload.pollIntervalSeconds = args.pollIntervalSeconds;
    }
    return payload;
  }
  reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', `Unknown payload contract for ${tool}`);
}

// Default stdio MCP transport: spawn the operator-configured MCP Core server
// command and issue one JSON-RPC tools/call after the initialize handshake. The
// Gateway passes the tool payload only; credentials live in the operator's
// server-side connection, never here. Injectable for mocked-transport proofs.
async function nodeMcpCall(wireTool, payload, { timeoutMs = DEFAULT_TIMEOUT_MS, signal, env = process.env } = {}) {
  const command = typeof env?.[ALIBABA_CLOUD_CORE_MCP_COMMAND_ENV] === 'string' && env[ALIBABA_CLOUD_CORE_MCP_COMMAND_ENV].trim()
    ? env[ALIBABA_CLOUD_CORE_MCP_COMMAND_ENV].trim() : 'uvx';
  const args = typeof env?.[ALIBABA_CLOUD_CORE_MCP_ARGS_ENV] === 'string' && env[ALIBABA_CLOUD_CORE_MCP_ARGS_ENV].trim()
    ? env[ALIBABA_CLOUD_CORE_MCP_ARGS_ENV].trim().split(/\s+/) : ['alibabacloud.mcp-proxy@latest'];
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  let settled = false;
  return new Promise((resolve, promiseReject) => {
    const timer = setTimeout(() => finish(Object.assign(new Error('MCP Core transport timed out'), { code: 'ALIBABA_CLOUD_CORE_MCP_TIMEOUT' })), timeoutMs);
    const onAbort = () => finish(Object.assign(new Error('MCP Core call aborted'), { code: 'ALIBABA_CLOUD_CORE_MCP_ABORTED' }));
    signal?.addEventListener?.('abort', onAbort, { once: true });
    function finish(error, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      child.kill('SIGKILL');
      if (error) promiseReject(error); else resolve(value);
    }
    child.on('error', error => finish(Object.assign(new Error('MCP Core server command is unavailable on the host'), { code: 'ALIBABA_CLOUD_CORE_MCP_TRANSPORT_UNAVAILABLE', cause: error })));
    child.stdout.on('data', chunk => {
      buffer += chunk.toString('utf8');
      if (Buffer.byteLength(buffer) > MAX_BUFFER) return finish(Object.assign(new Error('MCP Core response exceeded the buffer cap'), { code: 'ALIBABA_CLOUD_CORE_MCP_RESPONSE_TOO_LARGE' }));
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1 && message.result) {
          child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
          child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: wireTool, arguments: payload } })}\n`);
        } else if (message.id === 2) {
          if (message.error) return finish(Object.assign(new Error(message.error.message ?? 'MCP Core tool call failed'), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_ERROR' }));
          const content = message.result?.content;
          const text = Array.isArray(content) ? content.find(part => part?.type === 'text')?.text : undefined;
          let data = message.result;
          if (typeof text === 'string') { try { data = JSON.parse(text); } catch { data = { text }; } }
          finish(null, data);
        }
      }
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'agentic-gateway', version: '0.1.0' } } })}\n`);
  });
}

async function runMcp(wireTool, payload, { timeoutMs, signal, env }, mcpCallImpl) {
  const startedAt = Date.now();
  const boundedTimeout = Number.isSafeInteger(timeoutMs) ? Math.min(Math.max(timeoutMs, 1), MAX_TIMEOUT_MS) : DEFAULT_TIMEOUT_MS;
  try {
    const data = await mcpCallImpl(wireTool, payload, { timeoutMs: boundedTimeout, signal, env });
    const stdoutBytes = Buffer.byteLength(JSON.stringify(data ?? null));
    return { data, costLog: { durationMs: Date.now() - startedAt, stdoutBytes, exitCode: 0, dispatched: true } };
  } catch (error) {
    const costLog = { durationMs: Date.now() - startedAt, dispatched: true };
    if (typeof error?.code === 'string' && error.code.startsWith('ALIBABA_CLOUD_CORE_MCP_')) throw Object.assign(error, { costLog });
    throw Object.assign(new Error('MCP Core tool call failed'), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_ERROR', costLog });
  }
}

export function describeAlibabaCloudCoreMcpTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(MCP_READ_ONLY_CATALOG, tool)) {
    reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', `Unknown MCP Core read-only tool: ${tool}`);
  }
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_MCP_PROVIDER,
    backend: ALIBABA_CLOUD_CORE_MCP_BACKEND,
    tool,
    wireTool: wireName(tool),
    readOnly: true,
    remote: true,
    offline: false,
    credentialBoundary: 'remote MCP Core service; operator-configured connection out-of-band; the adapter passes payloads only',
  });
}

export async function callAlibabaCloudCoreMcpTool({
  tool,
  arguments: rawArgs = {},
  confirmCall,
  enableMcpCore,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  mcpCallImpl = nodeMcpCall,
  signal,
} = {}) {
  if (!isMcpCoreEnabled(enableMcpCore, env)) {
    reject('ALIBABA_CLOUD_CORE_MCP_BACKEND_NOT_ENABLED', 'The MCP Core backend is opt-in; set enableMcpCore=true or AGENTIC_GATEWAY_ENABLE_MCP_CORE=1');
  }
  if (confirmCall !== true) {
    reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED', 'Set confirmCall=true before any remote MCP Core dispatch');
  }
  if (typeof tool !== 'string' || !Object.hasOwn(MCP_READ_ONLY_CATALOG, tool)) {
    reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', `Tool "${tool}" is not on the MCP Core read-only allowlist`);
  }
  const payload = buildMcpPayload(tool, rawArgs);
  signal?.throwIfAborted?.();
  const { data, costLog } = await runMcp(wireName(tool), payload, { timeoutMs, signal, env }, mcpCallImpl);
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_MCP_PROVIDER,
    backend: ALIBABA_CLOUD_CORE_MCP_BACKEND,
    tool,
    data,
    costLog: Object.freeze(costLog),
    ...(data !== null && typeof data === 'object' && typeof data.processId === 'string' ? { processId: data.processId } : {}),
    ...(data !== null && typeof data === 'object' && typeof data.nextAction === 'string' ? { nextAction: data.nextAction } : {}),
  });
}

// Async task model (design D5). Interprets a RunScript/RunIaC/GetTask result
// without ever auto-approving. ApprovalPending means the operator approves
// out-of-band; rejected/expired are terminal. One submission per task.
export function interpretAlibabaCloudCoreMcpTask(result) {
  const task = plain(result, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS');
  const status = typeof task.status === 'string' ? task.status : null;
  const nextAction = typeof task.nextAction === 'string' ? task.nextAction : MCP_NEXT_ACTIONS.NONE;
  const processId = typeof task.processId === 'string' ? task.processId : (typeof task.processID === 'string' ? task.processID : null);
  const approvalReqId = typeof task.approvalReqId === 'string' ? task.approvalReqId : null;
  const terminal = status !== null && MCP_TERMINAL_TASK_STATES.includes(status);
  if (status === 'ApprovalPending') {
    return Object.freeze({ processId, approvalReqId, terminal: false, approval: 'pending-operator', nextAction: MCP_NEXT_ACTIONS.CALL_GET_TASK_AGAIN });
  }
  if (status === 'ApprovalRejected' || status === 'ApprovalExpired') {
    return Object.freeze({ processId, approvalReqId, terminal: true, approval: status === 'ApprovalRejected' ? 'rejected' : 'expired', nextAction: MCP_NEXT_ACTIONS.STOP });
  }
  return Object.freeze({ processId, approvalReqId, terminal, approval: null, nextAction });
}

// Bounded GetTask polling. Never re-submits the originating RunScript/RunIaC;
// never auto-approves. Stops on terminal states or when the iteration budget is
// exhausted (design D5). The caller owns the budget.
export async function pollAlibabaCloudCoreMcpTask({
  processID,
  confirmCall,
  enableMcpCore,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  mcpCallImpl = nodeMcpCall,
  maxPolls = MAX_POLL_ITERATIONS,
  signal,
} = {}) {
  if (!isMcpCoreEnabled(enableMcpCore, env)) reject('ALIBABA_CLOUD_CORE_MCP_BACKEND_NOT_ENABLED');
  if (confirmCall !== true) reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED');
  if (typeof processID !== 'string' || !PROCESS_ID_PATTERN.test(processID)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'Invalid processID');
  if (!Number.isSafeInteger(maxPolls) || maxPolls < 1 || maxPolls > MAX_POLL_ITERATIONS) {
    reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', `maxPolls must be an integer in [1,${MAX_POLL_ITERATIONS}]`);
  }
  let last = null;
  for (let i = 0; i < maxPolls; i += 1) {
    signal?.throwIfAborted?.();
    const result = await callAlibabaCloudCoreMcpTool({
      tool: 'GetTask', arguments: { processID }, confirmCall, enableMcpCore, env, timeoutMs, mcpCallImpl, signal,
    });
    last = interpretAlibabaCloudCoreMcpTask(result.data ?? {});
    if (last.terminal || last.approval === 'pending-operator' || last.nextAction === MCP_NEXT_ACTIONS.NONE || last.nextAction === MCP_NEXT_ACTIONS.STOP) {
      return Object.freeze({ ...last, polls: i + 1, exhausted: false });
    }
  }
  return Object.freeze({ ...(last ?? { processId: processID, terminal: false, approval: null, nextAction: MCP_NEXT_ACTIONS.CALL_GET_TASK_AGAIN }), polls: maxPolls, exhausted: true });
}

function cleanIso(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Timestamps must be parseable UTC ISO-8601 strings');
  }
  return value;
}

// MCP-bound CostEstimateRecord (mirrors G3 D2 digest binding, bound to the MCP
// chargeable allowlist and the exact dispatch payload rather than CLI argv).
function assertMcpEstimateShape(input) {
  const record = plain(input, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
  if (record.schemaVersion !== '1') reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'schemaVersion must be "1"');
  const operation = plain(record.operation, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
  const product = cleanText(operation.product, 64, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
  const api = cleanText(operation.api, 128, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
  if (!Object.values(MCP_CHARGEABLE_CATALOG).some(meta => meta.product === product && meta.api === api)) {
    reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', `Operation ${product}/${api} is not on the MCP Core chargeable allowlist`);
  }
  if (typeof operation.payloadDigest !== 'string' || !SHA256_PATTERN.test(operation.payloadDigest)) {
    reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'operation.payloadDigest must be the SHA-256 of the exact dispatch payload JSON');
  }
  const region = record.region ?? null;
  if (region !== null && (typeof region !== 'string' || !REGION_PATTERN.test(region))) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Invalid region binding');
  const profileName = record.profileName ?? null;
  if (profileName !== null && (typeof profileName !== 'string' || !PROFILE_PATTERN.test(profileName))) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Invalid profileName binding (name only, never credential material)');
  if (!COST_NATURES.includes(record.nature)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Unknown cost nature');
  const assumptions = record.assumptions ?? [];
  if (!Array.isArray(assumptions) || assumptions.length > 32) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Invalid assumptions');
  const cleanAssumptions = assumptions.map(entry => {
    const assumption = plain(entry, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
    if (assumption.source !== 'operator') reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Usage assumptions must be operator-supplied (source: "operator")');
    const key = cleanText(assumption.key, 128, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
    const value = assumption.value;
    if (!((typeof value === 'string' && value.length <= 256) || Number.isFinite(value))) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Invalid assumption value');
    return Object.freeze({ key, value, source: 'operator' });
  });
  let amount = null;
  if (record.nature === 'FREE' || record.nature === 'NOT_QUOTABLE') {
    if (record.amount !== undefined && record.amount !== null) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', `${record.nature} steps carry no amount`);
  } else {
    const rawAmount = plain(record.amount, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
    if (!Number.isFinite(rawAmount.value)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'amount.value must be a finite number');
    if (record.nature === 'PAY_NOW' && rawAmount.value < 0) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'PAY_NOW amounts are non-negative');
    if (record.nature === 'REFUND' && rawAmount.value > 0) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'REFUND amounts are non-positive');
    if (typeof rawAmount.currency !== 'string' || !CURRENCY_PATTERN.test(rawAmount.currency)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'amount.currency must be a three-letter uppercase code');
    const pricingUnit = rawAmount.pricingUnit ?? null;
    if (pricingUnit !== null) cleanText(pricingUnit, 64, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
    if (record.nature === 'FUTURE') {
      if (pricingUnit !== null) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'FUTURE amounts are usage-based: pricingUnit must be null');
      if (cleanAssumptions.length < 1) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Every FUTURE amount needs at least one operator-confirmed assumption');
    }
    amount = Object.freeze({ value: rawAmount.value, currency: rawAmount.currency, pricingUnit });
  }
  const quoteSource = plain(record.quoteSource, 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE');
  if (!['provider-quote', 'operator-recorded'].includes(quoteSource.kind)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'quoteSource.kind must be provider-quote or operator-recorded');
  if (quoteSource.kind === 'operator-recorded' && record.nature !== 'NOT_QUOTABLE') reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Operator-recorded estimates are only admitted for NOT_QUOTABLE steps');
  if (typeof quoteSource.rawDigest !== 'string' || !SHA256_PATTERN.test(quoteSource.rawDigest)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'quoteSource.rawDigest must bind the full quote JSON or operator assertion');
  const recordedAt = cleanIso(record.recordedAt);
  const expiresAt = cleanIso(record.expiresAt);
  const ttlMs = Date.parse(expiresAt) - Date.parse(recordedAt);
  if (ttlMs <= 0 || ttlMs > MAX_ESTIMATE_TTL_MS) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'Estimate TTL must be positive and at most 15 minutes');
  if (typeof record.connectorRevision !== 'string' || !REVISION_PATTERN.test(record.connectorRevision)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'connectorRevision must be the exact 40-char lowercase git revision');
  return {
    schemaVersion: '1',
    operation: Object.freeze({ product, api, payloadDigest: operation.payloadDigest }),
    region, profileName, nature: record.nature, amount,
    assumptions: Object.freeze(cleanAssumptions),
    quoteSource: Object.freeze({ kind: quoteSource.kind, rawDigest: quoteSource.rawDigest }),
    recordedAt, expiresAt, connectorRevision: record.connectorRevision,
  };
}

export function createAlibabaCloudCoreMcpCostEstimateRecord(input) {
  const fields = assertMcpEstimateShape(input);
  return Object.freeze({ ...fields, estimateDigest: sha256Hex(canonicalJson(fields)) });
}

const MCP_DISPATCH_LEDGER = new Map();
function pruneMcpDispatchLedger(nowMs) {
  for (const [digest, expiresAtMs] of MCP_DISPATCH_LEDGER) if (expiresAtMs <= nowMs) MCP_DISPATCH_LEDGER.delete(digest);
}

const RUN_IAC_ARGUMENT_KEYS = Object.freeze(new Set(['action', 'code', 'presignToken', 'previousProcessId']));
function buildRunIaCPayload(rawArgs) {
  const args = plain(rawArgs);
  for (const key of Object.keys(args)) {
    if (!RUN_IAC_ARGUMENT_KEYS.has(key)) {
      reject('ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN', `Argument "${key}" is not a RunIaC field; credential material stays server-side and operator-owned`);
    }
  }
  const action = cleanText(args.action, 16);
  if (!MCP_CHARGEABLE_CATALOG.RunIaC.actions.includes(action)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'RunIaC action must be plan, apply, or destroy');
  const payload = { action };
  if (args.code !== undefined) payload.code = cleanText(args.code, 128_000);
  if (args.presignToken !== undefined) payload.presignToken = cleanText(args.presignToken, 512);
  if (payload.code === undefined && payload.presignToken === undefined) {
    reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'RunIaC requires code or presignToken');
  }
  if (args.previousProcessId !== undefined) {
    const previous = cleanText(args.previousProcessId, 128);
    if (!PROCESS_ID_PATTERN.test(previous)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'Invalid previousProcessId');
    payload.previousProcessId = previous;
  }
  return payload;
}

export function describeAlibabaCloudCoreMcpChargeableTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(MCP_CHARGEABLE_CATALOG, tool)) {
    reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', `Unknown MCP Core chargeable tool: ${tool}`);
  }
  const meta = MCP_CHARGEABLE_CATALOG[tool];
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_MCP_PROVIDER,
    backend: ALIBABA_CLOUD_CORE_MCP_BACKEND,
    tool, product: meta.product, api: meta.api,
    readOnly: false, chargeable: true, remote: true,
    actions: meta.actions,
    gate: 'plan -> recorded estimate -> explicit confirmation -> operator HITL approval -> one dispatch (docs/mcp-core-backend-design-alibaba-cloud-core.md D4/D5); reuses the G3 recorded-estimate contract',
  });
}

export async function callAlibabaCloudCoreMcpChargeableTool({
  tool,
  arguments: rawArgs = {},
  confirmCall,
  enableMcpCore,
  estimateRecord,
  confirmation,
  approval,
  connectorRevision,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  mcpCallImpl = nodeMcpCall,
  signal,
  now = Date.now,
} = {}) {
  if (!isMcpCoreEnabled(enableMcpCore, env)) reject('ALIBABA_CLOUD_CORE_MCP_BACKEND_NOT_ENABLED');
  if (confirmCall !== true) reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED');
  const meta = typeof tool === 'string' && Object.hasOwn(MCP_CHARGEABLE_CATALOG, tool) ? MCP_CHARGEABLE_CATALOG[tool] : null;
  if (!meta) reject('ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED', `Tool "${tool}" is not on the MCP Core chargeable allowlist`);
  const payload = buildRunIaCPayload(rawArgs);
  const nowMs = now();
  if (!Number.isFinite(nowMs)) reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS', 'now must yield finite epoch milliseconds');

  // plan is preview-only: no resources created, so no estimate/approval needed.
  if (payload.action === 'plan') {
    signal?.throwIfAborted?.();
    const { data, costLog } = await runMcp(wireName(tool), payload, { timeoutMs, signal, env }, mcpCallImpl);
    return Object.freeze({
      provider: ALIBABA_CLOUD_CORE_MCP_PROVIDER, backend: ALIBABA_CLOUD_CORE_MCP_BACKEND, tool, action: 'plan',
      data, costLog: Object.freeze(costLog),
      ...(data !== null && typeof data === 'object' && typeof data.processId === 'string' ? { processId: data.processId } : {}),
    });
  }

  // apply/destroy: full fail-closed gate (design D4).
  if (typeof connectorRevision !== 'string' || !REVISION_PATTERN.test(connectorRevision)) {
    reject('ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE', 'connectorRevision must be the exact 40-char revision of the deployed connector');
  }
  if (payload.previousProcessId === undefined) {
    reject('ALIBABA_CLOUD_CORE_MCP_PLAN_REQUIRED', 'RunIaC apply/destroy must bind a reviewed plan or stack via previousProcessId (plan-before-apply)');
  }
  const payloadDigest = sha256Hex(JSON.stringify(payload));
  if (estimateRecord === undefined || estimateRecord === null) {
    reject('ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_REQUIRED', 'A fresh CostEstimateRecord for the exact dispatch payload is required before any chargeable MCP Core dispatch');
  }
  const fields = assertMcpEstimateShape(estimateRecord);
  if (Date.parse(fields.expiresAt) <= nowMs || Date.parse(fields.recordedAt) > nowMs) {
    reject('ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_STALE', 'The cost estimate is expired; re-quote instead of refreshing silently');
  }
  if (fields.connectorRevision !== connectorRevision) reject('ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_STALE', 'The connector revision drifted since the estimate was recorded');
  if (fields.operation.product !== meta.product || fields.operation.api !== meta.api) {
    reject('ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_REQUIRED', 'The estimate is bound to a different operation');
  }
  if (fields.operation.payloadDigest !== payloadDigest) {
    reject('ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_REQUIRED', 'The estimate is bound to a different dispatch payload');
  }
  const estimateDigest = sha256Hex(canonicalJson(fields));
  if (estimateRecord.estimateDigest !== estimateDigest) {
    reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_ESTIMATE_MISMATCH', 'The record digest does not match its fields; the estimate was altered after recording');
  }
  if (confirmation === undefined || confirmation === null) {
    reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED', 'Chargeable MCP Core dispatch requires an explicit confirmation bound to the estimate digest');
  }
  const conf = plain(confirmation, 'ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED');
  if (conf.estimateDigest !== estimateDigest) reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_ESTIMATE_MISMATCH', 'The confirmation is bound to a different estimate');
  const confirmedAtMs = Date.parse(conf.confirmedAt);
  const confirmationExpiresMs = Date.parse(conf.expiresAt);
  if (!Number.isFinite(confirmedAtMs) || !Number.isFinite(confirmationExpiresMs)
    || confirmedAtMs > nowMs || confirmationExpiresMs <= nowMs
    || confirmedAtMs < Date.parse(fields.recordedAt) || confirmationExpiresMs > Date.parse(fields.expiresAt)) {
    reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_ESTIMATE_MISMATCH', 'The confirmation is expired, out of window, or invalid');
  }
  // Operator HITL approval (design D5): never auto-approved.
  if (approval === undefined || approval === null) {
    reject('ALIBABA_CLOUD_CORE_MCP_APPROVAL_REQUIRED', 'RunIaC apply/destroy requires an explicit operator approval; the adapter never self-approves');
  }
  const appr = plain(approval, 'ALIBABA_CLOUD_CORE_MCP_APPROVAL_REQUIRED');
  if (appr.status === 'rejected' || appr.status === 'expired') {
    reject('ALIBABA_CLOUD_CORE_MCP_APPROVAL_REJECTED', 'The operator approval was rejected or expired; this is terminal');
  }
  if (appr.approved !== true || typeof appr.approvalReqId !== 'string' || !PROCESS_ID_PATTERN.test(appr.approvalReqId)) {
    reject('ALIBABA_CLOUD_CORE_MCP_APPROVAL_REQUIRED', 'Approval must be an explicit operator grant {approved:true, approvalReqId}; the adapter never auto-approves');
  }
  pruneMcpDispatchLedger(nowMs);
  if (MCP_DISPATCH_LEDGER.has(estimateDigest)) {
    reject('ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_ESTIMATE_MISMATCH', 'This estimate already authorized one dispatch; re-execution requires a fresh quote and confirmation');
  }
  signal?.throwIfAborted?.();
  MCP_DISPATCH_LEDGER.set(estimateDigest, Date.parse(fields.expiresAt));
  const { data, costLog } = await runMcp(wireName(tool), payload, { timeoutMs, signal, env }, mcpCallImpl);
  const processId = data !== null && typeof data === 'object' && typeof data.processId === 'string' ? data.processId : null;
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_MCP_PROVIDER, backend: ALIBABA_CLOUD_CORE_MCP_BACKEND, tool, action: payload.action,
    data, costLog: Object.freeze(costLog), processId, estimateDigest, payloadDigest,
  });
}