import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { get } from 'node:http';
import { MESSAGE_TURN_STORE_METHODS } from 'agentic-gateway/connectors/message-channel-store';
import { whatsappBusinessToolsMcp, whatsappSetupHandoff } from 'agentic-gateway/connectors/whatsapp-business-tools-mcp';
import { createHostedMcpGateway, discoverProviderProfiles } from 'agentic-gateway/provider-profiles';
import { MCP_BEARER_TOKEN_ENV, MCP_HTTP_PATH } from '../mcp/http.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { createGatewayToolRegistry } from '../mcp/tools.mjs';
import { createGatewayServer } from '../server.mjs';
import { HOUR, fixture, productHandler } from './message-channel-fixture.mjs';

const SETUP = 'gateway.whatsapp_business_tools.setup';
const SEND = 'gateway.whatsapp_cloud.send';
const noNetwork = async () => assert.fail('no provider request');
const draft = { kind: 'text', text: 'From a person' };

test('V1: the setup handoff describes the steps offline and carries no credential', async () => {
  const server = createGatewayMcpServer({ env: { WHATSAPP_CLOUD_ACCESS_TOKEN: 'secret-value' }, fetchImpl: noNetwork });
  const result = await server.callTool(SETUP, { origin: 'https://gateway.example.com' });
  assert.deepEqual([result.networkDispatched, result.requiresUserAction], [false, true]);
  assert.deepEqual(result.webhook, {
    url: 'https://gateway.example.com/webhooks/whatsapp-cloud',
    topic: 'whatsapp_business_account',
    fields: ['messages', 'message_template_status_update', 'account_update', 'phone_number_name_update'],
  });
  assert.deepEqual(result.hostEnv.map(entry => entry.name).sort(), ['AGENTIC_GATEWAY_ENABLE_TIER2', 'AGENTIC_GATEWAY_MCP_BEARER_TOKEN',
    'AGENTIC_GATEWAY_WHATSAPP_APP_SECRET', 'AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_CLOUD_ACCESS_TOKEN',
    'WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID', 'WHATSAPP_CLOUD_PHONE_NUMBER_ID']);
  assert.deepEqual([result.costPolicy.paymentMethod, result.costPolicy.templateSends], ['none', 'off']);
  assert.doesNotMatch(JSON.stringify(result), /secret-value|tools\/call/u);
  assert.deepEqual(result.mcp, { url: `https://gateway.example.com${MCP_HTTP_PATH}`, callerTokenEnv: MCP_BEARER_TOKEN_ENV });
  assert.ok(result.prerequisites.some(item => item.includes('Meta app')), 'the app secret needs an app');
  const plain = await server.callTool(SETUP, {});
  assert.deepEqual([plain.webhook.path, plain.mcp.path], ['/webhooks/whatsapp-cloud', MCP_HTTP_PATH]);

  const { tools, supportedClients, scopes, status } = whatsappBusinessToolsMcp;
  assert.deepEqual([tools.length, supportedClients.length, scopes.length, status], [20, 6, 3, 'beta']);
  assert.ok(Object.isFrozen(tools[0]) && Object.isFrozen(whatsappSetupHandoff().steps[0].tools));
  const names = new Set(tools.map(item => item.tool));
  const tier2 = createGatewayToolRegistry({ env: {}, enableTier2: true });
  assert.equal(result.steps.length, 7);
  for (const name of result.steps.flatMap(step => step.tools)) assert.ok(names.has(name) || tier2.hasTool(name), name);
  for (const { gateway } of tools) assert.ok(gateway === null || tier2.hasTool(gateway), gateway);
});

test('V13: the steps work in the order given, with only the values the handoff names', { timeout: 15000 }, async t => {
  const { steps, hostEnv, webhook } = whatsappSetupHandoff({ origin: 'https://gateway.example.com' });
  const chosen = 'v'.repeat(40);
  let env = {};
  const reached = [];
  for (const { where, tools } of steps) {
    if (where === 'gateway-host') {
      env = Object.fromEntries(hostEnv.map(({ name, value }) => [name, value === '1' ? value : chosen]));
      reached.push('bound');
    } else if (tools.includes('whatsapp_biz_configure_webhooks')) {
      // Meta sends this request as soon as the address is configured.
      const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, revision: null, env });
      t.after(() => gateway.close());
      const query = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': chosen, 'hub.challenge': '4242' });
      reached.push((await fetch(`${gateway.url}${new URL(webhook.url).pathname}?${query}`)).status);
    } else if (where === 'gateway') {
      const registry = createGatewayToolRegistry({ env });
      reached.push(...tools.map(name => registry.hasTool(name)));
    }
  }
  assert.deepEqual(reached, ['bound', 200, true]);
  const { description } = createGatewayToolRegistry({ env }).listTools().find(tool => tool.name === SEND).inputSchema.properties.draft;
  for (const field of ['text: "', 'buttons: [{ id, title }]', 'rows: [{ id, title, description }]', 'location-request (text)']) assert.ok(description.includes(field), field);
});

test('F2: a turn store that never answers does not hold the caller past the HTTP limit', { timeout: 15000 }, async t => {
  const f = await handedOff();
  let release;
  f.store = { ...f.store, reserve: () => new Promise((_, fail) => { release = () => fail(new Error('offline')); }) };
  f.start();
  const token = 't'.repeat(40);
  const gateway = await createGatewayServer({
    host: '127.0.0.1', port: 0, revision: null, messageChannel: f.channel,
    env: { AGENTIC_GATEWAY_ENABLE_TIER2: '1', AGENTIC_GATEWAY_MCP_BEARER_TOKEN: token }, mcpOptions: { fetchImpl: noNetwork, timeoutMs: 100 },
  });
  t.after(() => { release?.(); return gateway.close(); });
  const response = await fetch(`${gateway.url}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: SEND, arguments: { turnId: f.turnId, draft, confirmSend: true } } }),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 504);
});

test('V1: invalid origins are refused and the open-data profile does not serve the handoff', async () => {
  for (const origin of ['http://gateway.example.com', 'https://user:pw@gateway.example.com', 'https://gateway.example.com/path',
    'https://gateway.example.com?a=1', 'https://gateway.example.com#a', 'https://', `https://${'a'.repeat(250)}.com`, 42]) {
    assert.throws(() => whatsappSetupHandoff({ origin }), { code: 'WHATSAPP_SETUP_INVALID_ORIGIN' }, String(origin));
  }
  await assert.rejects(createGatewayMcpServer({ env: {} }).callTool(SETUP, { origin: 'http://gateway.example.com' }),
    { code: 'WHATSAPP_SETUP_INVALID_ORIGIN' });
  assert.equal(createGatewayToolRegistry({ profile: 'open-data', enableOpenData: true, env: {} }).hasTool(SETUP), false);
  const profile = discoverProviderProfiles(['web-standard-runtime']).find(item => item.manifest.id === 'messaging/whatsapp-business-tools-mcp');
  assert.deepEqual(profile.routes, [{ route: 'offline', available: true, missing: [] }]);
});

async function handedOff() {
  const f = fixture({ handler: productHandler });
  assert.equal(await f.say('person', { id: 'wamid.person' }), 'sent');
  f.sent.length = 0;
  f.turnId = f.turn('wamid.person').turnId;
  return f;
}
const replyServer = messageChannel => createGatewayMcpServer({ env: {}, enableTier2: true, fetchImpl: noNetwork, messageChannel });

test('V2: a Gateway host answers a handed-off turn once through its message channel', { timeout: 15000 }, async t => {
  const f = await handedOff();
  const token = 't'.repeat(40);
  const gateway = await createGatewayServer({
    host: '127.0.0.1', port: 0, revision: null, messageChannel: f.channel,
    env: { AGENTIC_GATEWAY_ENABLE_TIER2: '1', AGENTIC_GATEWAY_MCP_BEARER_TOKEN: token },
    mcpOptions: { fetchImpl: noNetwork },
  });
  t.after(() => gateway.close());
  const send = async () => {
    const response = await fetch(`${gateway.url}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: SEND, arguments: { turnId: f.turnId, draft, confirmSend: true } } }),
    });
    return (await response.json()).result.structuredContent;
  };
  assert.deepEqual(await send(), { state: 'sent', reason: null, detail: null });
  assert.equal((await send()).reason, 'already_answered');
  assert.equal(f.sent.length, 1);
  assert.equal(f.store.snapshot().reservations['2026-12'], 2);
});

test('V3: replies without a channel, past the window or cap, or as templates send nothing', async () => {
  const f = await handedOff();
  const call = { turnId: f.turnId, draft, confirmSend: true };
  await assert.rejects(replyServer(null).callTool(SEND, call), { code: 'WHATSAPP_CHANNEL_REQUIRED' });
  await assert.rejects(replyServer(f.channel).callTool(SEND, { ...call, to: '15550100001' }));
  await assert.rejects(replyServer(f.channel).callTool(SEND, { tool: 'messages/send_text', arguments: {}, confirmSend: true }));
  const template = await replyServer(f.channel).callTool(SEND, { ...call, draft: { kind: 'template', template_name: 'hello_world', language_code: 'en_US' } });
  assert.equal(template.reason, 'draft_refused');
  f.start({ policy: { monthlyCap: 1 } });
  assert.equal((await replyServer(f.channel).callTool(SEND, call)).reason, 'cap_reached');
  f.start();
  f.now += 24 * HOUR;
  assert.equal((await replyServer(f.channel).callTool(SEND, call)).reason, 'window_closed');
  assert.equal(f.sent.length, 0);
});

test('V2: closing the host waits for an open reply, but not for the connection it came on', { timeout: 15000 }, async () => {
  const f = await handedOff();
  let accept;
  const reached = new Promise(resolve => {
    f.start({ send: () => { resolve(); return new Promise(done => { accept = () => done({ messages: [{ id: 'wamid.reply' }] }); }); } });
  });
  const token = 't'.repeat(40);
  const gateway = await createGatewayServer({
    host: '127.0.0.1', port: 0, revision: null, messageChannel: f.channel,
    env: { AGENTIC_GATEWAY_ENABLE_TIER2: '1', AGENTIC_GATEWAY_MCP_BEARER_TOKEN: token }, mcpOptions: { fetchImpl: noNetwork },
  });
  const answer = fetch(`${gateway.url}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: SEND, arguments: { turnId: f.turnId, draft, confirmSend: true } } }),
  }).then(response => response.json());
  await reached;
  const startedAt = performance.now();
  const closed = gateway.close().then(() => performance.now() - startedAt);
  accept();
  assert.equal((await answer).result.structuredContent.state, 'sent');
  assert.ok(await closed < 3000, 'a kept connection must not hold the host open until the limit');
});

test('an answer that is ready only after the host began to close still arrives whole', { timeout: 15000 }, async () => {
  const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, revision: null, env: {} });
  // Larger than any socket buffer, so the server still holds most of it while the client is not reading.
  const answer = Buffer.alloc(32 * 1024 * 1024);
  gateway.server.removeAllListeners('request');
  const asked = new Promise(resolve => gateway.server.on('request', (_request, response) => resolve(response)));
  const answered = new Promise((resolve, reject) => get(gateway.url, resolve).once('error', reject));
  const response = await asked;
  const closed = gateway.close();
  response.end(answer);
  const incoming = await answered;
  await new Promise(resolve => setTimeout(resolve, 350));
  let received = 0;
  for await (const chunk of incoming) received += chunk.length;
  assert.equal(received, answer.length);
  await closed;
});

test('V2: a reply that times out is unknown and is not sent again', async () => {
  const f = await handedOff();
  f.start({ policy: { sendTimeoutMs: 20 }, send: () => new Promise(() => {}) });
  const call = { turnId: f.turnId, draft, confirmSend: true };
  assert.deepEqual(await replyServer(f.channel).callTool(SEND, call), { state: 'unknown', reason: 'send_timeout', detail: null });
  assert.equal((await replyServer(f.channel).callTool(SEND, call)).reason, 'already_answered');
  assert.equal(f.sent.length, 1);
});

test('V2: whichever store call fails around a reply, the caller hears no less than the truth', async () => {
  const REFUSED = 'MESSAGE_STORE_UNAVAILABLE';
  const told = [];
  for (const written of [false, true]) {
    for (let failing = 1; failing < 20; failing += 1) {
      const f = await handedOff();
      const working = f.store;
      let calls = 0;
      const failOnce = name => async (...args) => {
        calls += 1;
        if (calls !== failing) return working[name](...args);
        if (written) await working[name](...args);
        throw new Error('offline');
      };
      f.store = { ...working, ...Object.fromEntries(MESSAGE_TURN_STORE_METHODS.map(name => [name, failOnce(name)])) };
      f.start();
      const ask = () => replyServer(f.channel).callTool(SEND, { turnId: f.turnId, draft, confirmSend: true })
        .then(({ state }) => state, error => error.code);
      const first = await ask();
      told.push(first);
      if (calls < failing) break;
      f.store = working;
      f.start();
      await f.channel.drain();
      const again = await ask();
      // One turn never gets two replies. A refusal can be repeated until the reply has left; `unknown` cannot.
      if (first === REFUSED) assert.equal(f.sent.length, 1);
      else assert.deepEqual([again, f.sent.length <= 1], ['withheld', true]);
    }
  }
  const expected = [REFUSED, REFUSED, REFUSED, 'unknown', 'unknown', 'unknown', 'sent'];
  assert.deepEqual(told, [...expected, ...expected]);
});

test('V2: an outcome that was recorded is told as recorded, although the store fails right after it', async () => {
  const f = await handedOff();
  const working = f.store;
  let recorded = false;
  f.store = {
    ...working,
    advance: async (...args) => { const done = await working.advance(...args); recorded = true; return done; },
    turn: async (...args) => { if (recorded) throw new Error('offline'); return working.turn(...args); },
  };
  f.start({ send: async () => { throw Object.assign(new Error('refused'), { status: 429 }); } });
  assert.deepEqual(await replyServer(f.channel).callTool(SEND, { turnId: f.turnId, draft, confirmSend: true }),
    { state: 'withheld', reason: 'provider_refused', detail: null });
});

test('V8: the generic hosted path refuses the Meta MCP host', async () => {
  const reserve = effect => ({ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 5000, bearerToken: 'fixture' });
  const binding = { provider: 'self-hosted-mcp', endpoint: 'https://mcp.example.com/mcp', tools: ['whatsapp_biz_delete_template'], readOnly: true, reserve };
  for (const endpoint of [whatsappBusinessToolsMcp.endpoint, 'https://MCP.FACEBOOK.COM./whatsapp_business_tools']) {
    await assert.rejects(createHostedMcpGateway([{ ...binding, endpoint }], { fetchImpl: noNetwork }), /MCP_DEDICATED_PROVIDER_REQUIRED/);
  }
  assert.ok(await createHostedMcpGateway([binding], { fetchImpl: noNetwork }));
});

test('V9: the consumer-extracted messaging modules import only one another', () => {
  const modules = ['whatsapp-interactive', 'whatsapp-webhook', 'whatsapp-cloud', 'message-channel-store', 'message-channel'];
  for (const name of modules) {
    const source = readFileSync(new URL(`../connectors/${name}.mjs`, import.meta.url), 'utf8');
    for (const [, target] of source.matchAll(/(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/gu)) {
      assert.ok(modules.some(other => target === `./${other}.mjs`), `${name} imports ${target}`);
    }
  }
  const setup = readFileSync(new URL('../connectors/whatsapp-business-tools-mcp.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(setup, /node:|fetch\(/u);
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).dependencies, undefined);
});
