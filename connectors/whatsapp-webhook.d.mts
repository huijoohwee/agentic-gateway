export declare const WHATSAPP_WEBHOOK_PATH: '/webhooks/whatsapp-cloud';
export declare const WHATSAPP_WEBHOOK_ENV: Readonly<{
  verifyToken: 'AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN';
  appSecret: 'AGENTIC_GATEWAY_WHATSAPP_APP_SECRET';
}>;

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
