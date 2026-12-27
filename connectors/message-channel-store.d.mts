import type { WhatsAppRecipient } from './whatsapp-interactive.mjs';
import type { MessageControl, MessageTurn, MessageTurnKind, MessageWithheldReason } from './message-channel.mjs';

export type MessageTurnState = 'received' | 'handled' | 'reserved' | 'sent' | 'withheld' | 'unknown';
export type MessageUnknownReason = 'send_timeout' | 'send_failed' | 'send_unconfirmed' | 'interrupted';
export type MessageConversationState = 'open' | 'paused' | 'stopped';

/** The reply call that was admitted but not yet settled. Removed with the turn content. */
export interface StoredReplyDraft {
  readonly tool: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly control: MessageControl | null;
}

/**
 * One JSON-safe row per message, and one per reply written by a person (`kind: 'answer'`, no message ID).
 * `turn` is null once handled, or once settled when the channel has `onHeld`. `draft` is null once settled.
 */
export interface StoredMessageTurn {
  readonly turnId: string;
  readonly messageId: string | null;
  readonly digest: string;
  readonly senderKey: string;
  readonly at: number;
  readonly acceptedAt: number;
  readonly settledAt?: number;
  readonly reservedAt?: number;
  readonly month?: string;
  readonly kind: MessageTurnKind | 'answer';
  readonly state: MessageTurnState;
  readonly reason: MessageWithheldReason | MessageUnknownReason | null;
  readonly detail: string | null;
  /** `first` is added just before the handler runs. */
  readonly turn: (Omit<MessageTurn, 'first'> & { readonly first?: boolean }) | null;
  readonly draft: StoredReplyDraft | null;
}

/** `senderKey` is a keyed hash. Only `address` identifies the person, and it goes when the window closes. */
export interface StoredConversation {
  readonly senderKey: string;
  readonly state: MessageConversationState;
  readonly stateAt: number;
  readonly address: WhatsAppRecipient | null;
  /** Latest time at which a reply may leave. Set as messages are accepted. */
  readonly windowClosesAt: number;
  /** Set once an automatic reply is sent, then extended by later messages. A turn at or after it is `first`. Default 0. */
  readonly liveUntil: number;
}

/**
 * Host-supplied persistence. Each call must be atomic and durable before it resolves; a rejection makes
 * the webhook answer 503 so that the provider retries. Let one process drain a store, answer and resume at a time.
 */
export interface MessageTurnStore {
  /** `new` stores the turn and opens or extends its conversation. `replay` and `conflict` change nothing. */
  accept(key: string, digest: string, entry: {
    readonly turn: Omit<StoredMessageTurn, 'digest'>;
    readonly address: WhatsAppRecipient;
    readonly windowClosesAt: number;
  }): Promise<'new' | 'replay' | 'conflict'>;
  /** One row, settled or not. */
  turn(turnId: string): Promise<StoredMessageTurn | null>;
  /** Every turn in state `received`, `handled` or `reserved`, in the order accepted. */
  pending(): Promise<readonly StoredMessageTurn[]>;
  conversation(senderKey: string): Promise<StoredConversation | null>;
  /** Merge `patch` only while the turn is in state `from`, with the conversation change in the same step. */
  advance(
    turnId: string,
    from: MessageTurnState,
    patch: Partial<StoredMessageTurn>,
    conversation?: Partial<StoredConversation> | null,
  ): Promise<boolean>;
  /** Only for a `handled` turn: refuse when closed or at the cap, else count one and set `reserved`. */
  reserve(turnId: string, claim: { readonly month: string; readonly cap: number; readonly at: number }):
    Promise<'reserved' | 'cap_reached' | 'sending_closed' | 'stale'>;
  saveConversation(senderKey: string, patch: Partial<StoredConversation>): Promise<void>;
  /** Close all sending. Reopening is a decision for the host, made in its own store. */
  closeSending(reason: string, at: number): Promise<void>;
  /** Record a refusal once per key. It holds a code and a time, never the message. */
  refuse(key: string, refusal: { readonly code: string; readonly at: number }): Promise<void>;
  /**
   * For conversations with `windowClosesAt <= windowClosedBy`, delete the open ones and clear the address of
   * the others. Delete settled turns and refusals from before `acceptedBefore`. Keep unsettled turns.
   */
  purge(limits: { readonly windowClosedBy: number; readonly acceptedBefore: number }): Promise<void>;
}

export declare const MESSAGE_TURN_STORE_METHODS: readonly (keyof MessageTurnStore)[];

export interface MemoryTurnStoreSnapshot {
  readonly turns: readonly StoredMessageTurn[];
  readonly conversations: readonly StoredConversation[];
  readonly reservations: Readonly<Record<string, number>>;
  readonly refusals: readonly { readonly key: string; readonly code: string; readonly at: number }[];
  readonly closed: { readonly reason: string; readonly at: number } | null;
}

/** For tests and rehearsals only: contents are lost when the process ends. */
export declare function createMemoryTurnStore(): Readonly<MessageTurnStore & { snapshot(): MemoryTurnStoreSnapshot }>;
