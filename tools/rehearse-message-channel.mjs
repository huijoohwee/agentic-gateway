// Offline rehearsal of the message channel: signed local fixtures go through the real webhook route.
// Run `npm run rehearse:message-channel`. It needs no Meta account, credential or outside connection.
import { createHmac, randomBytes } from 'node:crypto';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMemoryTurnStore } from '../connectors/message-channel-store.mjs';
import { createMessageChannel } from '../connectors/message-channel.mjs';
import { callWhatsAppCloudTool } from '../connectors/whatsapp-cloud.mjs';
import { WHATSAPP_WEBHOOK_ENV, WHATSAPP_WEBHOOK_PATH } from '../connectors/whatsapp-webhook.mjs';
import { createGatewayServer } from './gateway-http.mjs';

const HOUR = 60 * 60 * 1000;
const PHONE_NUMBER_ID = '100000000000001';
const PEOPLE = Object.freeze({
  ada: { from: '15550100001', from_user_id: 'ZZ.FictionalAda0001' },
  hidden: { from_user_id: 'ZZ.FictionalHidden02' },
  bo: { from: '15550100003', from_user_id: 'ZZ.FictionalBo0003' },
  late: { from: '15550100004' },
});

const STOPPED = Object.freeze({ kind: 'text', text: 'Stopped. Write start to begin again.', control: 'stop' });
const isStop = turn => turn.kind === 'text' && turn.text.trim().toLowerCase() === 'stop';

/** A stand-in product. Its places are invented. Replies carry a notice until one has been sent. */
export async function sampleHandler(turn) {
  const draft = answer(turn);
  return turn.first ? { ...draft, text: `Notice: this is a rehearsal.\n${draft.text}` } : draft;
}

function answer(turn) {
  const ask = {
    kind: 'buttons',
    text: 'Which area do you mean?\nYou can share a pin or choose one.',
    buttons: [{ id: 'share-pin', title: 'Share a pin' }, { id: 'ask-person', title: 'Ask a person' }],
    footer: 'Fictional places',
  };
  if (turn.kind === 'location') {
    return {
      kind: 'list',
      text: 'Two places are within a short walk.',
      button: 'See places',
      rows: [
        { id: 'place-1', title: 'Paper Lantern Books', description: '4 minutes on foot' },
        { id: 'place-2', title: 'Tin Kettle Cafe', description: '6 minutes on foot' },
      ],
    };
  }
  if (turn.kind === 'unsupported') return { kind: 'text', text: 'I can read text, a choice or a shared pin.' };
  if (turn.kind === 'choice') {
    if (turn.choice.id === 'share-pin') return { kind: 'location-request', text: 'Share the shop location.' };
    if (turn.choice.id === 'ask-person') return { kind: 'text', text: 'A person will reply to you here.', control: 'handoff' };
    return { kind: 'text', text: `${turn.choice.title}\nOpen until 18:00\nInvented for this rehearsal` };
  }
  if (isStop(turn)) return STOPPED;
  return ask;
}

const text = body => ({ type: 'text', text: { body } });
const choice = (kind, id, title) => ({ type: 'interactive', interactive: { type: kind, [kind]: { id, title } } });

/** Count every socket that this process opens to anything except loopback. */
function watchSockets() {
  let outside = 0;
  const onSocket = ({ socket }) => {
    socket.on('lookup', () => { outside += 1; });
    socket.on('connectionAttempt', address => { if (!/^(?:127\.|::1$)/u.test(address)) outside += 1; });
  };
  subscribe('net.client.socket', onSocket);
  return () => {
    unsubscribe('net.client.socket', onSocket);
    return outside;
  };
}

export async function rehearseMessageChannel({ write = line => console.log(line) } = {}) {
  const startedAt = performance.now();
  const stopWatching = watchSockets();
  const verifyToken = randomBytes(16).toString('hex');
  const appSecret = randomBytes(16).toString('hex');
  const senderKeySecret = randomBytes(32).toString('hex');
  const store = createMemoryTurnStore();
  const labels = new Map();
  const requests = [];
  const unprinted = [];
  let storeFails = false;
  let answerSends = true;
  let now = Date.UTC(2026, 11, 28, 2, 0, 0);
  let count = 0;
  let gateway;
  let channel;

  const unreliable = { ...store, accept: async (...args) => {
    if (storeFails) throw new Error('store offline');
    return store.accept(...args);
  } };
  const send = call => callWhatsAppCloudTool({
    ...call,
    accessToken: 'rehearsal-only',
    phoneNumberId: PHONE_NUMBER_ID,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      unprinted.push(`  outgoing ${init.method} ${new URL(url).pathname} ${init.body}`);
      if (!answerSends) throw new Error('connection lost');
      return Response.json({ messaging_product: 'whatsapp', contacts: [], messages: [{ id: `wamid.reply-${requests.length}` }] });
    },
  });

  /** Let the stored turns finish, then print the request bodies they produced. */
  async function finishTurns() {
    await channel.drain();
    for (const line of unprinted.splice(0)) write(line);
  }

  /** Start one process on the shared store. `stalled` accepts messages but stops before handling them. */
  async function start({ stalled = false, ...policy } = {}) {
    await gateway?.close();
    const created = createMessageChannel({
      store: unreliable,
      handler: sampleHandler,
      send,
      clock: () => now,
      onHeld: ({ turn, reason }) => {
        if (reason === 'paused' && isStop(turn)) return STOPPED;
        unprinted.push(`  passed to a person (${reason}): ${JSON.stringify(turn.text)}`);
        return null;
      },
      policy: { phoneNumberId: PHONE_NUMBER_ID, senderKeySecret, timeZone: 'Asia/Singapore', ...policy },
    });
    channel = stalled ? { ...created, drain: async () => {} } : created;
    gateway = await createGatewayServer({
      host: '127.0.0.1',
      port: 0,
      revision: null,
      env: { [WHATSAPP_WEBHOOK_ENV.verifyToken]: verifyToken, [WHATSAPP_WEBHOOK_ENV.appSecret]: appSecret },
      messageChannel: channel,
    });
    await channel.idle();
  }

  async function post(label, raw, { signature } = {}) {
    write(`\n${label}`);
    const response = await fetch(gateway.url + WHATSAPP_WEBHOOK_PATH, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': signature ?? `sha256=${createHmac('sha256', appSecret).update(raw).digest('hex')}`,
      },
      body: raw,
    });
    write(`  answer ${response.status} ${await response.text()}`);
    await finishTurns();
    return response.status;
  }

  const deliver = value => JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: '200000000000002', changes: [{ field: 'messages', value: {
      messaging_product: 'whatsapp', metadata: { phone_number_id: PHONE_NUMBER_ID }, ...value,
    } }] }],
  });

  /** Post one message from a person, then print what became of its turn. */
  async function say(label, person, content, { id = `wamid.fixture-${count += 1}`, age = 0 } = {}) {
    now += 1000;
    const message = { ...PEOPLE[person], id, timestamp: String(Math.floor((now - age) / 1000)), ...content };
    const raw = deliver({ messages: [message] });
    if (!labels.has(id)) labels.set(id, label);
    const status = await post(label, raw);
    const turn = store.snapshot().turns.find(entry => entry.messageId === id);
    write(`  turn ${turn ? turn.state + (turn.reason ? ` (${turn.reason})` : '') : 'not stored'}`);
    return { id, raw, status, senderKey: turn?.senderKey, turnId: turn?.turnId };
  }

  async function answerByHand(label, turnId, body) {
    const result = await channel.answer(turnId, { kind: 'text', text: body });
    if (result.state === 'sent') labels.set(`${turnId}_answer`, label);
    write(`\n${label}`);
    await finishTurns();
    write(`  answer ${result.state}${result.reason ? ` (${result.reason})` : ''}`);
  }

  try {
    await start();
    write('Webhook check');
    for (const candidate of ['wrong-token', verifyToken]) {
      const query = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': candidate, 'hub.challenge': '4242' });
      const response = await fetch(`${gateway.url}${WHATSAPP_WEBHOOK_PATH}?${query}`);
      write(`  ${candidate === verifyToken ? 'right' : 'wrong'} token: ${response.status}`);
    }
    await post('Wrong signature', deliver({}), { signature: `sha256=${'0'.repeat(64)}` });
    await post('Signed body that is not JSON', 'not json');

    const first = await say('Question', 'ada', text('What is near this shop?'));
    await post('The same delivery again', first.raw);
    await say('The same ID with other text', 'ada', text('Something else'), { id: first.id });
    await say('Chooses to share a pin', 'ada', choice('button_reply', 'share-pin', 'Share a pin'));
    await say('Shares a pin', 'ada', { type: 'location', location: { latitude: 1.3, longitude: 103.8, name: 'Invented Arcade' } });
    await say('Chooses a place', 'ada', choice('list_reply', 'place-1', 'Paper Lantern Books'));
    await say('Sends a photo', 'ada', { type: 'image', image: { id: '1' } });
    await say('Question without a phone number', 'hidden', text('What is near this shop?'));

    const handoff = await say('Asks for a person', 'ada', choice('button_reply', 'ask-person', 'Ask a person'));
    const waiting = await say('Writes while a person is replying', 'ada', text('Are you there?'));
    await answerByHand('A person replies', waiting.turnId, 'Yes. The arcade opens at noon today.');
    await answerByHand('The person tries to reply twice', waiting.turnId, 'One more thing.');
    write(`\nHost resumes the conversation: ${JSON.stringify(await channel.resumeConversation(handoff.senderKey))}`);
    await say('Writes after the host resumed', 'ada', text('Thanks. What is near this shop?'));

    await say('Asks to stop', 'bo', text('Stop'));
    await say('Writes after stopping', 'bo', text('Hello?'));
    await say('Writes the restart word', 'bo', text('START'));
    const second = await say('Asks for a person again', 'bo', choice('button_reply', 'ask-person', 'Ask a person'));
    const early = await say('Writes to the person', 'bo', text('Is it far?'));
    await say('Asks to stop during the handoff', 'bo', text('stop'));
    await answerByHand('The person tries to reply after the stop', early.turnId, 'Five minutes.');
    write(`\nHost tries to resume the conversation: ${JSON.stringify(await channel.resumeConversation(second.senderKey))}`);
    await say('Writes after stopping again', 'bo', text('Hello?'));

    await say('A message that arrives 25 hours late', 'late', text('Still open?'), { age: 25 * HOUR });

    storeFails = true;
    const refused = await say('A message while the store is down', 'ada', text('What is near this shop?'));
    storeFails = false;
    await post('The provider retries it', refused.raw);

    await start({ stalled: true });
    await say('A message just before a restart', 'ada', text('What is near this shop?'));
    write('\nRestart: the stored turn resumes');
    await start();
    await finishTurns();

    answerSends = false;
    await say('A first reply with no answer, to a phone number only', 'late', text('What is near this shop?'));
    answerSends = true;
    await say('Asks again, so the notice is repeated', 'late', text('What is near this shop?'));

    await start({ timeZone: null });
    await say('The account time zone is unknown', 'ada', text('What is near this shop?'));
    await start({ monthlyCap: Object.values(store.snapshot().reservations)[0] });
    await say('The monthly cap is reached', 'ada', text('What is near this shop?'));
    await start();
    await post('A status that reports a charge', deliver({
      statuses: [{ id: 'wamid.reply-1', status: 'delivered', timestamp: String(now / 1000), pricing: { billable: true, category: 'service' } }],
    }));
    await say('A message after the charge', 'ada', text('What is near this shop?'));

    const { turns, refusals, reservations, closed } = store.snapshot();
    write('\nEvery turn');
    const rows = turns.map(({ messageId, turnId, kind, state, reason }) => ({ label: labels.get(messageId ?? turnId), turnId, kind, state, reason }));
    for (const row of rows) write(`  ${row.state.padEnd(9)}${(row.reason ?? '').padEnd(19)}${row.kind.padEnd(12)}${row.label}`);
    write(`\nRefused: ${refusals.map(entry => entry.code).join(', ')}`);
    const summary = {
      turns: rows,
      requests,
      refusals: refusals.map(entry => entry.code),
      reservations,
      closed: closed?.reason ?? null,
      outsideConnections: stopWatching(),
      elapsedMs: Math.round(performance.now() - startedAt),
    };
    write(`Outgoing bodies: ${requests.length}. Reserved: ${JSON.stringify(reservations)}. Sending closed by: ${summary.closed}.`);
    write(`Outside connections: ${summary.outsideConnections}. Time: ${summary.elapsedMs} ms.`);
    return summary;
  } finally {
    await gateway?.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await rehearseMessageChannel();
}
