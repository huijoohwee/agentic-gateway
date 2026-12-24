// In-memory turn store for tests and rehearsals. It is not durable: a host supplies its own store
// with the same methods. Each method runs without yielding, which stands in for one transaction.

const PENDING = new Set(['received', 'handled', 'reserved']);
const copy = value => structuredClone(value);

export const MESSAGE_TURN_STORE_METHODS = Object.freeze([
  'accept', 'turn', 'pending', 'conversation', 'advance', 'reserve', 'saveConversation', 'closeSending', 'refuse', 'purge',
]);

export function createMemoryTurnStore() {
  const turns = new Map();
  const conversations = new Map();
  const reservations = new Map();
  const refusals = new Map();
  let closed = null;

  function mergeConversation(senderKey, patch) {
    const current = conversations.get(senderKey) ?? { senderKey, state: 'open', stateAt: 0, address: null, windowClosesAt: 0, liveUntil: 0 };
    conversations.set(senderKey, { ...current, ...copy(patch) });
  }

  return Object.freeze({
    /** Record a turn once. The same key with another digest is a conflict and changes nothing. */
    async accept(key, digest, { turn, address, windowClosesAt }) {
      const seen = turns.get(key);
      if (seen) return seen.digest === digest ? 'replay' : 'conflict';
      turns.set(key, copy({ ...turn, digest }));
      const known = conversations.get(turn.senderKey);
      if (!known || windowClosesAt >= known.windowClosesAt) mergeConversation(turn.senderKey, { address, windowClosesAt });
      return 'new';
    },

    async turn(turnId) {
      return copy(turns.get(turnId) ?? null);
    },

    /** Turns that still need work, in the order they were accepted. */
    async pending() {
      return [...turns.values()].filter(turn => PENDING.has(turn.state)).map(copy);
    },

    async conversation(senderKey) {
      return copy(conversations.get(senderKey) ?? null);
    },

    /** Move a turn only if it is still in `from`. The conversation change belongs to the same transaction. */
    async advance(turnId, from, patch, conversation = null) {
      const turn = turns.get(turnId);
      if (turn?.state !== from) return false;
      turns.set(turnId, { ...turn, ...copy(patch) });
      if (conversation) mergeConversation(turn.senderKey, conversation);
      return true;
    },

    /** Check the closed flag and the monthly cap, count one send and mark the turn, as one step. */
    async reserve(turnId, { month, cap, at }) {
      const turn = turns.get(turnId);
      if (turn?.state !== 'handled') return 'stale';
      if (closed) return 'sending_closed';
      const used = reservations.get(month) ?? 0;
      if (used >= cap) return 'cap_reached';
      reservations.set(month, used + 1);
      turns.set(turnId, { ...turn, state: 'reserved', month, reservedAt: at });
      return 'reserved';
    },

    async saveConversation(senderKey, patch) {
      mergeConversation(senderKey, patch);
    },

    /** Stays closed until the host reopens it in its own store. */
    async closeSending(reason, at) {
      closed ??= { reason, at };
    },

    async refuse(key, { code, at }) {
      if (!refusals.has(key)) refusals.set(key, { key, code, at });
    },

    /** Drop addresses once their window closes, and settled turns and refusals once retries have ended. */
    async purge({ windowClosedBy, acceptedBefore }) {
      for (const [senderKey, conversation] of conversations) {
        if (conversation.windowClosesAt > windowClosedBy) continue;
        if (conversation.state === 'open') conversations.delete(senderKey);
        else conversations.set(senderKey, { ...conversation, address: null });
      }
      for (const [turnId, turn] of turns) {
        if (!PENDING.has(turn.state) && turn.acceptedAt < acceptedBefore) turns.delete(turnId);
      }
      for (const [key, refusal] of refusals) if (refusal.at < acceptedBefore) refusals.delete(key);
    },

    /** Everything the store holds, for tests and the rehearsal. */
    snapshot() {
      return copy({
        turns: [...turns.values()],
        conversations: [...conversations.values()],
        reservations: Object.fromEntries(reservations),
        refusals: [...refusals.values()],
        closed,
      });
    },
  });
}
