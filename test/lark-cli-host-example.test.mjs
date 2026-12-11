import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExampleLarkCliHostConfigFromEnv, createExampleLarkCliHost, createExampleLarkCliHostFromEnv } from '../docs/lark-cli-host-example.mjs';
import { digestLarkDatabaseReadContract } from '../connectors/lark-base-database.mjs';

const contract = {
  functionId: 'listTasks',
  functionType: 'sql',
  access: 'read',
  schemaStatus: 'ready',
  agentTool: true,
  inputSchema: {
    type: 'object',
    properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
    required: ['limit'],
  },
};
const pin = await digestLarkDatabaseReadContract(contract);

function execHost() {
  const calls = [];
  const execFileImpl = (_file, args, options, callback) => {
    calls.push({ args, options });
    const command = args[0] === '--profile' ? args.slice(2) : args;
    if (command[0] === 'whoami') {
      callback(null, JSON.stringify({
        profile: 'cli_app',
        appId: 'cli_app',
        identity: command[command.length - 1],
        available: true,
        tokenStatus: 'ready',
        onBehalfOf: { openId: 'ou_user_1', userName: 'Example User' },
      }), '');
      return;
    }
    const method = command[1];
    const path = command[2];
    if (path.includes('/bitable/')) {
      if (method === 'GET') {
        callback(null, JSON.stringify({ ok: true, data: { items: [
          { field_id: 'fld_done', field_name: 'Done', type: 7 },
          { field_id: 'fld_title', field_name: 'Title', type: 1 },
        ], has_more: false } }), '');
      } else {
        callback(null, JSON.stringify({ ok: true, data: { items: [
          { record_id: 'rec_1', fields: { Done: false, Title: 'Example row' } },
        ], has_more: false } }), '');
      }
      return;
    }
    if (method === 'GET') {
      callback(null, JSON.stringify({ ok: true, data: { function: contract } }), '');
      return;
    }
    callback(null, JSON.stringify({ ok: true, data: { rows: [{ record_id: 'rec_1', title: 'Task' }], row_count: 1 } }), '');
  };
  return { calls, execFileImpl };
}

test('example host builds both CLI-backed Lark clients from explicit config', async () => {
  const host = execHost();
  const example = createExampleLarkCliHost({
    profile: 'cli_app',
    cwd: '/tmp/example-host',
    base: {
      sourceId: 'source_base',
      baseToken: 'app_base',
      tableId: 'tbl_base',
      principalId: 'ou_user_1',
      fieldIds: ['fld_done', 'fld_title'],
    },
    database: {
      sourceId: 'source_db',
      siteToken: 'site_db',
      environment: 'preview',
      identity: 'user',
      principalId: 'ou_user_1',
      functions: [{ functionId: 'listTasks', contractDigest: pin }],
    },
  }, { execFileImpl: host.execFileImpl });
  const baseValue = await example.baseClient.read();
  const dbValue = await example.databaseClient.read({ functionId: 'listTasks', params: { limit: 1 } });
  assert.equal(baseValue.rows.length, 1);
  assert.equal(dbValue.rowCount, 1);
  assert.equal(example.config.profile, 'cli_app');
  assert.equal(host.calls[0].options.cwd, '/tmp/example-host');
  assert.equal(host.calls[0].args[0], '--profile');
  assert.equal(host.calls[0].args[1], 'cli_app');
});

test('example host rejects empty or unsafe config eagerly', () => {
  assert.throws(() => createExampleLarkCliHost({}), /at least one of base or database is required/);
  assert.throws(() => createExampleLarkCliHost({
    base: { sourceId: 'ok', baseToken: 'ok', tableId: 'ok', principalId: 'constructor', fieldIds: ['fld_1'] },
  }), /principalId/);
  assert.throws(() => createExampleLarkCliHost({
    database: {
      sourceId: 'ok',
      siteToken: 'ok',
      environment: 'preview',
      identity: 'user',
      principalId: 'ou_user_1',
      functions: [{ functionId: 'listTasks', contractDigest: 'sha256:x' }, { functionId: 'listTasks', contractDigest: 'sha256:y' }],
    },
  }), /must not repeat functionId/);
});

test('example host loads explicit base and database config from env', async () => {
  const host = execHost();
  const env = {
    AGENTIC_GATEWAY_LARK_PROFILE: 'cli_app',
    AGENTIC_GATEWAY_LARK_CWD: '/tmp/example-env-host',
    AGENTIC_GATEWAY_LARK_BASE_SOURCE_ID: 'source_base',
    AGENTIC_GATEWAY_LARK_BASE_TOKEN: 'app_base',
    AGENTIC_GATEWAY_LARK_BASE_TABLE_ID: 'tbl_base',
    AGENTIC_GATEWAY_LARK_BASE_PRINCIPAL_ID: 'ou_user_1',
    AGENTIC_GATEWAY_LARK_BASE_FIELD_IDS: 'fld_done, fld_title',
    AGENTIC_GATEWAY_LARK_DB_SOURCE_ID: 'source_db',
    AGENTIC_GATEWAY_LARK_DB_SITE_TOKEN: 'site_db',
    AGENTIC_GATEWAY_LARK_DB_ENVIRONMENT: 'preview',
    AGENTIC_GATEWAY_LARK_DB_IDENTITY: 'user',
    AGENTIC_GATEWAY_LARK_DB_PRINCIPAL_ID: 'ou_user_1',
    AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON: JSON.stringify([{ functionId: 'listTasks', contractDigest: pin }]),
  };
  const config = buildExampleLarkCliHostConfigFromEnv(env);
  assert.equal(config.profile, 'cli_app');
  assert.deepEqual(config.base.fieldIds, ['fld_done', 'fld_title']);
  const example = createExampleLarkCliHostFromEnv(env, { execFileImpl: host.execFileImpl });
  const [baseValue, dbValue] = await Promise.all([
    example.baseClient.read(),
    example.databaseClient.read({ functionId: 'listTasks', params: { limit: 1 } }),
  ]);
  assert.equal(baseValue.rows.length, 1);
  assert.equal(dbValue.rowCount, 1);
  assert.equal(host.calls[0].options.cwd, '/tmp/example-env-host');
});

test('example env loader rejects invalid JSON and partial bindings', () => {
  assert.throws(() => buildExampleLarkCliHostConfigFromEnv({
    AGENTIC_GATEWAY_LARK_DB_SOURCE_ID: 'source_db',
    AGENTIC_GATEWAY_LARK_DB_SITE_TOKEN: 'site_db',
    AGENTIC_GATEWAY_LARK_DB_ENVIRONMENT: 'preview',
    AGENTIC_GATEWAY_LARK_DB_IDENTITY: 'user',
    AGENTIC_GATEWAY_LARK_DB_PRINCIPAL_ID: 'ou_user_1',
    AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON: 'not-json',
  }), /must be valid JSON/);
  assert.throws(() => buildExampleLarkCliHostConfigFromEnv({
    AGENTIC_GATEWAY_LARK_BASE_FIELD_IDS: 'fld_done',
  }), /BASE_SOURCE_ID/);
});
