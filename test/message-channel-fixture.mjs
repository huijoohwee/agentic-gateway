// Shared by the message-channel tests. It holds no tests of its own.
import { createMemoryTurnStore } from '../connectors/message-channel-store.mjs';
import { createMessageChannel } from '../connectors/message-channel.mjs';
import { projectWhatsAppWebhookPayload } from '../connectors/whatsapp-webhook.mjs';

export const HOUR = 60 * 60 * 1000;
export const NOW = Date.UTC(2026, 11, 28, 2);
const PHONE_NUMBER_ID = '100000000000001';

/** One conversation partner, one store and as many channel processes as a test needs. */
export function fixture({ store = createMemoryTurnStore(), policy = {}, handler, send, onHeld = null, now = NOW } = {}) {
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

export const productHandler = turn => {
  const word = turn.text.toLowerCase();
  if (word === 'person') return { kind: 'text', text: 'A person will reply.', control: 'handoff' };
  if (word === 'stop') return { kind: 'text', text: 'Stopped.', control: 'stop' };
  return { kind: 'text', text: 'Reply' };
};
