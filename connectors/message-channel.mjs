// One gated path from a verified WhatsApp message to at most one automatic reply, and one from a person.
//
// The product supplies the handler and the wording. This module owns the reply window, opt-out,
// handoff, the monthly reservation and the turn lifecycle:
//   received -> handled -> reserved -> sent | withheld (with a reason) | unknown

import { MESSAGE_TURN_STORE_METHODS } from './message-channel-store.mjs';
import { admitWhatsAppInteractive, admitWhatsAppText } from './whatsapp-interactive.mjs';
import { projectWhatsAppMessages } from './whatsapp-webhook.mjs';

export const MESSAGE_TURN_SCHEMA = 'agentic-gateway/message-turn/v1';
export const MESSAGE_CHANNEL_LIMITS = Object.freeze({
  windowMs: 24 * 60 * 60 * 1000,
  retentionMs: 8 * 24 * 60 * 60 * 1000,
  monthlyCap: 900,
  maxMonthlyCap: 1000,
  handlerTimeoutMs: 10_000,
  sendTimeoutMs: 10_000,
  maxTimeoutMs: 60_000,
});
export const MESSAGE_WITHHELD_REASONS = Object.freeze([
  'no_reply', 'paused', 'stopped', 'window_closed', 'time_zone_unknown', 'cap_reached', 'sending_closed',
  'draft_refused', 'handler_failed', 'handler_timeout', 'provider_refused',
  // Only for a reply written by a person.
  'not_handed_off', 'already_answered', 'unknown_turn',
]);
/** Why a message reaches `onHeld` instead of getting an automatic reply. */
export const MESSAGE_HELD_REASONS = Object.freeze(['paused', 'window_closed', 'cap_reached', 'sending_closed']);

const ENCODER = new TextEncoder();
const TIMED_OUT = Symbol('timed out');
const CONTROL_STATE = Object.freeze({ handoff: 'paused', stop: 'stopped' });
const DRAFT_TOOLS = Object.freeze({
  text: 'messages/send_text',
  buttons: 'messages/send_buttons',
  list: 'messages/send_list',
  'location-request': 'messages/request_location',
});
const POLICY_KEYS = Object.freeze([
  'phoneNumberId', 'senderKeySecret', 'timeZone', 'monthlyCap', 'restartWord', 'handlerTimeoutMs', 'sendTimeoutMs',
]);

function failure(code, field, options) {
  return Object.assign(new Error(field ? `${code}: ${field}` : code, options), { code, ...(field ? { field } : {}) });
}

function admitPolicy(input = {}) {
  const refuse = field => { throw failure('MESSAGE_POLICY_INVALID', field); };
  if (!input || typeof input !== 'object') refuse('policy');
  // A misspelled setting would otherwise fall back to a default without a sign.
  for (const key of Object.keys(input)) if (!POLICY_KEYS.includes(key)) refuse(key);
  const whole = (field, fallback, max, min = 1) => {
    const value = input[field] ?? fallback;
    return Number.isSafeInteger(value) && value >= min && value <= max ? value : refuse(field);
  };
  if (typeof input.phoneNumberId !== 'string' || !/^\d{1,32}$/u.test(input.phoneNumberId)) refuse('phoneNumberId');
  if (typeof input.senderKeySecret !== 'string' || input.senderKeySecret.length < 16) refuse('senderKeySecret');
  const restartWord = input.restartWord ?? 'start';
  if (typeof restartWord !== 'string' || !foldWord(restartWord)) refuse('restartWord');
  return Object.freeze({
    phoneNumberId: input.phoneNumberId,
    senderKeySecret: input.senderKeySecret,
    timeZone: input.timeZone ?? null,
    monthlyCap: whole('monthlyCap', MESSAGE_CHANNEL_LIMITS.monthlyCap, MESSAGE_CHANNEL_LIMITS.maxMonthlyCap, 0),
    restartWord: foldWord(restartWord),
    handlerTimeoutMs: whole('handlerTimeoutMs', MESSAGE_CHANNEL_LIMITS.handlerTimeoutMs, MESSAGE_CHANNEL_LIMITS.maxTimeoutMs),
    sendTimeoutMs: whole('sendTimeoutMs', MESSAGE_CHANNEL_LIMITS.sendTimeoutMs, MESSAGE_CHANNEL_LIMITS.maxTimeoutMs),
  });
}

function foldWord(text) {
  return text.normalize('NFKC').trim().toLowerCase();
}

/** The account's calendar month, or null when its time zone is missing or not recognised. */
export function messageMonth(at, timeZone) {
  if (typeof timeZone !== 'string' || !timeZone) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(at);
    const part = type => parts.find(entry => entry.type === type).value;
    return `${part('year')}-${part('month')}`;
  } catch {
    return null;
  }
}

/** Validate a product draft and return the one Cloud API call it stands for, without a recipient. */
export function admitReplyDraft(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw failure('MESSAGE_DRAFT_INVALID', 'draft');
  const { kind, control, ...content } = draft;
  if (typeof kind !== 'string' || !Object.hasOwn(DRAFT_TOOLS, kind)) throw failure('MESSAGE_DRAFT_INVALID', 'kind');
  if (control !== undefined && control !== null && !controlOf(draft)) throw failure('MESSAGE_DRAFT_INVALID', 'control');
  if (kind !== 'text') return { tool: DRAFT_TOOLS[kind], arguments: admitWhatsAppInteractive(kind, content) };
  for (const key of Object.keys(content)) {
    if (key === 'text' || content[key] === undefined || content[key] === null) continue;
    throw failure('MESSAGE_DRAFT_INVALID', /^\w{1,64}$/u.test(key) ? key : 'field');
  }
  return { tool: DRAFT_TOOLS.text, arguments: { text: admitWhatsAppText(content.text) } };
}

function controlOf(draft) {
  return typeof draft?.control === 'string' && Object.hasOwn(CONTROL_STATE, draft.control) ? draft.control : null;
}

/** When the conversation that a message belongs to ends. A provider time ahead of this clock must not lengthen it. */
function windowEnd({ at, acceptedAt }) {
  return Math.min(at, acceptedAt) + MESSAGE_CHANNEL_LIMITS.windowMs;
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]));
}

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

function deepFreeze(value) {
  for (const entry of Object.values(value)) if (entry && typeof entry === 'object') deepFreeze(entry);
  return Object.freeze(value);
}

// Error codes are safe to record. Error messages are not: a provider may repeat an address in one.
function safeCode(error) {
  return typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/u.test(error.code) ? error.code : null;
}

async function within(limitMs, run) {
  const controller = new AbortController();
  let timer;
  const expired = new Promise((_, refuse) => {
    timer = setTimeout(() => { refuse(TIMED_OUT); controller.abort(); }, limitMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => run(controller.signal)), expired]);
  } finally {
    clearTimeout(timer);
  }
}

function bindStore(store) {
  return Object.fromEntries(MESSAGE_TURN_STORE_METHODS.map(name => {
    if (typeof store?.[name] !== 'function') throw failure('MESSAGE_STORE_REQUIRED', name);
    return [name, async (...args) => {
      try { return await store[name](...args); } catch (cause) { throw failure('MESSAGE_STORE_UNAVAILABLE', name, { cause }); }
    }];
  }));
}

export function createMessageChannel({ store, handler, send, clock = Date.now, policy, onHeld = null, onEvent = null } = {}) {
  if (typeof handler !== 'function') throw failure('MESSAGE_HANDLER_REQUIRED');
  if (typeof send !== 'function') throw failure('MESSAGE_SEND_REQUIRED');
  if (typeof clock !== 'function') throw failure('MESSAGE_CLOCK_REQUIRED');
  if (onHeld !== null && typeof onHeld !== 'function') throw failure('MESSAGE_ON_HELD_INVALID');
  const rules = admitPolicy(policy);
  const port = bindStore(store);
  const { subtle } = globalThis.crypto;
  const secret = subtle.importKey('raw', ENCODER.encode(rules.senderKeySecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const answering = new Map();
  let running = null;
  let again = false;
  let lock = Promise.resolve();

  /** Keep a check of the conversation state and the write that relies on it together, so a stop cannot fall between. */
  function exclusive(work) {
    const result = lock.then(work);
    lock = result.catch(() => {});
    return result;
  }

  // Message IDs and phone numbers can both identify a person, so everything that leaves is a keyed hash.
  async function keyed(label, value) {
    const bytes = ENCODER.encode(`${label}\n${rules.phoneNumberId}\n${value}`);
    return hex(await subtle.sign('HMAC', await secret, bytes)).slice(0, 32);
  }

  async function digestOf(source) {
    const bytes = source instanceof Uint8Array ? source : ENCODER.encode(JSON.stringify(sortKeys(source)));
    return hex(await subtle.digest('SHA-256', bytes));
  }

  /** Tell the observer. It must not stop a turn, whether it throws now or rejects later. */
  function emit(event) {
    try {
      Promise.resolve(onEvent?.(Object.freeze({ at: clock(), ...event }))).catch(() => {});
    } catch { /* It threw. */ }
  }

  async function refuse(code, source, turnId = null) {
    const key = `refusal_${await keyed(`refusal:${code}`, await digestOf(source))}`;
    await port.refuse(key, { code, at: clock() });
    emit({ type: 'refusal', code, turnId });
  }

  async function accept({ messageId, address, at, content, source }) {
    const now = clock();
    const turnId = `turn_${await keyed('turn', messageId)}`;
    const senderKey = `sender_${await keyed('sender', address.recipient ?? address.to)}`;
    const turn = { schema: MESSAGE_TURN_SCHEMA, channel: 'whatsapp-cloud', turnId, messageId, senderKey, at, ...content };
    const outcome = await port.accept(turnId, await digestOf(source), {
      turn: { turnId, messageId, senderKey, at, kind: content.kind, acceptedAt: now, state: 'received', reason: null, detail: null, turn, draft: null },
      address,
      windowClosesAt: windowEnd({ at, acceptedAt: now }),
    });
    if (!['new', 'replay', 'conflict'].includes(outcome)) throw failure('MESSAGE_STORE_UNAVAILABLE', 'accept');
    if (outcome === 'conflict') await refuse('message_id_conflict', source, turnId);
    if (outcome === 'new') emit({ type: 'turn', turnId, state: 'received', reason: null });
    return outcome;
  }

  async function receive(payload) {
    const { messages, statuses, refusals, changes } = projectWhatsAppMessages(payload);
    const receipt = { accepted: 0, replayed: 0, refused: 0 };
    // Close first, so that a charge reported beside a message also stops the reply to it.
    if (statuses.some(status => status.charged)) {
      await port.closeSending('charged_status', clock());
      emit({ type: 'sending_closed', reason: 'charged_status' });
    }
    for (const { status, errorCode } of statuses) if (status === 'failed') emit({ type: 'delivery_failed', code: errorCode });
    for (const { code, source } of refusals) {
      await refuse(code, source);
      receipt.refused += 1;
    }
    for (const message of messages) {
      if (message.phoneNumberId !== rules.phoneNumberId) {
        await refuse('other_phone_number', message.source);
        receipt.refused += 1;
        continue;
      }
      const outcome = await accept(message);
      receipt[{ new: 'accepted', replay: 'replayed', conflict: 'refused' }[outcome]] += 1;
    }
    // Last, because a store failure above makes the provider send the whole delivery again.
    for (const { field, change } of changes) emit({ type: 'account_change', field, change });
    return Object.freeze(receipt);
  }

  // Content and draft leave the record here, whatever the outcome. Returns it, or null when the turn had moved on.
  async function settle(turnId, from, state, reason = null, detail = null, conversation = null) {
    const patch = { state, reason, detail, turn: null, draft: null, settledAt: clock() };
    if (!await port.advance(turnId, from, patch, conversation)) return null;
    emit({ type: 'turn', turnId, state, reason });
    return { state, reason, detail };
  }

  function restarts({ kind, text }, at, conversation) {
    return kind === 'text' && foldWord(text) === rules.restartWord && at >= conversation.stateAt;
  }

  /**
   * Give the host a message that gets no automatic reply. `done: false` leaves the turn stored for another try.
   * `stop` is set when the host answered with a stop. A host may return anything else, and that means nothing.
   */
  async function hold({ turnId, acceptedAt, turn }, reason) {
    if (!onHeld || !turn || !MESSAGE_HELD_REASONS.includes(reason)) return { done: true, stop: null };
    try {
      const result = await within(rules.handlerTimeoutMs, () => onHeld(Object.freeze({ turn: deepFreeze(turn), reason })));
      return { done: true, stop: controlOf(result) === 'stop' ? result : null };
    } catch {
      emit({ type: 'held_failed', turnId, reason });
      // A callback that never works must not keep the message for ever.
      return { done: clock() - acceptedAt >= MESSAGE_CHANNEL_LIMITS.retentionMs, stop: null };
    }
  }

  /** Store a product's draft together with its control. Returns the handled record, or null when it cannot be sent. */
  async function storeDraft(received, answer, { turn = null, conversation = {} } = {}) {
    const { turnId, at } = received;
    // A request to stop or to reach a person counts even when its confirmation cannot be sent.
    const control = controlOf(answer);
    const change = { ...conversation, ...(control ? { state: CONTROL_STATE[control], stateAt: at } : {}) };
    let draft;
    try {
      draft = { ...admitReplyDraft(answer), control };
    } catch (error) {
      await exclusive(() => settle(turnId, 'received', 'withheld', 'draft_refused', error.field ?? null, change));
      return null;
    }
    const handled = { state: 'handled', turn, draft };
    if (!await exclusive(() => port.advance(turnId, 'received', handled, change))) return null;
    emit({ type: 'turn', turnId, state: 'handled', reason: null });
    return { ...received, ...handled };
  }

  /** Run the handler once. Returns the handled record, or null when there is nothing to send. */
  async function handle(received) {
    const { turnId, senderKey, at, turn: stored } = received;
    const withhold = (reason, detail, conversation) => settle(turnId, 'received', 'withheld', reason, detail, conversation).then(() => null);
    const conversation = await port.conversation(senderKey);
    const silent = Boolean(conversation) && conversation.state !== 'open';
    // `liveUntil` starts when an automatic reply is recorded as sent, and later messages extend it. Until
    // then every turn is `first`, so a notice in the first reply is repeated rather than lost.
    const stopped = conversation?.state === 'stopped';
    const known = stopped ? 0 : conversation?.liveUntil ?? 0;
    const turn = { ...stored, first: stopped || (stored.first ?? at >= known) };
    const liveUntil = turn.first ? known : Math.max(known, windowEnd(received));
    if (silent && !restarts(stored, at, conversation)) {
      const { done, stop } = await hold({ ...received, turn }, conversation.state);
      if (stop) return storeDraft(received, stop, { conversation: { liveUntil } });
      return done ? withhold(conversation.state, null, { liveUntil }) : null;
    }
    if (silent || typeof stored.first !== 'boolean') {
      // Stored before the handler runs, so that a restart repeats the same value.
      const change = { liveUntil, ...(silent ? { state: 'open', stateAt: at } : {}) };
      if (!await port.advance(turnId, 'received', { turn }, change)) return null;
    }
    let answer;
    try {
      answer = await within(rules.handlerTimeoutMs, () => handler(deepFreeze(turn)));
    } catch (error) {
      return error === TIMED_OUT ? withhold('handler_timeout') : withhold('handler_failed', safeCode(error));
    }
    if (answer === null || answer === undefined) return withhold('no_reply');
    // Without `onHeld` nothing needs the message again. With it, the gate may still have to pass it on.
    return storeDraft(received, answer, { turn: onHeld ? turn : null });
  }

  /** Check every reason to stay silent, then reserve one send. `outcome` is `reserved`, `stale` or that reason. */
  async function check({ turnId, senderKey, kind, draft }) {
    const conversation = await port.conversation(senderKey);
    const state = conversation?.state ?? 'open';
    const result = outcome => ({ outcome, state, conversation });
    if (kind === 'answer') {
      if (state !== 'paused') return result(state === 'stopped' ? 'stopped' : 'not_handed_off');
    } else if (!draft.control && state !== 'open') return result(state);
    const now = clock();
    if (!conversation?.address || !(now < conversation.windowClosesAt)) return result('window_closed');
    const month = messageMonth(now, rules.timeZone);
    if (!month) return result('time_zone_unknown');
    const outcome = await port.reserve(turnId, { month, cap: rules.monthlyCap, at: now });
    if (!['reserved', 'stale', 'cap_reached', 'sending_closed'].includes(outcome)) throw failure('MESSAGE_STORE_UNAVAILABLE', 'reserve');
    return result(outcome);
  }

  /** Returns the conversation when one send has been reserved, or the outcome that was recorded instead. */
  async function gate(handled) {
    const { turnId } = handled;
    const { outcome, state, conversation } = await exclusive(() => check(handled));
    if (outcome === 'stale') return {};
    if (outcome === 'reserved') {
      emit({ type: 'turn', turnId, state: 'reserved', reason: null });
      return { conversation };
    }
    // Outside the lock, because the host may answer from inside `onHeld`. A stop returned here is ignored: the handler has run.
    const settled = state === 'stopped' || (await hold(handled, outcome)).done;
    return { settled: settled ? await settle(turnId, 'handled', 'withheld', outcome) : null };
  }

  async function dispatch(record, { address, liveUntil }) {
    const { turnId, draft } = record;
    let result;
    try {
      result = await within(rules.sendTimeoutMs, signal => send({
        tool: draft.tool, arguments: { ...address, ...draft.arguments }, turnId, signal,
      }));
    } catch (error) {
      if (error === TIMED_OUT) return settle(turnId, 'reserved', 'unknown', 'send_timeout');
      const { status } = error ?? {};
      // Only an explicit client-error answer proves that nothing was sent. The reservation stays either way.
      if (Number.isInteger(status) && status >= 400 && status < 500 && status !== 408) {
        return settle(turnId, 'reserved', 'withheld', 'provider_refused', safeCode(error));
      }
      return settle(turnId, 'reserved', 'unknown', 'send_failed', safeCode(error));
    }
    const confirmed = typeof result?.messages?.[0]?.id === 'string' && result.messages[0].id !== '';
    if (!confirmed) return settle(turnId, 'reserved', 'unknown', 'send_unconfirmed');
    // A person's reply does not count: the handler did not write it, so its notice was not in it.
    const change = record.kind === 'answer' ? null : { liveUntil: Math.max(liveUntil ?? 0, windowEnd(record)) };
    return settle(turnId, 'reserved', 'sent', null, null, change);
  }

  /** Returns the outcome that this call recorded, if any. */
  async function deliver(handled) {
    const { conversation, settled = null } = await gate(handled);
    return conversation ? dispatch(handled, conversation) : settled;
  }

  async function advanceTurn(record) {
    // A person's reply is on its way out, and `answer` finishes it.
    if (answering.has(record.turnId)) return;
    // This pass did not reserve it, so an earlier process stopped between reserving and recording a result.
    if (record.state === 'reserved') {
      await settle(record.turnId, 'reserved', 'unknown', 'interrupted');
      return;
    }
    const handled = record.state === 'received' ? await handle(record) : record;
    if (handled) await deliver(handled);
  }

  const answerResult = ({ state, reason, detail }) => Object.freeze({ state, reason, detail });
  const refuseAnswer = (reason, detail = null) => answerResult({ state: 'withheld', reason, detail });

  // The reply is a stored record of its own, so it follows the same gate, reservation and restart rules.
  async function sendAnswer(turnId, answerId, input) {
    let draft;
    try {
      if (input?.control !== undefined && input?.control !== null) throw failure('MESSAGE_DRAFT_INVALID', 'control');
      draft = { ...admitReplyDraft(input), control: null };
    } catch (error) {
      return refuseAnswer('draft_refused', error.field ?? null);
    }
    const turn = await port.turn(turnId);
    if (!turn || turn.kind === 'answer') return refuseAnswer('unknown_turn');
    const conversation = await port.conversation(turn.senderKey);
    if (conversation?.state !== 'paused') return refuseAnswer(conversation?.state === 'stopped' ? 'stopped' : 'not_handed_off');
    const now = clock();
    const { address, windowClosesAt } = conversation;
    if (!address || !(now < windowClosesAt)) return refuseAnswer('window_closed');
    const pending = { state: 'handled', reason: null, detail: null, draft };
    const record = { turnId: answerId, messageId: null, senderKey: turn.senderKey, at: now, acceptedAt: now, kind: 'answer', turn: null, ...pending };
    const outcome = await port.accept(answerId, await digestOf(draft), { turn: record, address, windowClosesAt });
    // One that was withheld never left, so it may be tried again. Any other earlier answer counts.
    if (outcome !== 'new' && !await port.advance(answerId, 'withheld', pending)) return refuseAnswer('already_answered');
    try {
      return answerResult(await deliver(record) ?? await port.turn(answerId));
    } catch (error) {
      // The reply is stored, so it may have left, or a later run may still send it.
      if (error?.code !== 'MESSAGE_STORE_UNAVAILABLE') throw error;
      return answerResult({ state: 'unknown', reason: 'interrupted', detail: error.code });
    }
  }

  async function answer(turnId, draft) {
    const answerId = `${turnId}_answer`;
    if (answering.has(answerId)) return refuseAnswer('already_answered');
    const work = sendAnswer(turnId, answerId, draft);
    answering.set(answerId, work);
    try { return await work; } finally { answering.delete(answerId); }
  }

  async function pass() {
    const pending = [...await port.pending()].sort((left, right) => left.at - right.at);
    for (const record of pending) await advanceTurn(record);
    const now = clock();
    await port.purge({ windowClosedBy: now, acceptedBefore: now - MESSAGE_CHANNEL_LIMITS.retentionMs });
  }

  /** Finish every stored turn, then apply retention. Calls made meanwhile share one run. */
  function drain() {
    again = true;
    running ??= (async () => {
      try {
        while (again) {
          again = false;
          await pass();
        }
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return Object.freeze({
    receive,
    refuse: (code, source) => refuse(code, source),
    drain,
    idle: async () => { await Promise.allSettled([running, ...answering.values()]); },
    answer,
    /** Reopen a conversation that was handed to a person. Only the person can undo a stop. */
    resumeConversation: senderKey => exclusive(async () => {
      const conversation = await port.conversation(senderKey);
      if (conversation?.state !== 'paused') return Object.freeze({ resumed: false, state: conversation?.state ?? 'unknown' });
      await port.saveConversation(senderKey, { state: 'open', stateAt: clock() });
      return Object.freeze({ resumed: true, state: 'open' });
    }),
    /** Conversation state for the host, with the reply address while its window is open. */
    async conversation(senderKey) {
      const found = await port.conversation(senderKey);
      if (!found) return null;
      const open = clock() < found.windowClosesAt;
      return Object.freeze({
        senderKey, state: found.state, windowClosesAt: found.windowClosesAt, address: open ? found.address : null,
      });
    },
  });
}
