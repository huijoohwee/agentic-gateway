// Alibaba Cloud Core CLI connector (reference implementation).
//
// The host owns the aliyun CLI binary, its profiles, and all credentials. This
// module admits typed caller arguments, builds exact offline argv, and dispatches
// at most one allowlisted read-only call per invocation. Caller arguments never
// carry secret material, and the bridge never reads the host profile store.
//
// The chargeable surface (G3) adds a fail-closed gate: a recorded provider quote,
// an explicit digest-bound confirmation, and exactly one dispatch of one exact
// argv. Quotes are estimates, never billing caps.

import { execFile as nodeExecFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';

const execFileAsync = promisify(nodeExecFile);

export const ALIBABA_CLOUD_CORE_PROVIDER = 'alibaba-cloud-core';
export const ALIBABA_CLOUD_CORE_DEFAULT_BINARY = 'aliyun';
export const ALIBABA_CLOUD_CORE_HOST_ENV = Object.freeze({
  binary: 'AGENTIC_GATEWAY_ALIYUN_CLI',
  profile: 'AGENTIC_GATEWAY_ALIYUN_PROFILE',
});

const MAX_BUFFER = 512_000;
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 300_000;
const SECRET_KEY_PATTERN = /(?:key|secret|token|password|credential)/i;
const PROFILE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const ACCOUNT_ID_PATTERN = /^\d{1,32}$/;
const REGION_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const REVISION_PATTERN = /^[0-9a-f]{40}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const CONTEXT_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const INSTANCE_ID_PATTERN = /^i-[a-z0-9]{6,64}$/;
const INSTANCE_TYPE_PATTERN = /^ecs\.[a-z0-9.-]{3,64}$/;
const MAX_ESTIMATE_TTL_MS = 900_000;
const COST_NATURES = Object.freeze(['PAY_NOW', 'FUTURE', 'REFUND', 'FREE', 'NOT_QUOTABLE']);

const PARAM_SPECS = Object.freeze({
  RegionId: Object.freeze({ kind: 'region', required: true }),
  PageSize: Object.freeze({ kind: 'int', required: false, min: 1, max: 100 }),
  PageNumber: Object.freeze({ kind: 'int', required: false, min: 1, max: 10_000 }),
  InstanceId: Object.freeze({ kind: 'instanceId', required: true }),
  InstanceType: Object.freeze({ kind: 'instanceType', required: true }),
});

const TOOL_CATALOG = Object.freeze({
  'ecs/DescribeRegions': Object.freeze({ product: 'ecs', api: 'DescribeRegions', params: Object.freeze([]) }),
  'ecs/DescribeInstances': Object.freeze({
    product: 'ecs', api: 'DescribeInstances', params: Object.freeze(['RegionId', 'PageSize', 'PageNumber']),
  }),
  'vpc/DescribeVpcs': Object.freeze({
    product: 'vpc', api: 'DescribeVpcs', params: Object.freeze(['RegionId', 'PageSize', 'PageNumber']),
  }),
  'rds/DescribeDBInstances': Object.freeze({
    product: 'rds', api: 'DescribeDBInstances', params: Object.freeze(['RegionId', 'PageSize', 'PageNumber']),
  }),
  'sts/GetCallerIdentity': Object.freeze({ product: 'sts', api: 'GetCallerIdentity', params: Object.freeze([]) }),
  'resourcemanager/ListAccounts': Object.freeze({
    product: 'resourcemanager', api: 'ListAccounts', params: Object.freeze([]),
  }),
});

export const alibabaCloudCoreTools = Object.freeze(Object.keys(TOOL_CATALOG));

// Separate chargeable allowlist (design D5): the read-only catalog never admits
// these tools. First single-step admission per design D4: ecs/ModifyPrepayInstanceSpec,
// quoted via the provider delta quote (--estimate-cost, PAY_NOW nature).
const CHARGEABLE_TOOL_CATALOG = Object.freeze({
  'ecs/ModifyPrepayInstanceSpec': Object.freeze({
    product: 'ecs', api: 'ModifyPrepayInstanceSpec',
    params: Object.freeze(['RegionId', 'InstanceId', 'InstanceType']),
  }),
});

export const alibabaCloudCoreChargeableTools = Object.freeze(Object.keys(CHARGEABLE_TOOL_CATALOG));

function reject(code, message = code) {
  throw Object.assign(new Error(message), { code });
}

function plain(value, code = 'ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS') {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) reject(code);
  return value;
}

function cleanText(value, max, code = 'ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS') {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value.trim();
}

function cleanProfile(value) {
  if (typeof value !== 'string' || !PROFILE_PATTERN.test(value)) reject('ALIBABA_CLOUD_CORE_INVALID_PROFILE');
  return value;
}

function cleanAccountId(value) {
  if (typeof value !== 'string' || !ACCOUNT_ID_PATTERN.test(value)) reject('ALIBABA_CLOUD_CORE_INVALID_ACCOUNT_ID');
  return value;
}

function validateParam(name, value) {
  const spec = PARAM_SPECS[name];
  if (spec.kind === 'region') {
    if (typeof value !== 'string' || !REGION_PATTERN.test(value)) reject('ALIBABA_CLOUD_CORE_INVALID_REGION');
    return value;
  }
  if (spec.kind === 'instanceId') {
    if (typeof value !== 'string' || !INSTANCE_ID_PATTERN.test(value)) reject('ALIBABA_CLOUD_CORE_INVALID_PARAMETER');
    return value;
  }
  if (spec.kind === 'instanceType') {
    if (typeof value !== 'string' || !INSTANCE_TYPE_PATTERN.test(value)) reject('ALIBABA_CLOUD_CORE_INVALID_PARAMETER');
    return value;
  }
  if (!Number.isSafeInteger(value) || value < spec.min || value > spec.max) reject('ALIBABA_CLOUD_CORE_INVALID_PARAMETER');
  return value;
}

export function describeAlibabaCloudCoreTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(TOOL_CATALOG, tool)) {
    reject('ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL', `Unknown Alibaba Cloud Core tool: ${tool}`);
  }
  const meta = TOOL_CATALOG[tool];
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_PROVIDER,
    tool,
    product: meta.product,
    api: meta.api,
    readOnly: true,
    parameters: Object.freeze(meta.params.map(name => Object.freeze({
      name, required: PARAM_SPECS[name].required === true, kind: PARAM_SPECS[name].kind,
    }))),
    crossAccount: 'Host-configured CLI profile; an explicit accountId is required for the assume path',
  });
}

function buildArgvForMeta(meta, tool, rawArgs, { profile, accountId } = {}) {
  const args = plain(rawArgs);
  for (const key of Object.keys(args)) {
    if (SECRET_KEY_PATTERN.test(key)) {
      reject('ALIBABA_CLOUD_CORE_SECRET_ARGUMENT_FORBIDDEN', `Argument "${key}" looks like credential material; credentials stay host-owned`);
    }
  }
  const allowed = new Set(meta.params);
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) reject('ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS', `Unknown parameter "${key}" for ${tool}`);
  }
  const argv = [meta.product, meta.api];
  for (const name of meta.params) {
    const spec = PARAM_SPECS[name];
    if (!Object.hasOwn(args, name)) {
      if (spec.required) reject('ALIBABA_CLOUD_CORE_MISSING_PARAMETER', `Parameter "${name}" is required for ${tool}`);
      continue;
    }
    argv.push(`--${name}`, String(validateParam(name, args[name])));
  }
  const boundProfile = profile === undefined || profile === null ? null : cleanProfile(profile);
  const boundAccountId = accountId === undefined || accountId === null ? null : cleanAccountId(accountId);
  if (boundAccountId !== null && boundProfile === null) {
    reject('ALIBABA_CLOUD_CORE_PROFILE_REQUIRED_FOR_ACCOUNT', 'The assume path requires an explicit host profile bound to the target account');
  }
  if (boundProfile !== null) argv.push('--profile', boundProfile);
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_PROVIDER,
    tool,
    binary: ALIBABA_CLOUD_CORE_DEFAULT_BINARY,
    argv: Object.freeze(argv),
    accountBinding: boundAccountId === null ? null : Object.freeze({ accountId: boundAccountId, profile: boundProfile }),
  });
}

export function buildAlibabaCloudCoreCommand(tool, rawArgs = {}, { profile, accountId } = {}) {
  describeAlibabaCloudCoreTool(tool);
  return buildArgvForMeta(TOOL_CATALOG[tool], tool, rawArgs, { profile, accountId });
}

export function resolveAlibabaCloudAccountAlias(alias, accounts) {
  const name = cleanText(alias, 128, 'ALIBABA_CLOUD_CORE_INVALID_ALIAS');
  if (!Array.isArray(accounts) || accounts.length > 1_000) reject('ALIBABA_CLOUD_CORE_INVALID_ACCOUNTS');
  for (const entry of accounts) {
    plain(entry, 'ALIBABA_CLOUD_CORE_INVALID_ACCOUNTS');
    if (typeof entry.AccountId !== 'string' || !ACCOUNT_ID_PATTERN.test(entry.AccountId)
      || typeof entry.DisplayName !== 'string' || entry.DisplayName.length > 128) {
      reject('ALIBABA_CLOUD_CORE_INVALID_ACCOUNTS');
    }
    if (entry.DisplayName === name) {
      return Object.freeze({ accountId: entry.AccountId, displayName: entry.DisplayName });
    }
  }
  reject('ALIBABA_CLOUD_CORE_UNKNOWN_ACCOUNT_ALIAS', `No Resource Directory account matches alias "${name}"`);
}

function execOptions({ env, timeoutMs }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    reject('ALIBABA_CLOUD_CORE_INVALID_TIMEOUT');
  }
  return { env, timeout: timeoutMs, maxBuffer: MAX_BUFFER };
}

async function runCliJson(binary, argv, options, execFileImpl) {
  const startedAt = Date.now();
  try {
    let result;
    if (execFileImpl === nodeExecFile) result = await execFileAsync(binary, argv, options);
    else {
      result = await new Promise((resolve, promiseReject) => {
        execFileImpl(binary, argv, options, (error, stdout, stderr) => {
          if (error) promiseReject(Object.assign(error, { stdout, stderr }));
          else resolve({ stdout, stderr });
        });
      });
    }
    const stdout = typeof result.stdout === 'string' ? result.stdout : String(result.stdout ?? '');
    const data = JSON.parse(stdout);
    return { data, costLog: { durationMs: Date.now() - startedAt, stdoutBytes: Buffer.byteLength(stdout), exitCode: 0, dispatched: true } };
  } catch (error) {
    const costLog = { durationMs: Date.now() - startedAt, dispatched: true };
    if (error?.code === 'ENOENT') {
      throw Object.assign(new Error(`Alibaba Cloud CLI binary "${binary}" is unavailable on the host`), { code: 'ALIBABA_CLOUD_CORE_CLI_UNAVAILABLE', costLog });
    }
    if (error instanceof SyntaxError) {
      throw Object.assign(new Error('Alibaba Cloud CLI returned non-JSON output'), { code: 'ALIBABA_CLOUD_CORE_INVALID_JSON', costLog });
    }
    if (typeof error?.code === 'string' && error.code.startsWith('ALIBABA_CLOUD_CORE_')) throw error;
    throw Object.assign(new Error('Alibaba Cloud CLI request failed'), { code: 'ALIBABA_CLOUD_CORE_CLI_REQUEST_FAILED', costLog });
  }
}

export async function callAlibabaCloudCoreTool({
  tool,
  arguments: rawArgs = {},
  profile,
  accountId,
  confirmCall,
  binary,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  execFileImpl = nodeExecFile,
  signal,
} = {}) {
  if (confirmCall !== true) {
    reject('ALIBABA_CLOUD_CORE_CALL_CONFIRMATION_REQUIRED', 'Set confirmCall=true before invoking a live Alibaba Cloud CLI tool');
  }
  const hostProfile = profile ?? (typeof env?.[ALIBABA_CLOUD_CORE_HOST_ENV.profile] === 'string'
    && env[ALIBABA_CLOUD_CORE_HOST_ENV.profile].trim() ? env[ALIBABA_CLOUD_CORE_HOST_ENV.profile] : undefined);
  const command = buildAlibabaCloudCoreCommand(tool, rawArgs, { profile: hostProfile, accountId });
  signal?.throwIfAborted?.();
  const hostBinary = binary ?? (typeof env?.[ALIBABA_CLOUD_CORE_HOST_ENV.binary] === 'string'
    && env[ALIBABA_CLOUD_CORE_HOST_ENV.binary].trim() ? env[ALIBABA_CLOUD_CORE_HOST_ENV.binary] : ALIBABA_CLOUD_CORE_DEFAULT_BINARY);
  const resolvedBinary = cleanText(hostBinary, 1_024, 'ALIBABA_CLOUD_CORE_INVALID_BINARY');
  const { data, costLog } = await runCliJson(resolvedBinary, [...command.argv], execOptions({ env, timeoutMs }), execFileImpl);
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_PROVIDER,
    tool: command.tool,
    accountBinding: command.accountBinding,
    data,
    costLog: Object.freeze(costLog),
  });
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

export function describeAlibabaCloudCoreChargeableTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(CHARGEABLE_TOOL_CATALOG, tool)) {
    reject('ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED', `Tool "${tool}" is not on the chargeable allowlist`);
  }
  const meta = CHARGEABLE_TOOL_CATALOG[tool];
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_PROVIDER,
    tool,
    product: meta.product,
    api: meta.api,
    readOnly: false,
    chargeable: true,
    parameters: Object.freeze(meta.params.map(name => Object.freeze({
      name, required: PARAM_SPECS[name].required === true, kind: PARAM_SPECS[name].kind,
    }))),
    gate: 'Quote -> recorded estimate -> explicit confirmation -> one exact-argv dispatch (docs/chargeable-gate-design-alibaba-cloud-core.md)',
  });
}

export function buildAlibabaCloudCoreQuoteCommand(tool, rawArgs = {}, { profile, accountId, estimateContext } = {}) {
  describeAlibabaCloudCoreChargeableTool(tool);
  const command = buildArgvForMeta(CHARGEABLE_TOOL_CATALOG[tool], tool, rawArgs, { profile, accountId });
  const argv = [...command.argv, '--estimate-cost'];
  if (estimateContext !== undefined && estimateContext !== null) {
    const context = plain(estimateContext);
    const keys = Object.keys(context);
    if (keys.length > 16) reject('ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS', 'At most 16 estimate-context pairs per quote');
    for (const key of keys) {
      if (!CONTEXT_KEY_PATTERN.test(key)) reject('ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS', `Invalid estimate-context key "${key}"`);
      argv.push('--estimate-cost-context', `${key}=${cleanText(context[key], 256)}`);
    }
  }
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_PROVIDER,
    tool,
    binary: ALIBABA_CLOUD_CORE_DEFAULT_BINARY,
    argv: Object.freeze(argv),
    executionArgv: command.argv,
    argvDigest: sha256Hex(JSON.stringify(command.argv)),
    accountBinding: command.accountBinding,
  });
}

function cleanIso(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Timestamps must be parseable UTC ISO-8601 strings');
  }
  return value;
}

function assertEstimateShape(input) {
  const record = plain(input, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
  if (record.schemaVersion !== '1') reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'schemaVersion must be "1"');
  const operation = plain(record.operation, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
  const product = cleanText(operation.product, 64, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
  const api = cleanText(operation.api, 128, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
  if (!Object.values(CHARGEABLE_TOOL_CATALOG).some(meta => meta.product === product && meta.api === api)) {
    reject('ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED', `Operation ${product}/${api} is not on the chargeable allowlist`);
  }
  if (typeof operation.argvDigest !== 'string' || !SHA256_PATTERN.test(operation.argvDigest)) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'operation.argvDigest must be the SHA-256 of the exact execution argv JSON');
  }
  const region = record.region ?? null;
  if (region !== null && (typeof region !== 'string' || !REGION_PATTERN.test(region))) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Invalid region binding');
  }
  const profileName = record.profileName ?? null;
  if (profileName !== null && (typeof profileName !== 'string' || !PROFILE_PATTERN.test(profileName))) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Invalid profileName binding (name only, never credential material)');
  }
  if (!COST_NATURES.includes(record.nature)) reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Unknown cost nature');
  const assumptions = record.assumptions ?? [];
  if (!Array.isArray(assumptions) || assumptions.length > 32) reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Invalid assumptions');
  const cleanAssumptions = assumptions.map(entry => {
    const assumption = plain(entry, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
    if (assumption.source !== 'operator') {
      reject('ALIBABA_CLOUD_CORE_ASSUMPTION_REQUIRED', 'Usage assumptions must be operator-supplied (source: "operator"); agent-invented values are refused');
    }
    const key = cleanText(assumption.key, 128, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
    const value = assumption.value;
    if (!((typeof value === 'string' && value.length <= 256) || Number.isFinite(value))) {
      reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Invalid assumption value');
    }
    return Object.freeze({ key, value, source: 'operator' });
  });
  let amount = null;
  if (record.nature === 'FREE' || record.nature === 'NOT_QUOTABLE') {
    if (record.amount !== undefined && record.amount !== null) {
      reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', `${record.nature} steps carry no amount`);
    }
  } else {
    const rawAmount = plain(record.amount, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
    if (!Number.isFinite(rawAmount.value)) reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'amount.value must be a finite number');
    if (record.nature === 'PAY_NOW' && rawAmount.value < 0) reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'PAY_NOW amounts are non-negative');
    if (record.nature === 'REFUND' && rawAmount.value > 0) reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'REFUND amounts are non-positive');
    if (typeof rawAmount.currency !== 'string' || !CURRENCY_PATTERN.test(rawAmount.currency)) {
      reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'amount.currency must be a three-letter uppercase code');
    }
    const pricingUnit = rawAmount.pricingUnit ?? null;
    if (pricingUnit !== null) cleanText(pricingUnit, 64, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
    if (record.nature === 'FUTURE') {
      if (pricingUnit !== null) reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'FUTURE amounts are usage-based: pricingUnit must be null');
      if (cleanAssumptions.length < 1) {
        reject('ALIBABA_CLOUD_CORE_ASSUMPTION_REQUIRED', 'Every FUTURE amount needs at least one operator-confirmed assumption');
      }
    }
    amount = Object.freeze({ value: rawAmount.value, currency: rawAmount.currency, pricingUnit });
  }
  const quoteSource = plain(record.quoteSource, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
  if (!['provider-quote', 'operator-recorded'].includes(quoteSource.kind)) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'quoteSource.kind must be provider-quote or operator-recorded');
  }
  if (quoteSource.kind === 'operator-recorded' && record.nature !== 'NOT_QUOTABLE') {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Operator-recorded estimates are only admitted for NOT_QUOTABLE steps (design D1)');
  }
  const requestId = quoteSource.requestId ?? null;
  if (requestId !== null) cleanText(requestId, 128, 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE');
  const pricingMode = quoteSource.pricingMode ?? null;
  if (pricingMode !== null && !['delta', 'single'].includes(pricingMode)) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'quoteSource.pricingMode must be delta, single, or null');
  }
  if (typeof quoteSource.rawDigest !== 'string' || !SHA256_PATTERN.test(quoteSource.rawDigest)) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'quoteSource.rawDigest must bind the full quote JSON or operator assertion');
  }
  const recordedAt = cleanIso(record.recordedAt);
  const expiresAt = cleanIso(record.expiresAt);
  const ttlMs = Date.parse(expiresAt) - Date.parse(recordedAt);
  if (ttlMs <= 0 || ttlMs > MAX_ESTIMATE_TTL_MS) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'Estimate TTL must be positive and at most 15 minutes');
  }
  if (typeof record.connectorRevision !== 'string' || !REVISION_PATTERN.test(record.connectorRevision)) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'connectorRevision must be the exact 40-char lowercase git revision');
  }
  return {
    schemaVersion: '1',
    operation: Object.freeze({ product, api, argvDigest: operation.argvDigest }),
    region,
    profileName,
    nature: record.nature,
    amount,
    assumptions: Object.freeze(cleanAssumptions),
    quoteSource: Object.freeze({ kind: quoteSource.kind, requestId, pricingMode, rawDigest: quoteSource.rawDigest }),
    recordedAt,
    expiresAt,
    connectorRevision: record.connectorRevision,
  };
}

export function createAlibabaCloudCoreCostEstimateRecord(input) {
  const fields = assertEstimateShape(input);
  return Object.freeze({ ...fields, estimateDigest: sha256Hex(canonicalJson(fields)) });
}

// One estimate digest authorizes exactly one dispatch (design D3). Entries live
// until the estimate expires; after expiry the freshness gate refuses anyway.
const DISPATCH_LEDGER = new Map();

function pruneDispatchLedger(nowMs) {
  for (const [digest, expiresAtMs] of DISPATCH_LEDGER) {
    if (expiresAtMs <= nowMs) DISPATCH_LEDGER.delete(digest);
  }
}

export async function callAlibabaCloudCoreChargeableTool({
  tool,
  arguments: rawArgs = {},
  profile,
  accountId,
  confirmCall,
  estimateRecord,
  confirmation,
  connectorRevision,
  binary,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  execFileImpl = nodeExecFile,
  signal,
  now = Date.now,
} = {}) {
  if (confirmCall !== true) {
    reject('ALIBABA_CLOUD_CORE_CALL_CONFIRMATION_REQUIRED', 'Set confirmCall=true before invoking a live Alibaba Cloud CLI tool');
  }
  const meta = typeof tool === 'string' && Object.hasOwn(CHARGEABLE_TOOL_CATALOG, tool) ? CHARGEABLE_TOOL_CATALOG[tool] : null;
  if (!meta) reject('ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED', `Tool "${tool}" is not on the chargeable allowlist`);
  if (typeof connectorRevision !== 'string' || !REVISION_PATTERN.test(connectorRevision)) {
    reject('ALIBABA_CLOUD_CORE_INVALID_ESTIMATE', 'connectorRevision must be the exact 40-char revision of the deployed connector');
  }
  const nowMs = now();
  if (!Number.isFinite(nowMs)) reject('ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS', 'now must yield finite epoch milliseconds');
  const hostProfile = profile ?? (typeof env?.[ALIBABA_CLOUD_CORE_HOST_ENV.profile] === 'string'
    && env[ALIBABA_CLOUD_CORE_HOST_ENV.profile].trim() ? env[ALIBABA_CLOUD_CORE_HOST_ENV.profile] : undefined);
  const command = buildArgvForMeta(meta, tool, rawArgs, { profile: hostProfile, accountId });
  const argvDigest = sha256Hex(JSON.stringify(command.argv));
  if (estimateRecord === undefined || estimateRecord === null) {
    reject('ALIBABA_CLOUD_CORE_COST_ESTIMATE_REQUIRED', 'A fresh CostEstimateRecord for the exact execution argv is required before any chargeable dispatch');
  }
  const fields = assertEstimateShape(estimateRecord);
  if (Date.parse(fields.expiresAt) <= nowMs || Date.parse(fields.recordedAt) > nowMs) {
    reject('ALIBABA_CLOUD_CORE_COST_ESTIMATE_STALE', 'The cost estimate is expired; re-quote instead of refreshing silently');
  }
  if (fields.connectorRevision !== connectorRevision) {
    reject('ALIBABA_CLOUD_CORE_COST_ESTIMATE_STALE', 'The connector revision drifted since the estimate was recorded');
  }
  if (fields.operation.product !== meta.product || fields.operation.api !== meta.api) {
    reject('ALIBABA_CLOUD_CORE_COST_ESTIMATE_REQUIRED', 'The estimate is bound to a different operation');
  }
  if (fields.operation.argvDigest !== argvDigest) {
    reject('ALIBABA_CLOUD_CORE_ARGV_DRIFT', 'Execution argv differs from the quoted argv beyond quote-flag removal');
  }
  if (fields.nature === 'NOT_QUOTABLE' && fields.quoteSource.kind !== 'operator-recorded') {
    reject('ALIBABA_CLOUD_CORE_COST_QUOTE_UNAVAILABLE', 'The API is not quotable and no operator-recorded override exists');
  }
  const estimateDigest = sha256Hex(canonicalJson(fields));
  if (estimateRecord.estimateDigest !== estimateDigest) {
    reject('ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH', 'The record digest does not match its fields; the estimate was altered after recording');
  }
  if (confirmation === undefined || confirmation === null) {
    reject('ALIBABA_CLOUD_CORE_CONFIRMATION_REQUIRED', 'Chargeable dispatch requires an explicit confirmation bound to the estimate digest');
  }
  const conf = plain(confirmation, 'ALIBABA_CLOUD_CORE_CONFIRMATION_REQUIRED');
  if (conf.estimateDigest !== estimateDigest) {
    reject('ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH', 'The confirmation is bound to a different estimate');
  }
  const confirmedAtMs = Date.parse(conf.confirmedAt);
  const confirmationExpiresMs = Date.parse(conf.expiresAt);
  if (!Number.isFinite(confirmedAtMs) || !Number.isFinite(confirmationExpiresMs)
    || confirmedAtMs > nowMs || confirmationExpiresMs <= nowMs
    || confirmedAtMs < Date.parse(fields.recordedAt) || confirmationExpiresMs > Date.parse(fields.expiresAt)) {
    reject('ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH', 'The confirmation is expired, out of window, or invalid');
  }
  pruneDispatchLedger(nowMs);
  if (DISPATCH_LEDGER.has(estimateDigest)) {
    reject('ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH', 'This estimate already authorized one dispatch; re-execution requires a fresh quote and confirmation');
  }
  signal?.throwIfAborted?.();
  DISPATCH_LEDGER.set(estimateDigest, Date.parse(fields.expiresAt));
  const hostBinary = binary ?? (typeof env?.[ALIBABA_CLOUD_CORE_HOST_ENV.binary] === 'string'
    && env[ALIBABA_CLOUD_CORE_HOST_ENV.binary].trim() ? env[ALIBABA_CLOUD_CORE_HOST_ENV.binary] : ALIBABA_CLOUD_CORE_DEFAULT_BINARY);
  const resolvedBinary = cleanText(hostBinary, 1_024, 'ALIBABA_CLOUD_CORE_INVALID_BINARY');
  const { data, costLog } = await runCliJson(resolvedBinary, [...command.argv], execOptions({ env, timeoutMs }), execFileImpl);
  const orderId = data !== null && typeof data === 'object' && typeof data.OrderId === 'string' ? data.OrderId : null;
  return Object.freeze({
    provider: ALIBABA_CLOUD_CORE_PROVIDER,
    tool: command.tool,
    accountBinding: command.accountBinding,
    data,
    costLog: Object.freeze(costLog),
    orderId,
    estimateDigest,
    argvDigest,
  });
}