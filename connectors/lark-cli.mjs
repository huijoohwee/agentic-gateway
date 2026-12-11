import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import { LARK_DATABASE_LIMITS, LARK_DATABASE_ORIGIN, plain, text, freeze } from './lark-base-database-wire.mjs';

const execFileAsync = promisify(nodeExecFile);
const DEFAULT_BINARY = 'lark-cli';
const DEFAULT_IDENTITY = 'user';
const DEFAULT_CACHE_MS = 5_000;
const DEFAULT_EXPIRES_MS = 30_000;
const MAX_BUFFER = 512_000;
const NOTIFIER_ENV = Object.freeze({
  LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1',
  LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1',
});

class LarkCliBridgeError extends Error {
  constructor(code) {
    super(`LARK_CLI_BRIDGE_${code}`);
    this.code = this.message;
  }
}

function requireBridge(value, code) {
  if (!value) throw new LarkCliBridgeError(code);
}

function normalizeIdentity(identity) {
  requireBridge(['user', 'bot'].includes(identity), 'INVALID_IDENTITY');
  return identity;
}

function normalizeProfile(profile) {
  requireBridge(profile === undefined || profile === null || text(profile, 256), 'INVALID_PROFILE');
  return profile ?? null;
}

function baseArgs(profile) {
  return profile ? ['--profile', profile] : [];
}

function execOptions({ cwd, env, timeoutMs }) {
  requireBridge(cwd === undefined || text(cwd, 1_024), 'INVALID_CWD');
  requireBridge(Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 300_000, 'INVALID_TIMEOUT');
  return {
    cwd,
    env: { ...env, ...NOTIFIER_ENV },
    timeout: timeoutMs,
    maxBuffer: MAX_BUFFER,
  };
}

async function runCliJson(binary, argv, options, execFileImpl) {
  try {
    let result;
    if (execFileImpl === nodeExecFile) result = await execFileAsync(binary, argv, options);
    else {
      result = await new Promise((resolve, reject) => {
        execFileImpl(binary, argv, options, (error, stdout, stderr) => {
          if (error) reject(Object.assign(error, { stdout, stderr }));
          else resolve({ stdout, stderr });
        });
      });
    }
    const stdout = typeof result.stdout === 'string' ? result.stdout : String(result.stdout ?? '');
    return JSON.parse(stdout);
  } catch (error) {
    if (error instanceof SyntaxError) throw new LarkCliBridgeError('INVALID_JSON');
    throw new LarkCliBridgeError('CLI_REQUEST_FAILED');
  }
}

function normalizedApiData(payload) {
  if (plain(payload) && payload.ok === true) return payload.data ?? {};
  if (plain(payload) && payload.code === 0 && Object.hasOwn(payload, 'data')) return payload.data;
  return payload;
}

function paramsObject(searchParams) {
  const out = {};
  for (const [key, value] of searchParams.entries()) {
    requireBridge(text(key, 256), 'INVALID_QUERY');
    if (!Object.hasOwn(out, key)) out[key] = value;
    else if (Array.isArray(out[key])) out[key].push(value);
    else out[key] = [out[key], value];
  }
  return out;
}

function decodeBody(body) {
  if (body === undefined || body === null) return null;
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return new TextDecoder('utf-8', { fatal: true }).decode(body);
  throw new LarkCliBridgeError('INVALID_BODY');
}

function responseJson(data) {
  return new Response(JSON.stringify({ code: 0, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

export async function readLarkCliIdentity({
  identity = DEFAULT_IDENTITY,
  binary = DEFAULT_BINARY,
  profile,
  cwd,
  env = process.env,
  timeoutMs = LARK_DATABASE_LIMITS.timeoutMs,
  execFileImpl = nodeExecFile,
} = {}) {
  identity = normalizeIdentity(identity);
  profile = normalizeProfile(profile);
  const payload = await runCliJson(binary, [...baseArgs(profile), 'whoami', '--json', '--as', identity],
    execOptions({ cwd, env, timeoutMs }), execFileImpl);
  requireBridge(plain(payload) && payload.identity === identity && payload.available === true, 'IDENTITY_UNAVAILABLE');
  const tokenStatus = payload.tokenStatus ?? null;
  requireBridge(tokenStatus === null || text(tokenStatus, 64), 'INVALID_IDENTITY');
  const principalId = identity === 'user' ? payload.onBehalfOf?.openId ?? null : null;
  if (identity === 'user') requireBridge(text(principalId, 256), 'IDENTITY_UNAVAILABLE');
  return freeze({
    profile: payload.profile ?? profile,
    appId: payload.appId ?? null,
    identity,
    available: true,
    tokenStatus,
    principalId,
    userName: identity === 'user' && text(payload.onBehalfOf?.userName ?? '', 256) ? payload.onBehalfOf.userName : null,
  });
}

export function createLarkCliFetch({
  identity = DEFAULT_IDENTITY,
  binary = DEFAULT_BINARY,
  profile,
  cwd,
  env = process.env,
  timeoutMs = LARK_DATABASE_LIMITS.timeoutMs,
  execFileImpl = nodeExecFile,
} = {}) {
  identity = normalizeIdentity(identity);
  profile = normalizeProfile(profile);
  const options = execOptions({ cwd, env, timeoutMs });
  return async function fetchImpl(url, request = {}) {
    const endpoint = new URL(url);
    requireBridge(endpoint.origin === LARK_DATABASE_ORIGIN && !endpoint.hash, 'INVALID_ENDPOINT');
    const method = String(request.method ?? 'GET').toUpperCase();
    requireBridge(['GET', 'POST'].includes(method), 'INVALID_METHOD');
    const bodyJson = decodeBody(request.body);
    requireBridge(bodyJson === null || method === 'POST', 'INVALID_BODY');
    const argv = [...baseArgs(profile), 'api', method, endpoint.pathname, '--as', identity, '--json'];
    const params = paramsObject(endpoint.searchParams);
    if (Object.keys(params).length > 0) argv.push('--params', JSON.stringify(params));
    if (bodyJson !== null) argv.push('--data', bodyJson);
    const payload = await runCliJson(binary, argv, options, execFileImpl);
    return responseJson(normalizedApiData(payload));
  };
}

export function createLarkCliReserve({
  identity = DEFAULT_IDENTITY,
  principalId,
  binary = DEFAULT_BINARY,
  profile,
  cwd,
  env = process.env,
  timeoutMs = LARK_DATABASE_LIMITS.timeoutMs,
  expiresInMs = DEFAULT_EXPIRES_MS,
  cacheMs = DEFAULT_CACHE_MS,
  now = Date.now,
  execFileImpl = nodeExecFile,
  authorize,
} = {}) {
  identity = normalizeIdentity(identity);
  profile = normalizeProfile(profile);
  requireBridge(principalId === undefined || text(principalId, 256), 'INVALID_PRINCIPAL');
  requireBridge(Number.isSafeInteger(expiresInMs) && expiresInMs > 0 && expiresInMs <= 300_000, 'INVALID_EXPIRY');
  requireBridge(Number.isSafeInteger(cacheMs) && cacheMs >= 0 && cacheMs <= 300_000, 'INVALID_CACHE');
  requireBridge(typeof now === 'function', 'INVALID_CLOCK');
  requireBridge(authorize === undefined || typeof authorize === 'function', 'INVALID_AUTHORIZE');
  let cached = null;
  let pending = null;

  async function loadSession() {
    const time = now();
    if (cached && cached.expiresAt > time) return cached.value;
    if (pending) return pending;
    pending = readLarkCliIdentity({ identity, binary, profile, cwd, env, timeoutMs, execFileImpl })
      .then(value => {
        requireBridge(value.tokenStatus === null || value.tokenStatus === 'ready', 'TOKEN_NOT_READY');
        if (identity === 'user' && principalId !== undefined) requireBridge(value.principalId === principalId, 'PRINCIPAL_MISMATCH');
        cached = { value, expiresAt: now() + cacheMs };
        return value;
      })
      .finally(() => { pending = null; });
    return pending;
  }

  return async function reserve(effect) {
    requireBridge(plain(effect) && effect.provider === 'lark' && text(effect.principalId, 256), 'INVALID_EFFECT');
    requireBridge(effect.identity === identity, 'IDENTITY_MISMATCH');
    const session = await loadSession();
    if (identity === 'user') requireBridge(effect.principalId === session.principalId, 'PRINCIPAL_MISMATCH');
    if (authorize) await authorize(effect, session);
    return freeze({
      effect,
      freeTier: true,
      providerHardCapUsd: 0,
      reservedCalls: 1,
      expiresAt: now() + expiresInMs,
      bearerToken: `lark-cli-${identity}-${Math.max(0, now()).toString(36)}`,
    });
  };
}
