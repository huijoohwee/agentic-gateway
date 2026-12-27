import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, NOW, fixture, productHandler } from './message-channel-fixture.mjs';

const STOP = Object.freeze({ kind: 'text', text: 'Stopped by you.', control: 'stop' });
const answersStop = held => ({ turn, reason }) => {
  held.push([turn.text, reason]);
  return turn.text === 'stop' ? STOP : undefined;
};
const conversationOf = f => f.store.snapshot().conversations[0];
const texts = f => f.sent.map(call => call.arguments.text);

/** A conversation handed to a person, with one message waiting for them. */
async function handedOff(onHeld, options = {}) {
  const f = fixture({ handler: productHandler, onHeld, ...options });
  assert.equal(await f.say('person', { id: 'wamid.person' }), 'sent');
  assert.equal(await f.say('waiting', { id: 'wamid.held' }), 'withheld:paused');
  return f;
}

test('V14: a stop during a handoff sends one confirmation and closes the conversation until the restart word', async () => {
  const held = [];
  const f = await handedOff(answersStop(held));
  f.now += 5000;
  assert.equal(await f.say('stop', { id: 'wamid.stop' }), 'sent');
  assert.deepEqual([conversationOf(f).state, conversationOf(f).stateAt], ['stopped', f.now]);
  assert.equal(await f.say('hello?'), 'withheld:stopped');
  assert.equal(await f.say('stop', { id: 'wamid.stop' }), 'sent', 'a redelivery changes nothing');
  assert.deepEqual(held, [['waiting', 'paused'], ['stop', 'paused']]);
  assert.deepEqual(texts(f), ['A person will reply.', 'Stopped by you.']);
  assert.equal(f.handled.length, 1, 'the handler never sees the stop');

  for (const id of ['wamid.held', 'wamid.person', 'wamid.stop']) assert.equal(await f.answer(id), 'withheld:stopped');
  const { senderKey } = f.handled[0];
  assert.deepEqual(await f.channel.resumeConversation(senderKey), { resumed: false, state: 'stopped' });
  assert.equal(f.sent.length, 2);
  assert.ok(f.store.snapshot().turns.every(turn => turn.turn === null && turn.draft === null));

  assert.equal(await f.say('start'), 'sent');
  assert.equal(conversationOf(f).state, 'open');
  assert.equal(f.handled.at(-1).first, true);
});

test('V14: a stop during a handoff counts even when its confirmation cannot be sent', async () => {
  const refuse = async () => { throw Object.assign(new Error('refused'), { status: 400 }); };
  const cases = [
    [{}, { ...STOP, text: '' }, 'withheld:draft_refused'], [{}, { control: 'stop' }, 'withheld:draft_refused'],
    [{ policy: { monthlyCap: 1 } }, STOP, 'withheld:cap_reached'], [{ policy: { timeZone: null } }, STOP, 'withheld:time_zone_unknown'],
    [{ late: true }, STOP, 'withheld:window_closed'], [{ send: refuse }, STOP, 'withheld:provider_refused'],
    [{ send: async () => { throw new Error('socket closed'); } }, STOP, 'unknown:send_failed'],
  ];
  for (const [{ late, ...overrides }, draft, outcome] of cases) {
    const f = await handedOff(() => {});
    let calls = 0;
    f.start({ handler: productHandler, onHeld: () => { calls += 1; return draft; }, ...overrides });
    const at = f.now;
    if (late) f.now += 24 * HOUR;
    assert.equal(await f.say('stop', { at }), outcome);
    assert.equal(calls, 1, 'the stop is not passed on a second time');
    assert.equal(conversationOf(f).state, 'stopped', outcome);
    if (!overrides.send) assert.equal(f.sent.length, 1);
    assert.equal(await f.say('after'), 'withheld:stopped');
    assert.equal(calls, 1);
  }
});

test('V14: a stored answer does not leave once the stop is processed', async () => {
  const f = await handedOff(answersStop([]));
  const working = f.store;
  f.store = { ...working, reserve: async () => { throw new Error('process stopped'); } };
  f.start();
  await assert.rejects(f.answer('wamid.held', 'Too late'), { code: 'MESSAGE_STORE_UNAVAILABLE' });
  f.store = working;
  f.start({ handler: productHandler });
  // The stop is older by the provider's clock, so it is handled before the stored answer.
  await f.say('stop', { at: f.now - 1000 });
  assert.deepEqual(texts(f), ['A person will reply.', 'Stopped by you.']);
  assert.equal(f.store.snapshot().turns.find(turn => turn.kind === 'answer').reason, 'stopped');
});

test('V14: neither an answer nor a resume can slip past a stop that is being recorded', async () => {
  const turnOf = () => new Promise(resolve => setTimeout(resolve, 5));
  // The answer has seen `paused` and is about to reserve. The stop waits, so the answer goes out first.
  const f = await handedOff(answersStop([]));
  const working = f.store;
  let release;
  const open = new Promise(resolve => { release = resolve; });
  const order = [];
  f.store = {
    ...working,
    reserve: async (...args) => { order.push('reserve'); await open; const outcome = await working.reserve(...args); order.push(outcome); return outcome; },
    advance: async (id, from, patch, conversation) => { if (conversation?.state === 'stopped') order.push('stop'); return working.advance(id, from, patch, conversation); },
  };
  f.start({ handler: productHandler });
  await f.accept('stop');
  const answer = f.answer('wamid.held');
  await turnOf();
  const run = f.channel.drain();
  await turnOf();
  release();
  assert.equal(await answer, 'sent');
  await run;
  assert.deepEqual(order.slice(0, 3), ['reserve', 'reserved', 'stop']);

  // The host's resume has read `paused` and is slow to write. It must not reopen a stopped conversation.
  const g = await handedOff(answersStop([]));
  const store = g.store;
  g.store = { ...store, saveConversation: async (...args) => { await turnOf(); return store.saveConversation(...args); } };
  g.start({ handler: productHandler });
  await g.accept('stop');
  const stopping = g.channel.drain();
  const resumed = g.channel.resumeConversation(g.handled[0].senderKey);
  await Promise.all([stopping, resumed]);
  assert.equal(conversationOf(g).state, 'stopped');
});

test('V14: a restart between the stop and its confirmation keeps both or neither, and confirms once', async () => {
  for (const [method, stops] of [['advance', false], ['reserve', true]]) {
    const held = [];
    const f = await handedOff(answersStop(held));
    const working = f.store;
    f.store = { ...working, [method]: async (...args) => {
      if (method === 'reserve' || args[2].state === 'handled') throw new Error('process stopped');
      return working[method](...args);
    } };
    f.start();
    await f.accept('stop', { id: 'wamid.stop' });
    await assert.rejects(f.channel.drain(), { code: 'MESSAGE_STORE_UNAVAILABLE' });
    assert.deepEqual([conversationOf(f).state, f.turn('wamid.stop').state], stops ? ['stopped', 'handled'] : ['paused', 'received']);
    f.store = working;
    f.start({ handler: productHandler });
    await f.channel.drain();
    await f.say('stop', { id: 'wamid.stop' });
    assert.deepEqual([conversationOf(f).state, f.turn('wamid.stop').state], ['stopped', 'sent']);
    assert.deepEqual(texts(f), ['A person will reply.', 'Stopped by you.']);
    assert.equal(held.length, stops ? 2 : 3);
  }
});

test('V14: any other result of the host callback changes nothing', async () => {
  const results = [
    undefined, null, true, 'stop', new Map([['control', 'stop']]), [STOP], { queued: 1 }, { id: 7, control: 'STOP' },
    { kind: 'text', text: 'x' }, { kind: 'text', text: 'x', control: 'handoff' },
  ];
  for (const result of results) {
    const f = await handedOff(async () => result);
    assert.deepEqual([conversationOf(f).state, f.sent.length], ['paused', 1]);
    assert.equal(await f.answer('wamid.held'), 'sent');
    assert.equal((await f.channel.resumeConversation(f.handled[0].senderKey)).resumed, true);
  }
  // The handler has already run for the other reasons, so a stop returned there is ignored.
  for (const [policy, options, reason] of [[{ monthlyCap: 0 }, {}, 'cap_reached'], [{}, { at: NOW - 25 * HOUR }, 'window_closed']]) {
    const f = fixture({ handler: productHandler, onHeld: () => STOP, policy });
    await f.say('hello', options);
    assert.equal(f.store.snapshot().turns[0].reason, reason);
    assert.notEqual(f.store.snapshot().conversations[0]?.state, 'stopped');
    assert.equal(f.sent.length, 0);
  }
  // A stop that comes after the time limit is not used. The turn stays stored for the next try.
  const slow = await handedOff(() => {});
  slow.start({ handler: productHandler, policy: { handlerTimeoutMs: 20 }, onHeld: async () => { await new Promise(resolve => setTimeout(resolve, 40)); return STOP; } });
  assert.equal(await slow.say('stop', { id: 'wamid.stop' }), 'received');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(conversationOf(slow).state, 'paused');
  slow.start({ handler: productHandler, onHeld: () => STOP });
  await slow.channel.drain();
  assert.deepEqual([conversationOf(slow).state, slow.turn('wamid.stop').state], ['stopped', 'sent']);
});
