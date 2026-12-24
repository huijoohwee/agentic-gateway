import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGE_TURN_STORE_METHODS, createMemoryTurnStore } from '../connectors/message-channel-store.mjs';
import { admitReplyDraft, createMessageChannel } from '../connectors/message-channel.mjs';
import { projectWhatsAppWebhookPayload } from '../connectors/whatsapp-webhook.mjs';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 28, 2);

const record = (turnId, over = {}) => ({
  turnId, messageId: `wamid.${turnId}`, senderKey: 'sender_a', at: NOW, acceptedAt: NOW, kind: 'text',
  state: 'received', reason: null, detail: null, turn: { text: 'x' }, draft: null, ...over,
});
const entry = (turnId, over) => ({ turn: record(turnId, over), address: { to: '15550100001' }, windowClosesAt: NOW + DAY });

test('the store accepts a key once and moves a turn only from the expected state', async () => {
  const store = createMemoryTurnStore();
  for (const method of MESSAGE_TURN_STORE_METHODS) assert.equal(typeof store[method], 'function');
  assert.equal(await store.accept('t1', 'd1', entry('t1')), 'new');
  assert.equal(await store.accept('t1', 'd1', entry('t1')), 'replay');
  assert.equal(await store.accept('t1', 'd2', entry('t1')), 'conflict');
  assert.equal(await store.reserve('t1', { month: '2026-12', cap: 1, at: NOW }), 'stale');
  assert.equal(await store.advance('t1', 'handled', { state: 'sent' }), false);
  assert.equal(await store.advance('t1', 'received', { state: 'handled' }, { state: 'paused' }), true);
  assert.equal((await store.conversation('sender_a')).state, 'paused');
  assert.equal(await store.reserve('t1', { month: '2026-12', cap: 1, at: NOW }), 'reserved');
  assert.equal(await store.reserve('t1', { month: '2026-12', cap: 1, at: NOW }), 'stale');
  const [pending] = await store.pending();
  pending.state = 'sent';
  assert.equal((await store.pending())[0].state, 'reserved', 'callers cannot edit stored rows');
});

test('content goes once handled, the address when the window closes, IDs after eight days, and a stop stays', async () => {
  const store = createMemoryTurnStore();
  let now = NOW;
  const channel = createMessageChannel({
    store,
    handler: async turn => ({ kind: 'text', text: `zqzq-reply to ${turn.kind}`, control: turn.text === 'stop' ? 'stop' : null }),
    send: async () => ({ messages: [{ id: 'wamid.reply' }] }),
    clock: () => now,
    policy: { phoneNumberId: '1', senderKeySecret: 'throwaway-sender-secret', timeZone: 'UTC' },
  });
  const message = (id, from, content) => ({ from, id, timestamp: String(now / 1000), ...content });
  await channel.receive(projectWhatsAppWebhookPayload({
    object: 'whatsapp_business_account',
    entry: [{ id: '2', changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1' }, messages: [
      message('wamid.pin', '15550100001', { type: 'location', location: { latitude: 1.234567, longitude: 103.8, name: 'zqzq-name' } }),
      message('wamid.stop', '15550100002', { type: 'text', text: { body: 'stop' } }),
      message('wamid.words', '15550100003', { type: 'text', text: { body: 'zqzq-words' } }),
      { type: 'text' },
    ] } }] }],
  }));
  assert.match(JSON.stringify(store.snapshot()), /zqzq-name.*zqzq-words/u);

  await channel.drain();
  let held = store.snapshot();
  assert.doesNotMatch(JSON.stringify(held), /zqzq|1\.234567/u);
  assert.ok(held.turns.every(turn => turn.turn === null && turn.draft === null && turn.state === 'sent'));
  assert.equal(held.conversations.filter(entry => entry.address).length, 3);

  now = NOW + DAY - 1;
  await channel.drain();
  assert.equal(store.snapshot().conversations.length, 3);
  now = NOW + DAY;
  const stopped = held.conversations.find(entry => entry.state === 'stopped').senderKey;
  assert.equal((await channel.conversation(stopped)).address, null, 'not returned after closing, even before the purge');
  await channel.drain();
  held = store.snapshot();
  assert.doesNotMatch(JSON.stringify(held), /155501/u);
  assert.deepEqual(held.conversations.map(({ senderKey, state, address }) => ({ senderKey, state, address })), [{ senderKey: stopped, state: 'stopped', address: null }]);
  assert.equal(held.turns.length, 3);

  now = NOW + 8 * DAY;
  await channel.drain();
  assert.equal(store.snapshot().turns.length, 3, 'IDs cover the provider retry period');
  now += 1;
  await channel.drain();
  held = store.snapshot();
  assert.deepEqual([held.turns, held.refusals, held.conversations.length, held.reservations], [[], [], 1, { '2026-12': 3 }]);
});

test('retention never removes a turn that still needs work', async () => {
  const store = createMemoryTurnStore();
  await store.accept('t1', 'd1', entry('t1', { acceptedAt: NOW - 30 * DAY }));
  await store.purge({ windowClosedBy: NOW + 2 * DAY, acceptedBefore: NOW });
  assert.equal(store.snapshot().turns.length, 1);
});

test('the channel refuses an incomplete host and misspelled policy by name', () => {
  const host = { store: createMemoryTurnStore(), handler: () => null, send: () => null, policy: { phoneNumberId: '1', senderKeySecret: 'x'.repeat(16) } };
  assert.ok(createMessageChannel(host));
  const { reserve: _omitted, ...partial } = host.store;
  assert.throws(() => createMessageChannel({ ...host, store: partial }), { code: 'MESSAGE_STORE_REQUIRED', field: 'reserve' });
  assert.throws(() => createMessageChannel({ ...host, handler: null }), { code: 'MESSAGE_HANDLER_REQUIRED' });
  assert.throws(() => createMessageChannel({ ...host, send: null }), { code: 'MESSAGE_SEND_REQUIRED' });
  for (const [field, value] of [['timezone', 'UTC'], ['senderKeySecret', 'short'], ['phoneNumberId', 'abc'], ['restartWord', ' '], ['sendTimeoutMs', 0], ['monthlyCap', -1]]) {
    assert.throws(() => createMessageChannel({ ...host, policy: { ...host.policy, [field]: value } }), { code: 'MESSAGE_POLICY_INVALID', field });
  }
});

test('V14: no kind of draft can become a template message', () => {
  for (const kind of ['text', 'buttons', 'list', 'location-request']) {
    const { tool } = admitReplyDraft({ kind, text: 'x', control: null, ...(kind === 'buttons' && { buttons: [{ id: 'a', title: 'A' }] }), ...(kind === 'list' && { button: 'Open', rows: [{ id: 'a', title: 'A' }] }) });
    assert.notEqual(tool, 'messages/send_template');
  }
});
