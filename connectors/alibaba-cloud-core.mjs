// Alibaba Cloud Core CLI connector (reference implementation).
//
// The host owns the aliyun CLI binary, its profiles, and all credentials. This
// module admits typed caller arguments, builds exact offline argv, and dispatches
// at most one allowlisted read-only call per invocation. Caller arguments never
// carry secret material, and the bridge never reads the host profile store.

import { execFile as nodeExecFile } from 'node:child_process';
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

const PARAM_SPECS = Object.freeze({
  RegionId: Object.freeze({ kind: 'region', required: true }),
  PageSize: Object.freeze({ kind: 'int', required: false, min: 1, max: 100 }),
  PageNumber: Object.freeze({ kind: 'int', required: false, min: 1, max: 10_000 }),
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

export function buildAlibabaCloudCoreCommand(tool, rawArgs = {}, { profile, accountId } = {}) {
  describeAlibabaCloudCoreTool(tool);
  const meta = TOOL_CATALOG[tool];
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