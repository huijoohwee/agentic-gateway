import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { createGatewayServer } from '../server.mjs';
import { createMemoryTurnStore } from 'agentic-gateway/connectors/message-channel-store';
import { createMessageChannel } from 'agentic-gateway/connectors/message-channel';
import {
  WHATSAPP_WEBHOOK_ENV, WHATSAPP_WEBHOOK_MAX_BYTES, WHATSAPP_WEBHOOK_PATH, projectWhatsAppMessages, projectWhatsAppWebhookPayload,
} from '../connectors/whatsapp-webhook.mjs';

const APP_SECRET = 'throwaway-app-secret';
const VERIFY_TOKEN = 'throwaway-verify-token';
const PHONE_NUMBER_ID = '100000000000001';
const NOW = Date.UTC(2026, 11, 28, 2);
const env = { [WHATSAPP_WEBHOOK_ENV.verifyToken]: VERIFY_TOKEN, [WHATSAPP_WEBHOOK_ENV.appSecret]: APP_SECRET };
const seconds = String(NOW / 1000);

const message = (id, content = { type: 'text', text: { body: 'What is near this shop?' } }, sender = { from: '15550100001', from_user_id: 'ZZ.FictionalAda0001' }) =>
  ({ ...sender, id, timestamp: seconds, ...content });
const delivery = (value, field = 'messages') => JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [{ id: '200000000000002', changes: [{ field, value: { metadata: { phone_number_id: PHONE_NUMBER_ID }, ...value } }] }],
});
const sign = (body, secret = APP_SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

function channelFixture(overrides = {}) {
  const store = createMemoryTurnStore();
  const handled = [];
  const sent = [];
  const events = [];
  const channel = createMessageChannel({
    store,
    handler: async turn => { handled.push(turn); return { kind: 'text', text: 'One reply' }; },
    send: async call => { sent.push(call); return { messages: [{ id: 'wamid.reply' }] }; },
    clock: () => NOW,
    policy: { phoneNumberId: PHONE_NUMBER_ID, senderKeySecret: 'throwaway-sender-secret', timeZone: 'Asia/Singapore' },
    onEvent: event => events.push(event),
    ...overrides,
  });
  return { store, handled, sent, events, channel };
}

async function serve(t, messageChannel) {
  const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, revision: null, env, messageChannel });
  t.after(() => gateway.close());
  const url = gateway.url + WHATSAPP_WEBHOOK_PATH;
  const post = async (body, headers = { 'x-hub-signature-256': sign(body) }) => {
    const response = await fetch(url, { method: 'POST', headers, body });
    return { status: response.status, body: await response.json() };
  };
  return { url, post };
}

test('V11: refusals use the agreed status codes with and without a channel', { timeout: 15000 }, async t => {
  for (const messageChannel of [undefined, channelFixture().channel]) {
    const { url, post } = await serve(t, messageChannel);
    const body = delivery({ messages: [message('wamid.a')] });
    for (const headers of [
      {}, { 'x-hub-signature-256': 'sha256=short' }, { 'x-hub-signature-256': 'md5=1' },
      { 'x-hub-signature-256': sign(body, 'another-secret') }, { 'x-hub-signature-256': sign(body + ' ') },
    ]) assert.deepEqual(await post(body, headers), { status: 401, body: { error: 'invalid_signature' } });

    const challenge = query => fetch(`${url}?${new URLSearchParams(query)}`).then(response => response.status);
    const good = { 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': '42' };
    assert.equal(await challenge(good), 200);
    assert.equal(await challenge({ ...good, 'hub.verify_token': 'wrong' }), 403);
    assert.equal(await challenge({ 'hub.mode': 'subscribe', 'hub.challenge': '42' }), 403);
    assert.equal(await challenge({ ...good, 'hub.mode': 'unsubscribe' }), 403);

    assert.deepEqual(await post('not json'), { status: 200, body: { ok: false, verifiedSignature: true, refusal: 'WHATSAPP_INVALID_WEBHOOK' } });
    assert.deepEqual(await post('{"object":"page","entry":[]}'), {
      status: 200, body: { ok: false, verifiedSignature: true, refusal: 'WHATSAPP_UNSUPPORTED_WEBHOOK_OBJECT' },
    });
  }
});

test('V11: this route reads up to 3 MB and answers 413 above it on a usable connection', { timeout: 20000 }, async t => {
  const { store, channel } = channelFixture();
  const { url, post } = await serve(t, channel);
  const bare = delivery({ messages: [message('wamid.large')] });
  const exact = bare + ' '.repeat(WHATSAPP_WEBHOOK_MAX_BYTES - bare.length);
  assert.equal(exact.length, 3 * 1024 * 1024);
  assert.equal((await post(exact)).body.accepted, 1);
  assert.deepEqual(await post(exact + ' '), { status: 413, body: { error: 'request_too_large' } });

  // The same answer must reach a sender that streams without declaring a length.
  const streamed = await new Promise((resolve, reject) => {
    const outgoing = httpRequest(url, { method: 'POST', headers: { 'x-hub-signature-256': sign('x') } }, response => {
      response.resume();
      response.once('end', () => resolve(response.statusCode));
    });
    outgoing.once('error', reject);
    for (let part = 0; part < 6; part += 1) outgoing.write(Buffer.alloc(1024 * 1024, 32));
    outgoing.end();
  });
  assert.equal(streamed, 413);
  assert.equal(store.snapshot().turns.length, 1);
});

test('V11: each message ID reaches the handler once, and other bytes under the same ID are refused', { timeout: 15000 }, async t => {
  const { store, handled, sent, events, channel } = channelFixture();
  const { post } = await serve(t, channel);
  const first = delivery({ messages: [message('wamid.a')] });
  assert.deepEqual((await post(first)).body, { ok: true, verifiedSignature: true, accepted: 1, replayed: 0, refused: 0 });
  // A retry can group messages differently and order their keys differently.
  const { id, ...rest } = message('wamid.a');
  const regrouped = await post(delivery({ messages: [{ ...rest, id }, message('wamid.b'), message('wamid.b')] }));
  assert.deepEqual(regrouped.body, { ok: true, verifiedSignature: true, accepted: 1, replayed: 2, refused: 0 });
  const conflict = await post(delivery({ messages: [message('wamid.a', { type: 'text', text: { body: 'Other' } })] }));
  assert.deepEqual(conflict, { status: 200, body: { ok: true, verifiedSignature: true, accepted: 0, replayed: 0, refused: 1 } });
  await Promise.all([post(first), post(first), post(first)]);
  await channel.drain();
  assert.deepEqual(handled.map(turn => turn.messageId), ['wamid.a', 'wamid.b']);
  assert.equal(sent.length, 2);
  assert.deepEqual(store.snapshot().refusals.map(entry => entry.code), ['message_id_conflict']);
  assert.equal(events.filter(event => event.type === 'refusal').length, 1);
});

test('V11: the answer is sent after the turn is stored and before the handler finishes', { timeout: 15000 }, async t => {
  let release;
  const finished = new Promise(resolve => { release = resolve; });
  const { store, channel } = channelFixture({ handler: async () => { await finished; return null; } });
  const { post } = await serve(t, channel);
  assert.equal((await post(delivery({ messages: [message('wamid.a')] }))).status, 200);
  assert.equal(store.snapshot().turns[0].state, 'received');
  release();
  await channel.drain();
  assert.equal(store.snapshot().turns[0].state, 'withheld');
});

test('V11: a failed turn store answers 503 and the retry is handled once', { timeout: 15000 }, async t => {
  const memory = createMemoryTurnStore();
  let failing = 'accept';
  const guard = name => async (...args) => {
    if (failing === name) throw new Error('offline');
    return memory[name](...args);
  };
  const store = { ...memory, accept: guard('accept'), refuse: guard('refuse'), closeSending: guard('closeSending') };
  const { handled, channel } = channelFixture({ store });
  const { post } = await serve(t, channel);
  const body = delivery({ messages: [message('wamid.a')] });
  const unavailable = { status: 503, body: { error: 'turn_store_unavailable' } };
  assert.deepEqual(await post(body), unavailable);
  failing = 'refuse';
  assert.deepEqual(await post('not json'), unavailable);
  failing = 'closeSending';
  assert.deepEqual(await post(delivery({ statuses: [{ id: 'x', status: 'sent', pricing: { billable: true } }] })), unavailable);
  failing = null;
  assert.equal((await post(body)).body.accepted, 1);
  assert.equal((await post(body)).body.replayed, 1);
  await channel.drain();
  assert.equal(handled.length, 1);
});

test('V12: every message kind becomes one turn with its content, time, ID and sender key', async () => {
  const { handled, sent, channel } = channelFixture();
  const interactive = (type, value) => ({ type: 'interactive', interactive: { type, [type]: value } });
  const unsupported = name => ({ kind: 'unsupported', unsupportedType: name });
  const cases = [
    [{ type: 'text', text: { body: 'One\nTwo\n\nThree ' } }, { kind: 'text', text: 'One\nTwo\n\nThree ' }],
    [interactive('button_reply', { id: 'pin', title: 'Share a pin' }), { kind: 'choice', choice: { id: 'pin', title: 'Share a pin' } }],
    [interactive('list_reply', { id: 'p1', title: 'Tin Kettle', description: 'Cafe' }), { kind: 'choice', choice: { id: 'p1', title: 'Tin Kettle' } }],
    [{ type: 'button', button: { payload: 'yes', text: 'Yes' } }, { kind: 'choice', choice: { id: 'yes', title: 'Yes' } }],
    [{ type: 'location', location: { latitude: 1.3, longitude: 103.8, name: 'Invented Arcade', address: '1 Nowhere Road' } },
      { kind: 'location', location: { latitude: 1.3, longitude: 103.8, name: 'Invented Arcade', address: '1 Nowhere Road' } }],
    [{ type: 'location', location: { latitude: 0, longitude: -180 } }, { kind: 'location', location: { latitude: 0, longitude: -180, name: null, address: null } }],
    [{ type: 'image', image: { id: '1', caption: 'x' } }, unsupported('image')],
    [{ type: 'audio', audio: { id: '1' } }, unsupported('audio')],
    [interactive('product', { retailer_id: '1' }), unsupported('product')],
    [{ type: 'unsupported', unsupported: { type: 'poll_creation' }, errors: [{ code: 131051 }] }, unsupported('poll_creation')],
    [{ type: 'unsupported', errors: [{ code: 131051 }] }, unsupported('unsupported')],
    [{ type: 'location', location: { latitude: 91, longitude: 0 } }, unsupported('location')],
    [{ type: 'text' }, unsupported('text')],
    [{ type: 'Strange Type!' }, unsupported('unknown')],
  ];
  const payload = projectWhatsAppWebhookPayload(delivery({ messages: cases.map(([content], index) => message(`wamid.${index}`, content)) }));
  assert.equal((await channel.receive(payload)).accepted, cases.length);
  await channel.drain();
  assert.equal(handled.length, cases.length);
  handled.forEach((turn, index) => {
    const { schema, channel: name, turnId, messageId, senderKey, at, first, ...content } = turn;
    assert.deepEqual({ schema, name, messageId, at }, { schema: 'agentic-gateway/message-turn/v1', name: 'whatsapp-cloud', messageId: `wamid.${index}`, at: NOW });
    assert.match(turnId, /^turn_[0-9a-f]{32}$/u);
    assert.equal(first, index === 0, 'one delivery holds one first message');
    assert.equal(senderKey, handled[0].senderKey);
    assert.deepEqual(content, cases[index][1]);
    assert.ok(Object.isFrozen(turn));
  });
  assert.equal(new Set(handled.map(turn => turn.turnId)).size, cases.length);
  assert.ok(sent.every(call => call.arguments.recipient === 'ZZ.FictionalAda0001'));
});

test('V12: a sender may have only a phone number or only a business-scoped ID', async () => {
  const { handled, sent, channel } = channelFixture();
  const text = { type: 'text', text: { body: 'Hi' } };
  const from = [{ from_user_id: 'ZZ.FictionalHidden02' }, { from: '15550100004' }, { from: '15550100001', from_user_id: 'ZZ.FictionalAda0001' }, { from_user_id: 'ZZ.FictionalAda0001' }];
  await channel.receive(projectWhatsAppWebhookPayload(delivery({ messages: from.map((sender, index) => message(`wamid.${index}`, text, sender)) })));
  await channel.drain();
  assert.deepEqual(sent.map(({ arguments: { to, recipient } }) => to ?? recipient), ['ZZ.FictionalHidden02', '15550100004', 'ZZ.FictionalAda0001', 'ZZ.FictionalAda0001']);
  const keys = handled.map(turn => turn.senderKey);
  assert.equal(new Set(keys).size, 3);
  assert.equal(keys[2], keys[3], 'losing the phone number keeps the same sender');
  assert.ok(keys.every(key => /^sender_[0-9a-f]{32}$/u.test(key)));
});

test('V12: messages that cannot become a turn are refused by name', async () => {
  const { store, handled, channel } = channelFixture();
  const { timestamp, ...timeless } = message('wamid.timeless');
  const refused = [
    [{ messages: [message('wamid.x', undefined, {})] }, 'sender_missing'],
    [{ messages: [timeless] }, 'timestamp_missing'],
    [{ messages: [{ type: 'text' }] }, 'message_malformed'],
    [{ messages: [null] }, 'message_malformed'],
    [{ messages: [message('wamid.y', { type: 'system', system: { type: 'user_changed_number' } })] }, 'system_message'],
    [{ messages: [message('wamid.z', { type: 'text', text: { body: 'x' }, group_id: 'g' })] }, 'group_message'],
    [{ metadata: { phone_number_id: '999' }, messages: [message('wamid.w')] }, 'other_phone_number'],
  ];
  for (const [value, code] of refused) {
    assert.deepEqual(await channel.receive(projectWhatsAppWebhookPayload(delivery(value))), { accepted: 0, replayed: 0, refused: 1 });
    assert.equal(store.snapshot().refusals.at(-1).code, code);
  }
  assert.equal(projectWhatsAppMessages(projectWhatsAppWebhookPayload(delivery({}, 'security'))).refusals[0].code, 'unsupported_field');
  await channel.drain();
  assert.equal(handled.length, 0);
});

test('V12: no message content, message ID or address reaches logs, events or the webhook answer', { timeout: 15000 }, async t => {
  const written = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, method, (...args) => written.push(args));
  for (const stream of [process.stdout, process.stderr]) {
    const original = stream.write.bind(stream);
    t.mock.method(stream, 'write', (chunk, ...rest) => { written.push(String(chunk)); return original(chunk, ...rest); });
  }
  const { events, channel, store } = channelFixture({
    handler: async turn => {
      if (turn.kind === 'text') throw Object.assign(new Error(`failed on ${turn.text}`), { code: turn.text });
      return { kind: 'text', text: 'zqzq-reply' };
    },
    send: async () => { throw Object.assign(new Error('refused 15550100001'), { status: 400, code: 'WHATSAPP_UPSTREAM_ERROR' }); },
  });
  const { post } = await serve(t, channel);
  const raw = delivery({ messages: [
    message('wamid.zqzq-id', { type: 'text', text: { body: 'zqzq-words' } }),
    message('wamid.zqzq-pin', { type: 'location', location: { latitude: 1.234567, longitude: 103.8, name: 'zqzq-name', address: 'zqzq-road' } }),
  ] });
  const answers = [await post(raw), await post(raw), await post(raw.replace('zqzq-words', 'zqzq-other'))];
  await channel.drain();
  const visible = JSON.stringify([written, events, answers]);
  for (const hidden of ['zqzq', '15550100001', 'FictionalAda', '1.234567']) assert.ok(!visible.includes(hidden), hidden);
  assert.ok(events.length >= 6);
  assert.deepEqual(store.snapshot().turns.map(({ state, reason, detail }) => [state, reason, detail]), [
    ['withheld', 'handler_failed', null], ['withheld', 'provider_refused', 'WHATSAPP_UPSTREAM_ERROR'],
  ]);
});

test('V11: the server resumes stored turns at start, repeats upkeep while idle and finishes open work on close', { timeout: 15000 }, async t => {
  const { store, sent, channel } = channelFixture();
  await channel.receive(projectWhatsAppWebhookPayload(delivery({ messages: [message('wamid.stored')] })));
  let drains = 0;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const counted = { ...channel, drain: () => { drains += 1; return channel.drain(); } };
  t.mock.timers.enable({ apis: ['setInterval'] });
  const gateway = await createGatewayServer({ host: '127.0.0.1', port: 0, revision: null, env, messageChannel: counted });
  await channel.idle();
  assert.deepEqual([drains, sent.length, store.snapshot().turns[0].state], [1, 1, 'sent']);
  t.mock.timers.tick(60_000);
  assert.equal(drains, 2);
  await channel.idle();

  const slow = channelFixture({ handler: async () => { await held; return null; } });
  const second = await createGatewayServer({ host: '127.0.0.1', port: 0, revision: null, env, messageChannel: slow.channel });
  await slow.channel.receive(projectWhatsAppWebhookPayload(delivery({ messages: [message('wamid.open')] })));
  void slow.channel.drain();
  const closed = second.close().then(() => slow.store.snapshot().turns[0].state);
  setTimeout(release, 20);
  assert.equal(await closed, 'withheld');

  await gateway.close();
  t.mock.timers.tick(120_000);
  assert.equal(drains, 2, 'upkeep ends with the server');
});

test('an observer that fails later stops neither the turn nor the process', { timeout: 15000 }, async t => {
  const unhandled = [];
  const note = error => unhandled.push(error.message);
  process.on('unhandledRejection', note);
  t.after(() => process.off('unhandledRejection', note));
  const { sent, channel } = channelFixture({ onEvent: async event => { throw new Error(`alert service offline for ${event.type}`); } });
  const { post } = await serve(t, channel);
  const change = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '2', changes: [{ field: 'account_update', value: { event: 'ACCOUNT_RESTRICTION' } }] }] });
  assert.equal((await post(change)).status, 200);
  assert.equal((await post(delivery({ messages: [message('wamid.a')] }))).status, 200);
  await channel.idle();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(sent.length, 1);
  assert.deepEqual(unhandled, []);
});

test('an account change beside a message is reported once, although the store failed and Meta sent it again', { timeout: 15000 }, async t => {
  const memory = createMemoryTurnStore();
  let failures = 2;
  const store = { ...memory, accept: async (...args) => {
    if (failures > 0) { failures -= 1; throw new Error('offline'); }
    return memory.accept(...args);
  } };
  const { events, channel } = channelFixture({ store });
  const { post } = await serve(t, channel);
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '2', changes: [
    { field: 'account_update', value: { event: 'VERIFIED_ACCOUNT' } },
    { field: 'messages', value: { metadata: { phone_number_id: PHONE_NUMBER_ID }, messages: [message('wamid.a')] } },
  ] }] });
  assert.deepEqual([(await post(body)).status, (await post(body)).status, (await post(body)).status], [503, 503, 200]);
  assert.equal(events.filter(event => event.type === 'account_change').length, 1);
});

test('account changes reach the host as bounded events and are not stored', { timeout: 15000 }, async t => {
  const { store, events, channel } = channelFixture();
  const { post } = await serve(t, channel);
  const before = store.snapshot();
  const cases = [
    ['message_template_status_update', { event: 'REJECTED', message_template_id: 1, message_template_name: 'order_update', message_template_language: 'en-US', reason: 'INVALID_FORMAT' },
      { event: 'REJECTED', message_template_name: 'order_update', message_template_language: 'en-US', reason: 'INVALID_FORMAT' }],
    ['account_update', { event: 'VERIFIED_ACCOUNT', phone_number: '15550100001' }, { event: 'VERIFIED_ACCOUNT' }],
    ['phone_number_name_update', { display_phone_number: '15550100001', decision: 'REJECTED', requested_verified_name: 'Shop', rejection_reason: 'NAME_FORMAT_UNACCEPTABLE' },
      { decision: 'REJECTED', rejection_reason: 'NAME_FORMAT_UNACCEPTABLE' }],
    ['account_update', { event: '15550100001' }, { event: null }],
  ];
  for (const [field, value] of cases) {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '200000000000002', changes: [{ field, value }] }] });
    const { status, body: answer } = await post(body);
    assert.deepEqual([status, answer.refused], [200, 0]);
  }
  assert.deepEqual(events.map(({ type, field, change }) => [type, field, change]), cases.map(([field, , change]) => ['account_change', field, change]));
  assert.doesNotMatch(JSON.stringify(events), /15550100001|Shop/u);
  assert.deepEqual(store.snapshot(), before);
  for (const field of ['security', 'constructor']) {
    assert.equal(projectWhatsAppMessages(projectWhatsAppWebhookPayload(delivery({}, field))).refusals[0].code, 'unsupported_field');
  }
});
