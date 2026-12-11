import { createLarkBaseCliClient } from '../connectors/lark-base.mjs';
import { createLarkDatabaseCliClient } from '../connectors/lark-base-database.mjs';

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

function requireExample(value, message) {
  if (!value) throw new TypeError(`Invalid Lark CLI host example config: ${message}`);
}

function plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

function text(value, label, max = 256) {
  requireExample(typeof value === 'string' && value.length > 0 && value.length <= max, `${label} must be a non-empty string`);
  requireExample(!FORBIDDEN.has(value.trim()) && !/[\u0000-\u001F\u007F]/u.test(value), `${label} must be safe text`);
  return value;
}

function identifierArray(values, label) {
  requireExample(Array.isArray(values) && values.length > 0, `${label} must be a non-empty array`);
  const copy = values.map((value, index) => text(value, `${label}[${index}]`, 128));
  requireExample(new Set(copy).size === copy.length, `${label} must not contain duplicates`);
  return copy;
}

function functionPins(values) {
  requireExample(Array.isArray(values) && values.length > 0, 'database.functions must be a non-empty array');
  const pins = values.map((value, index) => {
    requireExample(plain(value), `database.functions[${index}] must be a plain object`);
    return {
      functionId: text(value.functionId, `database.functions[${index}].functionId`, 128),
      contractDigest: text(value.contractDigest, `database.functions[${index}].contractDigest`, 80),
    };
  });
  requireExample(new Set(pins.map(pin => pin.functionId)).size === pins.length, 'database.functions must not repeat functionId');
  return pins;
}

function optionalText(value, label, max = 256) {
  if (value === undefined || value === null || value === '') return undefined;
  return text(value, label, max);
}

function parseCsv(value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  const items = value.split(',').map(item => item.trim()).filter(Boolean);
  return identifierArray(items, label);
}

function parseJson(textValue, label) {
  try { return JSON.parse(textValue); }
  catch { requireExample(false, `${label} must be valid JSON`); }
}

export function buildExampleLarkCliHostConfig(input) {
  requireExample(plain(input), 'config must be a plain object');
  const profile = input.profile === undefined ? undefined : text(input.profile, 'profile');
  const cwd = input.cwd === undefined ? undefined : text(input.cwd, 'cwd', 1_024);
  const base = input.base === undefined ? null : (() => {
    requireExample(plain(input.base), 'base must be a plain object');
    return {
      sourceId: text(input.base.sourceId, 'base.sourceId', 128),
      baseToken: text(input.base.baseToken, 'base.baseToken', 128),
      tableId: text(input.base.tableId, 'base.tableId', 128),
      ...(input.base.viewId === undefined ? {} : { viewId: text(input.base.viewId, 'base.viewId', 128) }),
      principalId: text(input.base.principalId, 'base.principalId', 256),
      fieldIds: identifierArray(input.base.fieldIds, 'base.fieldIds'),
    };
  })();
  const database = input.database === undefined ? null : (() => {
    requireExample(plain(input.database), 'database must be a plain object');
    const identity = text(input.database.identity, 'database.identity', 16);
    requireExample(['user', 'bot'].includes(identity), 'database.identity must be user or bot');
    return {
      sourceId: text(input.database.sourceId, 'database.sourceId', 128),
      siteToken: text(input.database.siteToken, 'database.siteToken', 128),
      environment: text(input.database.environment, 'database.environment', 16),
      identity,
      principalId: text(input.database.principalId, 'database.principalId', 256),
      functions: functionPins(input.database.functions),
    };
  })();
  requireExample(base || database, 'at least one of base or database is required');
  return Object.freeze({
    ...(profile === undefined ? {} : { profile }),
    ...(cwd === undefined ? {} : { cwd }),
    ...(base ? { base: Object.freeze(base) } : {}),
    ...(database ? { database: Object.freeze(database) } : {}),
  });
}

export function buildExampleLarkCliHostConfigFromEnv(env = process.env, { prefix = 'AGENTIC_GATEWAY_LARK_' } = {}) {
  requireExample(plain(env), 'env must be a plain object');
  const profile = optionalText(env[`${prefix}PROFILE`], `${prefix}PROFILE`);
  const cwd = optionalText(env[`${prefix}CWD`], `${prefix}CWD`, 1_024);
  const baseFieldIds = parseCsv(env[`${prefix}BASE_FIELD_IDS`], `${prefix}BASE_FIELD_IDS`);
  const base = baseFieldIds ? {
    sourceId: text(env[`${prefix}BASE_SOURCE_ID`], `${prefix}BASE_SOURCE_ID`, 128),
    baseToken: text(env[`${prefix}BASE_TOKEN`], `${prefix}BASE_TOKEN`, 128),
    tableId: text(env[`${prefix}BASE_TABLE_ID`], `${prefix}BASE_TABLE_ID`, 128),
    ...(optionalText(env[`${prefix}BASE_VIEW_ID`], `${prefix}BASE_VIEW_ID`, 128) ? { viewId: text(env[`${prefix}BASE_VIEW_ID`], `${prefix}BASE_VIEW_ID`, 128) } : {}),
    principalId: text(env[`${prefix}BASE_PRINCIPAL_ID`], `${prefix}BASE_PRINCIPAL_ID`, 256),
    fieldIds: baseFieldIds,
  } : undefined;
  const rawFunctions = optionalText(env[`${prefix}DB_FUNCTIONS_JSON`], `${prefix}DB_FUNCTIONS_JSON`, 8_192);
  const database = rawFunctions ? {
    sourceId: text(env[`${prefix}DB_SOURCE_ID`], `${prefix}DB_SOURCE_ID`, 128),
    siteToken: text(env[`${prefix}DB_SITE_TOKEN`], `${prefix}DB_SITE_TOKEN`, 128),
    environment: text(env[`${prefix}DB_ENVIRONMENT`], `${prefix}DB_ENVIRONMENT`, 16),
    identity: text(env[`${prefix}DB_IDENTITY`], `${prefix}DB_IDENTITY`, 16),
    principalId: text(env[`${prefix}DB_PRINCIPAL_ID`], `${prefix}DB_PRINCIPAL_ID`, 256),
    functions: functionPins(parseJson(rawFunctions, `${prefix}DB_FUNCTIONS_JSON`)),
  } : undefined;
  return buildExampleLarkCliHostConfig({
    ...(profile ? { profile } : {}),
    ...(cwd ? { cwd } : {}),
    ...(base ? { base } : {}),
    ...(database ? { database } : {}),
  });
}

export function createExampleLarkCliHost(input, options = {}) {
  const config = buildExampleLarkCliHostConfig(input);
  const shared = {
    ...(config.profile ? { profile: config.profile } : {}),
    ...(config.cwd ? { cwd: config.cwd } : {}),
    ...(options.binary ? { binary: options.binary } : {}),
    ...(options.env ? { env: options.env } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.expiresInMs ? { expiresInMs: options.expiresInMs } : {}),
    ...(options.cacheMs ? { cacheMs: options.cacheMs } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.execFileImpl ? { execFileImpl: options.execFileImpl } : {}),
  };
  return Object.freeze({
    config,
    ...(config.base ? { baseClient: createLarkBaseCliClient(config.base, shared) } : {}),
    ...(config.database ? { databaseClient: createLarkDatabaseCliClient(config.database, shared) } : {}),
  });
}

export function createExampleLarkCliHostFromEnv(env = process.env, hostOptions = {}, envOptions = {}) {
  return createExampleLarkCliHost(buildExampleLarkCliHostConfigFromEnv(env, envOptions), hostOptions);
}
