import assert from 'node:assert/strict';
import test from 'node:test';
import { createLarkCliFetch, createLarkCliReserve, readLarkCliIdentity } from '../connectors/lark-cli.mjs';
import { LARK_DATABASE_ORIGIN } from '../connectors/lark-base-database.mjs';

function execHost(steps) {
  const calls = [];
  const execFileImpl = (file, args, options, callback) => {
    const step = steps[calls.length];
    calls.push({ file, args, options });
    if (!step) callback(Object.assign(new Error('unexpected'), { stdout: '', stderr: '' }));
    else if (step.error) callback(Object.assign(new Error(step.error.message ?? 'boom'), step.error), step.stdout ?? '', step.stderr ?? '');
    else callback(null, step.stdout ?? JSON.stringify(step.payload), step.stderr ?? '');
  };
  return { calls, execFileImpl };
}

const effect = Object.freeze({
  provider: 'lark',
  sourceId: 'source_1',
  baseToken: 'app_1',
  tableId: 'tbl_1',
  viewId: null,
  identity: 'user',
  principalId: 'ou_user_1',
  operation: 'fields',
  endpoint: `${LARK_DATABASE_ORIGIN}/open-apis/bitable/v1/apps/app_1/tables/tbl_1/fields?page_size=100`,
  method: 'GET',
  bodyJson: null,
});

test('reads user identity from lark-cli whoami', async () => {
  const host = execHost([{
    payload: {
      profile: 'cli_app',
      appId: 'cli_app',
      identity: 'user',
      available: true,
      tokenStatus: 'ready',
      onBehalfOf: { openId: 'ou_user_1', userName: 'Test User' },
    },
  }]);
  const session = await readLarkCliIdentity({ execFileImpl: host.execFileImpl, cwd: '/tmp/work' });
  assert.deepEqual(session, {
    profile: 'cli_app',
    appId: 'cli_app',
    identity: 'user',
    available: true,
    tokenStatus: 'ready',
    principalId: 'ou_user_1',
    userName: 'Test User',
  });
  assert.deepEqual(host.calls[0].args, ['whoami', '--json', '--as', 'user']);
  assert.equal(host.calls[0].options.cwd, '/tmp/work');
  assert.equal(host.calls[0].options.env.LARKSUITE_CLI_NO_UPDATE_NOTIFIER, '1');
});

test('maps GET requests to lark-cli api with structured params', async () => {
  const host = execHost([{ payload: { ok: true, data: { items: [{ id: 1 }], has_more: false } } }]);
  const fetchImpl = createLarkCliFetch({ execFileImpl: host.execFileImpl, profile: 'cli_app' });
  const response = await fetchImpl(`${LARK_DATABASE_ORIGIN}/open-apis/base/v3/apps/app_1?foo=bar&foo=baz`, { method: 'GET' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { code: 0, data: { items: [{ id: 1 }], has_more: false } });
  assert.deepEqual(host.calls[0].args, [
    '--profile', 'cli_app',
    'api', 'GET', '/open-apis/base/v3/apps/app_1',
    '--as', 'user', '--json',
    '--params', '{"foo":["bar","baz"]}',
  ]);
});

test('maps POST requests to lark-cli api with JSON body', async () => {
  const host = execHost([{ payload: { code: 0, data: { rows: [{ id: 'r1' }], row_count: 1 } } }]);
  const fetchImpl = createLarkCliFetch({ execFileImpl: host.execFileImpl, identity: 'bot' });
  const response = await fetchImpl(`${LARK_DATABASE_ORIGIN}/open-apis/base/v3/sites/site_1/functions/list/invoke?env=preview`, {
    method: 'POST',
    body: '{"params":{"limit":1}}',
  });
  assert.deepEqual(await response.json(), { code: 0, data: { rows: [{ id: 'r1' }], row_count: 1 } });
  assert.deepEqual(host.calls[0].args, [
    'api', 'POST', '/open-apis/base/v3/sites/site_1/functions/list/invoke',
    '--as', 'bot', '--json',
    '--params', '{"env":"preview"}',
    '--data', '{"params":{"limit":1}}',
  ]);
});

test('reserve verifies principal against active CLI identity and caches session reads', async () => {
  let now = 1_000;
  const authorized = [];
  const host = execHost([{
    payload: {
      profile: 'cli_app',
      appId: 'cli_app',
      identity: 'user',
      available: true,
      tokenStatus: 'ready',
      onBehalfOf: { openId: 'ou_user_1', userName: 'Test User' },
    },
  }]);
  const reserve = createLarkCliReserve({
    execFileImpl: host.execFileImpl,
    cacheMs: 10_000,
    now: () => now,
    authorize(nextEffect, session) {
      authorized.push({ nextEffect, session });
    },
  });
  const first = await reserve(effect);
  now += 100;
  const second = await reserve(effect);
  assert.equal(host.calls.length, 1);
  assert.equal(first.effect, effect);
  assert.equal(second.effect, effect);
  assert.equal(first.freeTier, true);
  assert.equal(first.providerHardCapUsd, 0);
  assert.equal(first.reservedCalls, 1);
  assert.match(first.bearerToken, /^lark-cli-user-/);
  assert.equal(authorized.length, 2);
  assert.equal(authorized[0].session.principalId, 'ou_user_1');
});

test('reserve rejects principal drift and CLI errors do not leak stderr', async () => {
  const host = execHost([{
    payload: {
      profile: 'cli_app',
      appId: 'cli_app',
      identity: 'user',
      available: true,
      tokenStatus: 'ready',
      onBehalfOf: { openId: 'ou_other', userName: 'Other User' },
    },
  }]);
  const reserve = createLarkCliReserve({ execFileImpl: host.execFileImpl });
  await assert.rejects(reserve(effect), /LARK_CLI_BRIDGE_PRINCIPAL_MISMATCH/);

  const secret = 'super-secret-token';
  const failedHost = execHost([{ error: { code: 1 }, stderr: secret }]);
  const fetchImpl = createLarkCliFetch({ execFileImpl: failedHost.execFileImpl });
  await assert.rejects(fetchImpl(`${LARK_DATABASE_ORIGIN}/open-apis/base/v3/apps/app_1`, { method: 'GET' }), error => {
    assert.equal(error.message, 'LARK_CLI_BRIDGE_CLI_REQUEST_FAILED');
    assert.ok(!String(error).includes(secret));
    assert.ok(!JSON.stringify(error).includes(secret));
    return true;
  });
});
