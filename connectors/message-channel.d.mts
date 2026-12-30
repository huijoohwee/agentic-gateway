import type { MessageConversationState, MessageTurnState, MessageTurnStore, MessageUnknownReason } from './message-channel-store.mjs';
import type { WhatsAppListRow, WhatsAppRecipient, WhatsAppReplyButton } from './whatsapp-interactive.mjs';
import type { WhatsAppAccountChange } from './whatsapp-webhook.mjs';

export declare const MESSAGE_TURN_SCHEMA: 'agentic-gateway/message-turn/v1';
export declare const MESSAGE_CHANNEL_LIMITS: Readonly<{
  windowMs: number;
  retentionMs: number;
  monthlyCap: 900;
  maxMonthlyCap: 1000;
  handlerTimeoutMs: number;
  sendTimeoutMs: number;
  maxTimeoutMs: number;
}>;

export type MessageWithheldReason =
  | 'no_reply' | 'paused' | 'stopped' | 'window_closed' | 'time_zone_unknown' | 'cap_reached' | 'sending_closed'
  | 'draft_refused' | 'handler_failed' | 'handler_timeout' | 'provider_refused'
  | 'not_handed_off' | 'already_answered' | 'unknown_turn';
export declare const MESSAGE_WITHHELD_REASONS: readonly MessageWithheldReason[];

export type MessageHeldReason = 'paused' | 'window_closed' | 'cap_reached' | 'sending_closed';
export declare const MESSAGE_HELD_REASONS: readonly MessageHeldReason[];

interface MessageTurnBase {
  readonly schema: 'agentic-gateway/message-turn/v1';
  readonly channel: 'whatsapp-cloud';
  /** Keyed hash of the message ID. Safe to log. */
  readonly turnId: string;
  /** Provider ID. It can encode a phone number, so do not log it. */
  readonly messageId: string;
  /** Keyed hash of the sender. Stable while the person keeps the same business-scoped ID. */
  readonly senderKey: string;
  /** Provider time in milliseconds. */
  readonly at: number;
  /**
   * True until an automatic reply has been sent in this conversation. A conversation starts with the sender's
   * first message, after the 24-hour window closed, or after a stop and restart. A reply that was withheld or
   * has an unknown result does not count, and neither does one from a person, so several turns can be `first`.
   * `sent` means the provider accepted the reply. A turn resumed after a restart keeps its value.
   */
  readonly first: boolean;
}

export interface MessageTextTurn extends MessageTurnBase { readonly kind: 'text'; readonly text: string }
export interface MessageChoiceTurn extends MessageTurnBase {
  readonly kind: 'choice';
  readonly choice: { readonly id: string; readonly title: string };
}
export interface MessageLocationTurn extends MessageTurnBase {
  readonly kind: 'location';
  readonly location: {
    readonly latitude: number;
    readonly longitude: number;
    readonly name: string | null;
    readonly address: string | null;
  };
}
export interface MessageUnsupportedTurn extends MessageTurnBase { readonly kind: 'unsupported'; readonly unsupportedType: string }
export type MessageTurn = MessageTextTurn | MessageChoiceTurn | MessageLocationTurn | MessageUnsupportedTurn;
export type MessageTurnKind = MessageTurn['kind'];

/** On a confirmation: `handoff` pauses until resumed, `stop` closes until the person writes the restart word. */
export type MessageControl = 'handoff' | 'stop';

export type MessageDraft = { readonly control?: MessageControl | null } & (
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'buttons'; readonly text: string; readonly buttons: readonly WhatsAppReplyButton[]; readonly footer?: string | null }
  | {
    readonly kind: 'list';
    readonly text: string;
    readonly button: string;
    readonly rows: readonly WhatsAppListRow[];
    readonly footer?: string | null;
  }
  | { readonly kind: 'location-request'; readonly text: string }
);

/** Runs once per message. A restart or store failure before its result is stored runs it again. */
export type MessageHandler = (turn: MessageTurn) => Promise<MessageDraft | null> | MessageDraft | null;

/**
 * Receives a message that gets no automatic reply for one of the listed reasons, so that a person can see it.
 * Never called for a stopped conversation. If it rejects or takes longer than `handlerTimeoutMs`, the turn stays
 * stored and later runs try again for up to eight days. A store failure can repeat a call, so key on `turn.turnId`.
 *
 * For reason `paused` it may resolve to a draft with `control: 'stop'`. That closes the conversation, even if the
 * draft is refused or cannot be sent, and sends the draft once as the confirmation. Any other result is ignored,
 * and so is every result for the other reasons.
 */
export type MessageHeldCallback = (held: { readonly turn: MessageTurn; readonly reason: MessageHeldReason }) => unknown;

/**
 * `sent`, `withheld` when nothing left, or `unknown` when it may have left or may still leave.
 * Only `withheld` can be tried again.
 */
export interface MessageAnswerResult {
  readonly state: MessageTurnState;
  readonly reason: MessageWithheldReason | MessageUnknownReason | null;
  /**
   * The refused draft field, a provider error code, or `MESSAGE_STORE_UNAVAILABLE` when the store failed after it
   * had the reply.
   */
  readonly detail: string | null;
}

export interface MessageSendCall {
  readonly tool: string;
  readonly arguments: Record<string, unknown>;
  readonly turnId: string;
  readonly signal: AbortSignal;
}

/**
 * Host-bound dispatch, usually `call => callWhatsAppCloudTool({ ...call, accessToken, phoneNumberId })`.
 * A rejection with a 4xx `status` is a refusal. Any other failure is an unknown result.
 */
export type MessageSend = (call: MessageSendCall) => Promise<unknown>;

export interface MessageChannelPolicy {
  /** The one business number that this channel answers for. */
  readonly phoneNumberId: string;
  /** At least 16 characters. A new secret makes every sender, including those who stopped, look new. */
  readonly senderKeySecret: string;
  /** The messaging account's IANA time zone. Every reply is withheld until it is known. */
  readonly timeZone?: string | null;
  /** 0 to 1,000. Default 900. */
  readonly monthlyCap?: number;
  /** Default `start`. Compared without case or surrounding space. */
  readonly restartWord?: string;
  readonly handlerTimeoutMs?: number;
  readonly sendTimeoutMs?: number;
}

/**
 * Holds no message content, message ID or address. Account changes are not stored, so a delivery that Meta sends
 * twice reports its `account_change` twice.
 */
export type MessageChannelEvent = { readonly at: number } & (
  | { readonly type: 'turn'; readonly turnId: string; readonly state: MessageTurnState; readonly reason: MessageWithheldReason | MessageUnknownReason | null }
  | { readonly type: 'refusal'; readonly code: string; readonly turnId: string | null }
  | { readonly type: 'held_failed'; readonly turnId: string; readonly reason: MessageHeldReason }
  | { readonly type: 'sending_closed'; readonly reason: string }
  | { readonly type: 'delivery_failed'; readonly code: number | null }
  | ({ readonly type: 'account_change' } & WhatsAppAccountChange)
);

export interface MessageReceipt {
  readonly accepted: number;
  readonly replayed: number;
  readonly refused: number;
}

export interface MessageChannel {
  /** Store the messages of one verified payload. Resolves before any handler runs. */
  receive(payload: Readonly<Record<string, unknown>>): Promise<MessageReceipt>;
  /** Record why a signed body was not used. */
  refuse(code: string, source: Uint8Array | Readonly<Record<string, unknown>>): Promise<void>;
  /** Finish stored turns and apply retention. Call after `receive`, at start-up and on a schedule. */
  drain(): Promise<void>;
  /**
   * Send one reply written by a person to a turn whose conversation is handed off. It passes the same window, cap
   * and closed checks as an automatic reply, comes in addition to it, and does not resume automation. Once the
   * person has stopped the conversation it is withheld as `stopped`. Call it in the process that drains the store.
   * It rejects with `MESSAGE_STORE_UNAVAILABLE` when the store fails before it confirms the reply. Repeat the same
   * reply then, not a different one: the first may still leave, and one turn never gets two.
   */
  answer(turnId: string, draft: MessageDraft): Promise<MessageAnswerResult>;
  /** Resolves when the current run and any open answer have ended. */
  idle(): Promise<void>;
  /**
   * Reopen a paused conversation. A stopped one reopens only when the person writes the restart word. Call it in
   * the process that drains the store, so that it cannot undo a stop recorded at the same moment.
   */
  resumeConversation(senderKey: string): Promise<Readonly<{ resumed: boolean; state: MessageConversationState | 'unknown' }>>;
  /** State for the host. The address is present only while the reply window is open. */
  conversation(senderKey: string): Promise<Readonly<{
    senderKey: string;
    state: MessageConversationState;
    windowClosesAt: number;
    address: WhatsAppRecipient | null;
  }> | null>;
}

export declare function createMessageChannel(options: {
  store: MessageTurnStore;
  handler: MessageHandler;
  send: MessageSend;
  clock?: () => number;
  policy: MessageChannelPolicy;
  onHeld?: MessageHeldCallback | null;
  /** An observer. If it throws, or the promise it returns rejects, nothing changes. Return the promise of any later work. */
  onEvent?: ((event: Readonly<MessageChannelEvent>) => unknown) | null;
}): Readonly<MessageChannel>;

/** Calendar month such as `2026-12`, or null when the time zone is not usable. */
export declare function messageMonth(at: number, timeZone: string | null | undefined): string | null;

/** The check that the channel applies to a handler result. Throws an error that names the refused `field`. */
export declare function admitReplyDraft(draft: unknown): { tool: string; arguments: Readonly<Record<string, unknown>> };
