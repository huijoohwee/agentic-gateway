import type { WhatsAppRecipient } from './whatsapp-interactive.mjs';

export declare const WHATSAPP_WEBHOOK_PATH: '/webhooks/whatsapp-cloud';
export declare const WHATSAPP_WEBHOOK_ENV: Readonly<{
  verifyToken: 'AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN';
  appSecret: 'AGENTIC_GATEWAY_WHATSAPP_APP_SECRET';
}>;
/** Meta's 3 MB payload limit, read as 3 × 1,024 × 1,024 bytes. */
export declare const WHATSAPP_WEBHOOK_MAX_BYTES: 3145728;
export declare const WHATSAPP_ACCOUNT_CHANGE_FIELDS: readonly WhatsAppAccountChangeField[];
/** Short provider tokens. A missing or unexpected value is null. */
type ChangeTokens<Key extends string> = Readonly<Record<Key, string | null>>;
export type WhatsAppAccountChange =
  | {
    readonly field: 'message_template_status_update';
    readonly change: ChangeTokens<'event' | 'message_template_name' | 'message_template_language' | 'reason'>;
  }
  | { readonly field: 'account_update'; readonly change: ChangeTokens<'event'> }
  | { readonly field: 'phone_number_name_update'; readonly change: ChangeTokens<'decision' | 'rejection_reason'> };
export type WhatsAppAccountChangeField = WhatsAppAccountChange['field'];

export declare function verifyWhatsAppWebhookChallenge(input: {
  mode?: string;
  verifyToken?: string;
  challenge?: string;
}, options: {
  expectedVerifyToken: string;
}): string;

export declare function verifyWhatsAppWebhookSignature(input: {
  body: string | Uint8Array;
  signature: string;
  appSecret: string;
}): Promise<Readonly<{
  ok: boolean;
  algorithm: 'sha256';
}>>;

export declare function projectWhatsAppWebhookPayload(
  payloadInput: string | Uint8Array | Record<string, unknown>,
): Readonly<{
  provider: 'whatsapp-cloud';
  object: 'whatsapp_business_account';
  entryCount: number;
  eventCount: number;
  entries: readonly Readonly<Record<string, unknown>>[];
  events: readonly Readonly<Record<string, unknown>>[];
}>;

export declare function readWhatsAppWebhook(input: {
  body: string | Uint8Array;
  signature?: string;
  appSecret?: string;
}): Promise<Readonly<{
  ok: boolean;
  verifiedSignature: boolean;
  payload: Readonly<Record<string, unknown>> | null;
}>>;

export type WhatsAppMessageContent =
  | { kind: 'text'; text: string }
  | { kind: 'choice'; choice: { id: string; title: string } }
  | { kind: 'location'; location: { latitude: number; longitude: number; name: string | null; address: string | null } }
  | { kind: 'unsupported'; unsupportedType: string };

/** `source` is the raw provider object. It is used only for digests and must not be stored or logged. */
export declare function projectWhatsAppMessages(
  payload: ReturnType<typeof projectWhatsAppWebhookPayload>,
): {
  messages: {
    phoneNumberId: string | null;
    messageId: string;
    address: WhatsAppRecipient;
    at: number;
    content: WhatsAppMessageContent;
    source: Record<string, unknown>;
  }[];
  statuses: { status: string | null; charged: boolean; errorCode: number | null }[];
  refusals: { code: string; source: Record<string, unknown> }[];
  changes: WhatsAppAccountChange[];
};

/** The two channel calls the webhook needs. `createMessageChannel` returns them. */
export interface WhatsAppWebhookChannel {
  receive(payload: Readonly<Record<string, unknown>>): Promise<object>;
  refuse(code: string, source: Uint8Array): Promise<void>;
}

/**
 * Answer one POST: 401 for a bad or malformed signature, 200 for an accepted delivery or a signed body that
 * cannot be used, 503 when the turn store fails. `stored` is true when the host should call `channel.drain()`
 * after it has answered. Without a channel the 200 body repeats the projected payload, as before.
 */
export declare function receiveWhatsAppWebhook(input: {
  body: string | Uint8Array;
  signature?: string;
  appSecret?: string;
  channel?: WhatsAppWebhookChannel | null;
}): Promise<Readonly<{
  status: 200 | 401 | 503;
  body: Readonly<Record<string, unknown>>;
  stored: boolean;
}>>;
