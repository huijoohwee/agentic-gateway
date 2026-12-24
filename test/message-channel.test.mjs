import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryTurnStore } from '../connectors/message-channel-store.mjs';
import { MESSAGE_WITHHELD_REASONS, createMessageChannel, messageMonth } from '../connectors/message-channel.mjs';
import { projectWhatsAppWebhookPayload } from '../connectors/whatsapp-webhook.mjs';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 28, 2);
const PHONE_NUMBER_ID = '100000000000001';

/** One conversation partner, one store and as many channel processes as a test needs. */
function fixture({ store = createMemoryTurnStore(), policy = {}, handler, send, onHeld = null, now = NOW } = {}) {
  const f = { store, now, handled: [], sent: [], count: 0 };
  f.start = (overrides = {}) => {
    f.channel = createMessageChannel({
      store: f.store,
      onHeld: overrides.onHeld ?? onHeld,
      handler: async turn => {
        f.handled.push(turn);
        const reply = await (overrides.handler ?? handler ?? (() => ({ kind: 'text', text: 'Reply' })))(turn);
        return reply;
      },
      send: async call => {
        f.sent.push(call);
        return (overrides.send ?? send ?? (async () => ({ messages: [{ id: 'wamid.reply' }] })))(call);
      },
      clock: () => f.now,
      policy: { phoneNumberId: PHONE_NUMBER_ID, senderKeySecret: 'throwaway-sender-secret', timeZone: 'Asia/Singapore', ...policy, ...overrides.policy },
    });
    return f.channel;
  };
  f.deliver = value => f.channel.receive(projectWhatsAppWebhookPayload({
    object: 'whatsapp_business_account',
    entry: [{ id: '2', changes: [{ field: 'messages', value: { metadata: { phone_number_id: PHONE_NUMBER_ID }, ...value } }] }],
  }));
  f.accept = async (body, { at = f.now, sender = 'ZZ.FictionalAda0001', id = `wamid.${f.count += 1}` } = {}) => {
    await f.deliver({ messages: [{ from_user_id: sender, id, timestamp: String(Math.floor(at / 1000)), type: 'text', text: { body } }] });
    return id;
  };
  /** Answer a message by hand and return `state` or `state:reason`. */
  f.answer = async (id, body = 'From a person') => {
    const { state, reason } = await f.channel.answer(f.turn(id).turnId, typeof body === 'string' ? { kind: 'text', text: body } : body);
    return reason ? `${state}:${reason}` : state;
  };
  f.turn = id => f.store.snapshot().turns.find(turn => turn.messageId === id);
  /** Accept one message, finish it and return `state` or `state:reason`. */
  f.say = async (body, options) => {
    const id = await f.accept(body, options);
    await f.channel.drain();
    const { state, reason } = f.turn(id) ?? {};
    return reason ? `${state}:${reason}` : state;
  };
  f.start();
  return f;
}

const productHandler = turn => {
  const word = turn.text.toLowerCase();
  if (word === 'person') return { kind: 'text', text: 'A person will reply.', control: 'handoff' };
  if (word === 'stop') return { kind: 'text', text: 'Stopped.', control: 'stop' };
  return { kind: 'text', text: 'Reply' };
};

test('V14: a reply leaves inside 24 hours of the last message and is withheld from then on', async () => {
  const f = fixture();
  assert.equal(await f.say('a', { at: NOW - 24 * HOUR + 1000 }), 'sent');
  assert.equal(await f.say('b', { at: NOW - 24 * HOUR, sender: 'ZZ.FictionalLate0002' }), 'withheld:window_closed');
  assert.equal(f.sent.length, 1);
  // A later message reopens the window for an older turn from the same person.
  await f.accept('old', { at: NOW - 30 * HOUR, sender: 'ZZ.FictionalLate0003', id: 'wamid.old' });
  await f.accept('new', { at: NOW, sender: 'ZZ.FictionalLate0003' });
  await f.channel.drain();
  assert.equal(f.turn('wamid.old').state, 'sent');
  // A provider time ahead of this clock does not lengthen the window.
  await f.accept('future', { at: NOW + 5 * HOUR, sender: 'ZZ.FictionalLate0004', id: 'wamid.future' });
  f.now = NOW + 24 * HOUR;
  await f.channel.drain();
  assert.equal(f.turn('wamid.future').reason, 'window_closed');
});

test('V14: asking for a person sends one confirmation, then pauses until the host resumes', async () => {
  const f = fixture({ handler: productHandler });
  assert.equal(await f.say('person'), 'sent');
  assert.equal(f.sent.at(-1).arguments.text, 'A person will reply.');
  const { senderKey } = f.handled[0];
  assert.equal(await f.say('hello?'), 'withheld:paused');
  assert.equal(await f.say('stop'), 'withheld:paused');
  assert.equal(f.handled.length, 1, 'the handler is not called while paused');
  assert.equal(await f.say('hello', { sender: 'ZZ.FictionalBo0002' }), 'sent', 'other people are not paused');
  const { state, address, windowClosesAt } = await f.channel.conversation(senderKey);
  assert.deepEqual({ state, address, windowClosesAt }, { state: 'paused', address: { recipient: 'ZZ.FictionalAda0001' }, windowClosesAt: NOW + 24 * HOUR });
  assert.deepEqual(await f.channel.resumeConversation(senderKey), { resumed: true, state: 'open' });
  assert.deepEqual(await f.channel.resumeConversation(senderKey), { resumed: false, state: 'open' });
  assert.deepEqual(await f.channel.resumeConversation('sender_unknown'), { resumed: false, state: 'unknown' });
  assert.equal(await f.say('back'), 'sent');
  assert.equal(f.sent.length, 3);
});

test('V14: stop sends one confirmation, and only the restart word from the person undoes it', async () => {
  const f = fixture({ handler: productHandler });
  assert.equal(await f.say('stop'), 'sent');
  const { senderKey } = f.handled[0];
  assert.equal(await f.say('hello?'), 'withheld:stopped');
  assert.equal(await f.say('start please'), 'withheld:stopped');
  assert.deepEqual(await f.channel.resumeConversation(senderKey), { resumed: false, state: 'stopped' });
  assert.equal(await f.say('start', { at: NOW - 1000 }), 'withheld:stopped', 'a restart written before the stop arrives late');
  assert.equal(f.sent.length, 1);
  assert.equal(await f.say('  START '), 'sent');
  assert.equal(f.handled.at(-1).text, '  START ', 'the restart word is an ordinary turn');
  assert.equal(await f.say('hello'), 'sent');

  const custom = fixture({ handler: productHandler, policy: { restartWord: 'Mula' } });
  await custom.say('person');
  assert.equal(await custom.say('start'), 'withheld:paused');
  assert.equal(await custom.say('mula'), 'sent');
});

test('V14: a stop still counts when its confirmation cannot be sent', async () => {
  for (const [options, expected] of [
    [{ policy: { monthlyCap: 0 } }, 'withheld:cap_reached'],
    [{ handler: () => ({ kind: 'text', text: '', control: 'stop' }) }, 'withheld:draft_refused'],
    [{ send: async () => { throw new Error('lost'); } }, 'unknown:send_failed'],
  ]) {
    const f = fixture({ handler: productHandler, ...options });
    assert.equal(await f.say('stop'), expected);
    f.start({ policy: { monthlyCap: 900 }, handler: productHandler, send: async () => assert.fail('must stay silent') });
    assert.equal(await f.say('hello'), 'withheld:stopped');
  }
  const late = fixture({ handler: productHandler });
  assert.equal(await late.say('stop', { at: NOW - 25 * HOUR }), 'withheld:window_closed');
  assert.equal(await late.say('hello'), 'withheld:stopped');
});

test('V14: the monthly cap counts reservations in the account time zone and never exceeds 1,000', async () => {
  // 2027-01-01 00:30 in Singapore is still December in UTC.
  const f = fixture({ now: Date.UTC(2026, 11, 31, 15, 30), policy: { monthlyCap: 2 } });
  assert.deepEqual([await f.say('a'), await f.say('b'), await f.say('c')], ['sent', 'sent', 'withheld:cap_reached']);
  f.now = Date.UTC(2026, 11, 31, 16, 30);
  assert.equal(await f.say('d'), 'sent');
  assert.deepEqual(f.store.snapshot().reservations, { '2026-12': 2, '2027-01': 1 });
  assert.equal(messageMonth(f.now, 'UTC'), '2026-12');
  assert.throws(() => fixture({ policy: { monthlyCap: 1001 } }), { code: 'MESSAGE_POLICY_INVALID', field: 'monthlyCap' });

  const full = fixture();
  for (let index = 0; index < 901; index += 1) await full.accept('x');
  await full.channel.drain();
  assert.equal(full.sent.length, 900);
  assert.equal(full.store.snapshot().turns.at(-1).reason, 'cap_reached');
});

test('V14: an unknown time zone withholds and reserves nothing', async () => {
  for (const timeZone of [undefined, null, '', 'Nowhere/Invented', 8]) {
    const f = fixture({ policy: { timeZone } });
    assert.equal(await f.say('a'), 'withheld:time_zone_unknown');
    assert.deepEqual([f.sent.length, f.store.snapshot().reservations], [0, {}]);
  }
});

test('V14: a charged status closes all sending, including after a restart', async () => {
  for (const pricing of [{ billable: true }, { billable: false, type: 'regular' }]) {
    const f = fixture();
    const free = { billable: false, type: 'free_customer_service', subtype: 'free_tier' };
    await f.deliver({ statuses: [{ id: 'x', status: 'delivered', pricing: free }, { id: 'y', status: 'sent' }] });
    assert.equal(await f.say('a'), 'sent');
    const wide = { from_user_id: 'ZZ.FictionalAda0001', id: 'wamid.beside', timestamp: String(NOW / 1000), type: 'text', text: { body: 'b' } };
    await f.deliver({ messages: [wide], statuses: [{ id: 'x', status: 'delivered', pricing }] });
    await f.channel.drain();
    assert.equal(f.turn('wamid.beside').reason, 'sending_closed');
    f.start();
    assert.equal(await f.say('c', { sender: 'ZZ.FictionalBo0002' }), 'withheld:sending_closed');
    assert.equal(f.sent.length, 1);
  }
});

test('V14: an unknown send keeps its reservation and is never sent again', async () => {
  const failures = [
    [async () => { throw new Error('socket closed'); }, 'unknown:send_failed'],
    [async () => { throw Object.assign(new Error('x'), { status: 502, code: 'WHATSAPP_UPSTREAM_HTTP_ERROR' }); }, 'unknown:send_failed'],
    [async () => ({ messages: [] }), 'unknown:send_unconfirmed'],
    [async () => undefined, 'unknown:send_unconfirmed'],
    [() => new Promise(() => {}), 'unknown:send_timeout'],
    [async () => { throw Object.assign(new Error('x'), { status: 400, code: 'WHATSAPP_UPSTREAM_ERROR' }); }, 'withheld:provider_refused'],
  ];
  for (const [send, expected] of failures) {
    const f = fixture({ send, policy: { sendTimeoutMs: 20 } });
    assert.equal(await f.say('a', { id: 'wamid.a' }), expected);
    await f.say('a', { id: 'wamid.a' });
    f.start();
    await f.channel.drain();
    assert.equal(f.sent.length, 1);
    assert.ok(f.sent[0].signal instanceof AbortSignal);
    assert.deepEqual(f.store.snapshot().reservations, { '2026-12': 1 });
  }
});

test('V14: a withheld reply names its reason and sends nothing', async () => {
  const cases = [
    [() => null, 'no_reply', null],
    [() => undefined, 'no_reply', null],
    [() => { throw Object.assign(new Error('x'), { code: 'PLACE_INDEX_MISSING' }); }, 'handler_failed', 'PLACE_INDEX_MISSING'],
    [() => new Promise(() => {}), 'handler_timeout', null],
    [() => [{ kind: 'text', text: 'one' }, { kind: 'text', text: 'two' }], 'draft_refused', 'draft'],
    [() => ({ kind: 'template', text: 'x' }), 'draft_refused', 'kind'],
    [() => ({ kind: 'text', text: 'x', control: 'later' }), 'draft_refused', 'control'],
    [() => ({ kind: 'text', text: 'x', to: '15550100009' }), 'draft_refused', 'to'],
    [() => ({ kind: 'buttons', text: 'x', buttons: [{ id: 'a', title: 'x'.repeat(21) }] }), 'draft_refused', 'buttons[0].title'],
  ];
  for (const [handler, reason, detail] of cases) {
    const f = fixture({ handler, policy: { handlerTimeoutMs: 20 } });
    assert.equal(await f.say('a'), `withheld:${reason}`);
    assert.equal(f.store.snapshot().turns[0].detail, detail);
    assert.ok(MESSAGE_WITHHELD_REASONS.includes(reason));
    assert.equal(f.sent.length, 0);
  }
});

test('V12: first marks the opening message of each conversation and nothing else', async () => {
  const f = fixture({ handler: productHandler });
  const firsts = () => f.handled.splice(0).map(turn => turn.first);
  await f.say('a');
  await f.say('b');
  await f.say('a', { sender: 'ZZ.FictionalBo0002' });
  assert.deepEqual(firsts(), [true, false, true]);

  // Each message extends the conversation. The one that arrives as the window closes opens a new one.
  f.now += 23 * HOUR;
  await f.say('c');
  f.now += 23 * HOUR;
  await f.say('d');
  f.now += 24 * HOUR;
  await f.say('e');
  await f.say('f');
  assert.deepEqual(firsts(), [false, false, true, false]);

  await f.say('stop');
  await f.say('ignored while stopped');
  await f.say('start');
  await f.say('g');
  assert.deepEqual(firsts(), [false, true, false], 'a restart after a stop opens a new conversation');

  // A handoff keeps the conversation live, through messages the handler never sees.
  await f.say('person');
  f.now += 20 * HOUR;
  await f.say('ignored while paused');
  f.now += 20 * HOUR;
  await f.say('start');
  assert.deepEqual(firsts(), [false, false]);
  await f.say('person');
  const { senderKey } = f.handled[0];
  f.now += 25 * HOUR;
  await f.channel.drain();
  await f.channel.resumeConversation(senderKey);
  await f.say('h');
  assert.deepEqual(firsts(), [false, true], 'a handoff that outlives the window ends the conversation');

  f.now += 48 * HOUR;
  await f.say('stamped ahead', { at: f.now + 5 * HOUR });
  f.now += 25 * HOUR;
  await f.say('i');
  assert.deepEqual(firsts(), [true, true], 'a provider time ahead of this clock does not keep it live');
});

test('V12: first stays true until an automatic reply has been sent', async () => {
  const refuse = async () => { throw Object.assign(new Error('refused'), { status: 400 }); };
  const lose = async () => { throw new Error('socket closed'); };
  const cases = [
    [{ policy: { monthlyCap: 0 } }, 'withheld:cap_reached'], [{ policy: { timeZone: null } }, 'withheld:time_zone_unknown'],
    [{ handler: () => null }, 'withheld:no_reply'], [{ handler: () => ({ kind: 'text' }) }, 'withheld:draft_refused'],
    [{ handler: async () => { throw new Error('offline'); } }, 'withheld:handler_failed'],
    [{ send: refuse }, 'withheld:provider_refused'], [{ send: lose }, 'unknown:send_failed'], [{ send: async () => ({}) }, 'unknown:send_unconfirmed'],
  ];
  // Once for a new sender, once after the window closed and once after a stop and restart.
  for (const open of ['new', 'expired', 'restarted']) for (const [failing, outcome] of cases) {
    const f = fixture({ handler: productHandler });
    if (open !== 'new') await f.say('earlier');
    if (open === 'expired') f.now += 24 * HOUR;
    if (open === 'restarted') await f.say('stop');
    f.handled.length = 0;
    f.start(failing);
    assert.equal(await f.say('start'), outcome);
    assert.equal(await f.say('again'), outcome);
    f.start({ handler: productHandler });
    assert.equal(await f.say('works'), 'sent');
    await f.say('after');
    assert.deepEqual(f.handled.map(turn => turn.first), [true, true, true, false], `${open} ${outcome}`);
  }

  // A person's reply carries no notice from the handler, so the next automatic reply still has to.
  const held = [];
  const f = fixture({ handler: productHandler, send: refuse, onHeld: ({ turn }) => { held.push(turn.first); } });
  assert.equal(await f.say('person'), 'withheld:provider_refused');
  f.start({ handler: productHandler, send: async () => ({ messages: [{ id: 'wamid.reply' }] }) });
  await f.say('waiting', { id: 'wamid.held' });
  assert.equal(await f.answer('wamid.held'), 'sent');
  await f.channel.resumeConversation(f.handled[0].senderKey);
  await f.say('a');
  await f.say('b');
  assert.deepEqual([held, f.handled.map(turn => turn.first)], [[true], [true, true, false]]);

  // The process stops while the reply is on its way out. Nobody knows whether it arrived.
  const crash = fixture({ handler: productHandler });
  const { advance } = crash.store;
  crash.store = { ...crash.store, advance: async (id, from, ...rest) => {
    if (from === 'reserved') throw new Error('process stopped');
    return advance(id, from, ...rest);
  } };
  crash.start({ handler: productHandler });
  await crash.accept('hello', { id: 'wamid.hello' });
  await assert.rejects(crash.channel.drain(), { code: 'MESSAGE_STORE_UNAVAILABLE' });
  crash.store = { ...crash.store, advance };
  crash.start({ handler: productHandler });
  await crash.say('hello again');
  assert.equal(crash.turn('wamid.hello').reason, 'interrupted');
  assert.deepEqual(crash.handled.map(turn => turn.first), [true, true]);
});

test('V12: first follows message order, and a resumed turn keeps its value', async () => {
  const batch = fixture({ handler: productHandler });
  await batch.accept('newer', { at: NOW });
  await batch.accept('older', { at: NOW - 1000 });
  batch.start({ handler: productHandler });
  await batch.channel.drain();
  assert.deepEqual(batch.handled.map(({ text, first }) => [text, first]), [['older', true], ['newer', false]]);
  assert.equal(await batch.say('late', { at: NOW - 5000 }), 'sent');
  assert.equal(batch.handled.at(-1).first, false);
  batch.now += 24 * HOUR - 1000;
  await batch.say('next');
  assert.equal(batch.handled.at(-1).first, false, 'a late message does not shorten the conversation');

  // The process stops while the handler runs, once on an opening message and once on a restart word.
  const f = fixture({ handler: productHandler });
  const { advance } = f.store;
  const interrupt = async (body, meanwhile = null) => {
    f.store = { ...f.store, advance: async (id, from, patch, ...rest) => {
      if (patch.state === 'handled') throw new Error('process stopped');
      return advance(id, from, patch, ...rest);
    } };
    f.start({ handler: productHandler });
    await f.accept(body);
    await assert.rejects(f.channel.drain(), { code: 'MESSAGE_STORE_UNAVAILABLE' });
    f.store = { ...f.store, advance };
    f.start({ handler: productHandler });
    if (meanwhile) await f.accept(meanwhile, { at: f.now - 1000 });
    await f.channel.drain();
    return f.handled.splice(0).map(turn => turn.first);
  };
  assert.deepEqual(await interrupt('hello'), [true, true]);
  await f.say('stop');
  f.handled.length = 0;
  assert.deepEqual(await interrupt('start'), [true, true]);
  assert.deepEqual(await interrupt('hello again'), [false, false]);
  // An older message arrives before the restart and is handled first.
  f.now += 25 * HOUR;
  assert.deepEqual(await interrupt('hello', 'older'), [true, true, true]);
  assert.deepEqual(await interrupt('start', 'stop'), [false, false, true], 'the older stop makes this one a restart');
});

test('V11: a restart resumes a stored turn, and never repeats one that may have been sent', async () => {
  const f = fixture();
  await f.accept('stored before the process stopped', { id: 'wamid.received' });
  f.start();
  await f.channel.drain();
  assert.deepEqual([f.turn('wamid.received').state, f.handled.length, f.sent.length], ['sent', 1, 1]);

  // The process stops after the handler result is stored: the draft is sent without a second handler call.
  const crash = fixture({ handler: productHandler });
  const { reserve } = crash.store;
  crash.store = { ...crash.store, reserve: async () => { throw new Error('process stopped'); } };
  crash.start();
  await crash.accept('stop', { id: 'wamid.handled' });
  await assert.rejects(crash.channel.drain(), { code: 'MESSAGE_STORE_UNAVAILABLE' });
  assert.deepEqual([crash.turn('wamid.handled').state, crash.turn('wamid.handled').turn], ['handled', null]);
  crash.store = { ...crash.store, reserve };
  crash.start();
  await crash.channel.drain();
  assert.deepEqual([crash.turn('wamid.handled').state, crash.handled.length, crash.sent[0].arguments.text], ['sent', 1, 'Stopped.']);

  // The process stops while a send is open, or the store fails before its result is recorded.
  const open = fixture();
  const { advance } = open.store;
  open.store = { ...open.store, advance: async (id, from, ...rest) => {
    if (from === 'reserved') throw new Error('process stopped');
    return advance(id, from, ...rest);
  } };
  open.start();
  await open.accept('a', { id: 'wamid.reserved' });
  await assert.rejects(open.channel.drain(), { code: 'MESSAGE_STORE_UNAVAILABLE' });
  assert.equal(open.turn('wamid.reserved').state, 'reserved');
  open.store = { ...open.store, advance };
  open.start();
  await open.channel.drain();
  const { state, reason } = open.turn('wamid.reserved');
  assert.deepEqual([state, reason, open.sent.length, open.store.snapshot().reservations['2026-12']], ['unknown', 'interrupted', 1, 1]);
});

test('V11: turns run one at a time in message order, and overlapping drains share one run', async () => {
  let active = 0;
  const f = fixture({ handler: async () => {
    active += 1;
    assert.equal(active, 1);
    await new Promise(resolve => setTimeout(resolve, 2));
    active -= 1;
    return { kind: 'text', text: 'Reply' };
  } });
  await f.accept('second', { at: NOW });
  await f.accept('first', { at: NOW - 2000 });
  const early = f.channel.drain();
  await f.accept('third', { at: NOW });
  await Promise.all([early, f.channel.drain(), f.channel.idle()]);
  assert.deepEqual(f.handled.map(turn => turn.text), ['first', 'second', 'third']);
  assert.equal(f.sent.length, 3);
});

test('V14: a follow-up during a handoff reaches the host once with its content, and is then deleted', async () => {
  const held = [];
  const f = fixture({ handler: productHandler, onHeld: async entry => { held.push(entry); } });
  assert.equal(await f.say('person'), 'sent');
  assert.equal(await f.say('zqzq still waiting', { id: 'wamid.held' }), 'withheld:paused');
  await f.say('zqzq still waiting', { id: 'wamid.held' });
  await f.channel.drain();
  assert.equal(held.length, 1);
  const [{ turn, reason }] = held;
  assert.deepEqual([reason, turn.text, turn.first, turn.messageId, turn.schema], ['paused', 'zqzq still waiting', false, 'wamid.held', 'agentic-gateway/message-turn/v1']);
  assert.ok(Object.isFrozen(turn));
  assert.equal(f.handled.length, 1, 'the handler never sees it');
  assert.doesNotMatch(JSON.stringify(f.store.snapshot()), /zqzq/u);
});

test('V14: the host also gets messages withheld by the window, the cap or a closed channel, but never after a stop', async () => {
  const held = [];
  const f = fixture({ handler: productHandler, onHeld: entry => { held.push([entry.turn.text, entry.reason]); } });
  await f.say('late', { at: NOW - 25 * HOUR });
  f.start({ handler: productHandler, policy: { monthlyCap: 0 } });
  await f.say('capped');
  await f.say('person', { sender: 'ZZ.FictionalBo0002' });
  await f.deliver({ statuses: [{ id: 'x', status: 'delivered', pricing: { billable: true } }] });
  f.start({ handler: productHandler });
  await f.say('closed');
  const expected = [['late', 'window_closed'], ['capped', 'cap_reached'], ['person', 'cap_reached'], ['closed', 'sending_closed']];
  assert.deepEqual(held, expected);
  await f.say('stop');
  await f.say('after stop');
  f.start({ handler: () => null });
  await f.say('no reply wanted', { sender: 'ZZ.FictionalCy0003' });
  assert.deepEqual(held, expected);
  assert.ok(f.store.snapshot().turns.every(turn => turn.turn === null && turn.draft === null));
});

test('V14: a failed host callback leaves the turn stored, and a restart passes it on', async () => {
  for (const [onHeld, limits] of [[async () => { throw new Error('offline'); }, {}], [() => new Promise(() => {}), { handlerTimeoutMs: 20 }]]) {
    const f = fixture({ handler: productHandler, onHeld, policy: limits });
    await f.say('person');
    assert.equal(await f.say('waiting', { id: 'wamid.held' }), 'received');
    assert.equal(await f.say('other person', { sender: 'ZZ.FictionalBo0002' }), 'sent', 'other turns still run');
    const late = await f.say('late', { at: NOW - 25 * HOUR, sender: 'ZZ.FictionalCy0003', id: 'wamid.late' });
    assert.equal(late, 'handled');
    const calls = f.handled.length;
    const held = [];
    f.start({ handler: productHandler, onHeld: ({ turn, reason }) => { held.push([turn.text, reason]); } });
    await f.channel.drain();
    assert.deepEqual(held, [['late', 'window_closed'], ['waiting', 'paused']]);
    assert.deepEqual([f.turn('wamid.held').state, f.turn('wamid.late').state, f.handled.length], ['withheld', 'withheld', calls]);
  }
  // If the host resumes first, the message is still unhandled, so the product answers it.
  const resumed = fixture({ handler: productHandler, onHeld: async () => { throw new Error('offline'); } });
  await resumed.say('person');
  await resumed.say('waiting', { id: 'wamid.held' });
  await resumed.channel.resumeConversation(resumed.handled[0].senderKey);
  await resumed.channel.drain();
  assert.equal(resumed.turn('wamid.held').state, 'sent');
  // A callback that never works does not keep the message for ever.
  const broken = fixture({ handler: productHandler, onHeld: async () => { throw new Error('offline'); } });
  await broken.say('person');
  await broken.say('waiting', { id: 'wamid.held' });
  broken.now += 8 * 24 * HOUR;
  await broken.channel.drain();
  assert.deepEqual([broken.turn('wamid.held').state, broken.turn('wamid.held').turn], ['withheld', null]);
});

test('V14: a person can answer each turn once while the conversation is handed off', async () => {
  const f = fixture({ handler: productHandler, onHeld: () => {} });
  await f.say('before', { id: 'wamid.before' });
  assert.equal(await f.answer('wamid.before'), 'withheld:not_handed_off');
  await f.say('expired', { id: 'wamid.expired', at: NOW - 25 * HOUR, sender: 'ZZ.FictionalBo0002' });
  assert.equal(await f.answer('wamid.expired'), 'withheld:not_handed_off', 'its conversation has been deleted');
  await f.say('person', { id: 'wamid.person' });
  await f.say('waiting', { id: 'wamid.held' });
  assert.equal(await f.answer('wamid.held', { kind: 'list', text: 'Two', button: 'Open', rows: [{ id: 'a', title: 'A' }] }), 'sent');
  assert.deepEqual([f.sent.at(-1).tool, f.sent.at(-1).arguments.recipient], ['messages/send_list', 'ZZ.FictionalAda0001']);
  assert.equal(await f.answer('wamid.held'), 'withheld:already_answered');
  assert.equal(await f.answer('wamid.person'), 'sent', 'in addition to its automatic confirmation');
  assert.deepEqual([f.sent.length, f.store.snapshot().reservations['2026-12']], [4, 4]);
  assert.equal(await f.say('more'), 'withheld:paused', 'automation stays paused');
  const { turnId } = f.turn('wamid.held');
  const refused = await f.channel.answer(`${turnId}_answer`, { kind: 'text', text: 'x' });
  assert.deepEqual(refused, { state: 'withheld', reason: 'unknown_turn', detail: null });
  assert.equal((await f.channel.answer('turn_unknown', { kind: 'text', text: 'x' })).reason, 'unknown_turn');
  await f.channel.resumeConversation(f.handled[0].senderKey);
  assert.equal(await f.answer('wamid.before'), 'withheld:not_handed_off');
  await f.say('stop', { id: 'wamid.stop' });
  assert.equal(await f.answer('wamid.stop'), 'withheld:stopped');
  assert.equal(f.sent.length, 5);
  assert.doesNotMatch(JSON.stringify(f.store.snapshot()), /From a person/u);
});

test('V14: an answer from a person passes the same window, cap, time zone and closed checks', async () => {
  const f = fixture({ handler: productHandler });
  await f.say('person', { id: 'wamid.person' });
  const bad = await f.channel.answer(f.turn('wamid.person').turnId, { kind: 'text', text: 'x'.repeat(4097) });
  assert.deepEqual(bad, { state: 'withheld', reason: 'draft_refused', detail: 'text' });
  assert.equal(await f.answer('wamid.person', { kind: 'text', text: 'x', control: 'stop' }), 'withheld:draft_refused');
  for (const [policy, reason] of [[{ monthlyCap: 1 }, 'cap_reached'], [{ timeZone: null }, 'time_zone_unknown']]) {
    f.start({ policy });
    assert.equal(await f.answer('wamid.person'), `withheld:${reason}`);
  }
  assert.equal(f.sent.length, 1);
  f.start();
  f.now += 24 * HOUR - 1;
  assert.equal(await f.answer('wamid.person'), 'sent', 'a refusal does not use up the one answer');
  f.now += 1;
  await f.say('waiting', { at: NOW, id: 'wamid.held' });
  assert.equal(await f.answer('wamid.held'), 'withheld:window_closed');
  await f.channel.drain();
  assert.equal(await f.answer('wamid.held'), 'withheld:window_closed', 'also after the address is deleted');

  const closed = fixture({ handler: productHandler });
  await closed.say('person', { id: 'wamid.person' });
  await closed.deliver({ statuses: [{ id: 'x', status: 'delivered', pricing: { billable: true } }] });
  assert.equal(await closed.answer('wamid.person'), 'withheld:sending_closed');
  assert.equal(closed.sent.length, 1);
});

test('V14: an answer with an unknown result is never repeated, and a stored one survives a restart', async () => {
  const lost = fixture({ handler: productHandler });
  await lost.say('person', { id: 'wamid.person' });
  lost.start({ send: async () => { throw new Error('socket closed'); } });
  assert.equal(await lost.answer('wamid.person'), 'unknown:send_failed');
  lost.start();
  assert.equal(await lost.answer('wamid.person'), 'withheld:already_answered');
  await lost.channel.drain();
  assert.deepEqual([lost.sent.length, lost.store.snapshot().reservations['2026-12']], [2, 2]);

  // Two operators, and a run that starts while the answer is on its way out.
  let release;
  const open = new Promise(resolve => { release = resolve; });
  const busy = fixture({ handler: productHandler });
  await busy.say('person', { id: 'wamid.person' });
  busy.start({ handler: productHandler, send: async () => { await open; return { messages: [{ id: 'wamid.reply' }] }; } });
  const both = [busy.answer('wamid.person', 'one'), busy.answer('wamid.person', 'two')];
  await new Promise(resolve => setTimeout(resolve, 5));
  await busy.channel.drain();
  let idle = false;
  const waiting = busy.channel.idle().then(() => { idle = true; });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(idle, false, 'closing waits for the open answer');
  release();
  assert.deepEqual(await Promise.all(both), ['sent', 'withheld:already_answered']);
  await waiting;
  assert.deepEqual(busy.sent.slice(1).map(call => call.arguments.text), ['one']);

  // The process stops after storing the answer and before reserving it.
  const crash = fixture({ handler: productHandler });
  await crash.say('person', { id: 'wamid.person' });
  const { reserve } = crash.store;
  crash.store = { ...crash.store, reserve: async () => { throw new Error('process stopped'); } };
  crash.start();
  await assert.rejects(crash.answer('wamid.person'), { code: 'MESSAGE_STORE_UNAVAILABLE' });
  crash.store = { ...crash.store, reserve };
  crash.start();
  await crash.channel.drain();
  assert.equal(await crash.answer('wamid.person'), 'withheld:already_answered');
  assert.deepEqual(crash.sent.map(call => call.arguments.text), ['A person will reply.', 'From a person']);

  // The same stop, but the host resumes automation before the restart.
  const resumed = fixture({ handler: productHandler });
  await resumed.say('person', { id: 'wamid.person' });
  const working = resumed.store;
  resumed.store = { ...resumed.store, reserve: async () => { throw new Error('process stopped'); } };
  resumed.start();
  await assert.rejects(resumed.answer('wamid.person'), { code: 'MESSAGE_STORE_UNAVAILABLE' });
  await resumed.channel.resumeConversation(resumed.handled[0].senderKey);
  resumed.store = working;
  resumed.start();
  await resumed.channel.drain();
  assert.equal(resumed.sent.length, 1);
  assert.equal(resumed.store.snapshot().turns.at(-1).reason, 'not_handed_off');
});

test('V14: the host callback may answer at once without blocking the run', async () => {
  const results = [];
  const f = fixture({ handler: productHandler, policy: { handlerTimeoutMs: 500 } });
  f.start({ handler: productHandler, onHeld: async ({ turn }) => { results.push(await f.channel.answer(turn.turnId, { kind: 'text', text: 'Here I am' })); } });
  await f.say('person');
  assert.equal(await f.say('waiting'), 'withheld:paused');
  assert.deepEqual(results, [{ state: 'sent', reason: null, detail: null }]);
  assert.equal(f.sent.length, 2);
});
