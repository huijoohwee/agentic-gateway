export type HitpayEnvironmentName = 'sandbox' | 'live';
export type HitpayCredentialKind = 'api-key';
export type HitpaySurface = 'mcp' | 'plugin' | 'api-key' | 'webmcp';

export const hitpayDocs: Readonly<{
  index: string;
  full: string;
  openapi: string;
  mcp: string;
  stripeOneTime: string;
  stripeAutoCharge: string;
  stripeOutOfBand: string;
}>;

export const hitpayStripe: Readonly<{
  flows: readonly ['one-time', 'auto-charge', 'out-of-band'];
  serverSecrets: readonly string[];
  stripePermissions: readonly ['payment_records_write'];
  publishableKeys: readonly string[];
  envName: string;
  paymentIntentStaysIncomplete: true;
  icons: string;
}>;

export const hitpayEnvironments: Readonly<
  Record<HitpayEnvironmentName, Readonly<{ api: string; webhookSource: string; liveMoney: boolean }>>
>;

export const hitpayDeveloperTools: Readonly<{
  defaultEnv: 'sandbox';
  apiKeyEnv: string;
  apiKeySaltEnv: string;
  envName: string;
}>;

export const hitpayMcp: Readonly<{
  url: string;
  transport: 'http';
  authentication: 'oauth';
  accounts: 'live';
  can: readonly string[];
  cannot: readonly string[];
}>;


export const hitpayWebMcp: Readonly<{
  experimental: true;
  discoverAtRuntime: true;
  storeSubmitsPayment: false;
  consequentialTools: readonly string[];
  untrustedMerchantContent: true;
}>;

export const paymentRedirectProvesPayment: false;

export interface HitpayBuiltRequest {
  env: HitpayEnvironmentName;
  liveMoney: boolean;
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, unknown>;
  body?: string;
  redirectIsPaymentProof?: false;
  requiresRecurringStatus?: 'active';
}

export function admitHitpayOperation(
  surface: HitpaySurface,
  operation: string,
  options?: { store?: boolean; submitsPayment?: boolean; confirmed?: boolean },
): { surface: HitpaySurface; operation: string; consequential?: boolean; discovered?: boolean };

export function buildHitpayPaymentRequest(input: {
  credential: HitpayCredentialKind;
  env?: HitpayEnvironmentName;
  encoding?: 'json' | 'form';
  amount?: string;
  currency: string;
  payment_methods?: readonly string[];
  generate_qr?: boolean;
  email?: string;
  name?: string;
  phone?: string;
  wifi_terminal_id?: string;
  staff_id?: string;
  location_id?: string;
  business_location_id?: string;
  purpose?: string;
  reference_number?: string;
  redirect_url?: string;
  webhook?: string;
  allow_repeated_payments?: boolean;
  expiry_date?: string;
  expires_after?: string;
  send_email?: boolean;
  send_sms?: boolean;
  address?: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    country: string;
    postal_code: string;
  };
  metadata?: Record<string, string>;
}): HitpayBuiltRequest;

export function buildHitpayPaymentStatusRequest(input: {
  id: string;
  credential: HitpayCredentialKind;
  env?: HitpayEnvironmentName;
}): HitpayBuiltRequest;

export function projectHitpayPaymentRequest(payload: Record<string, unknown>): {
  id: string;
  status: string;
  amount: string | null;
  currency: string;
  url: string;
  referenceNumber?: string;
};

export function verifyHitpaySignature(input: {
  body: Uint8Array;
  signature: string;
  endpointSalt: string;
}): Promise<{ ok: true; saltKind: 'webhook-endpoint' } | { ok: false; reason: 'SIGNATURE'; saltKind: 'webhook-endpoint' }>;

export function verifyHitpayParameterHmac(
  params: Record<string, string>,
  apiKeySalt: string,
): Promise<{ ok: true; saltKind: 'api-key' } | { ok: false; reason: 'SIGNATURE'; saltKind: 'api-key' }>;

export function readHitpayWebhook(input: {
  body: Uint8Array;
  signature: string;
  endpointSalt: string;
  headers: Record<string, string | undefined>;
}): Promise<
  | { ok: false; reason: 'SIGNATURE'; saltKind: 'webhook-endpoint' }
  | { ok: true; eventType: string; eventObject: string; payload: Record<string, unknown>; saltKind: 'webhook-endpoint' }
>;

export interface HitpayStripeMethodSpec {
  id: string;
  hitpayMethod: string;
  displayName: string;
  chargeAutomatically: boolean;
  hitpayRecurringMethod?: string;
  generate?: string;
}

export function defineHitpayStripeMethod(input: {
  id: string;
  hitpayMethod: string;
  hitpayRecurringMethod?: string;
  displayName: string;
  chargeAutomatically: boolean;
}): HitpayStripeMethodSpec;

export function planHitpayStripeCheckout(input: {
  flow: 'one-time' | 'auto-charge' | 'out-of-band';
  method: Parameters<typeof defineHitpayStripeMethod>[0];
  amountCents: number;
  currency: string;
  reference: string;
  webhook?: string;
  redirectUrl?: string;
  email?: string;
  credential: 'api-key';
  env?: HitpayEnvironmentName;
  embed?: boolean;
}): Record<string, unknown>;

export function buildHitpayRecurringChargeRequest(input: {
  id: string;
  amountCents: number;
  currency: string;
  credential: 'api-key';
  env?: HitpayEnvironmentName;
}): HitpayBuiltRequest;

export function buildHitpayStripeRecord(input: {
  cpmId: string;
  amountCents: number;
  currency: string;
  hitpayPaymentId: string;
  presence: 'on_session' | 'off_session';
  hitpayStatus: string;
}): {
  operation: 'paymentRecords.reportPayment';
  method: 'POST';
  url: string;
  params: {
    amount_requested: { value: number; currency: string };
    payment_method_details: { type: 'custom'; custom: { type: string } };
    processor_details: { type: 'custom'; custom: { payment_reference: string } };
    customer_presence: 'on_session' | 'off_session';
    outcome?: 'guaranteed';
  };
  outcome?: 'guaranteed';
  followUp?: { operation: 'paymentRecords.reportPaymentAttemptGuaranteed'; path: string; requiresHitpayStatus: 'completed' };
  confirmByWebhook: boolean;
  customerPresence: 'on_session' | 'off_session';
  amountCents: number;
  currency: string;
  paymentReference: string;
  cpmId: string;
  requiresHostTimestamp: true;
  requiresIdempotencyKey: true;
  paymentIntentStaysIncomplete: true;
};

export function projectHitpayCheckoutPresentation(payload: Record<string, unknown>): {
  redirectIsPaymentProof: false;
  qrCode?: string;
  directLinkUrl?: string;
  appLinkUrl?: string;
  checkoutUrl?: string;
};

export function hitpayMcpClientConfig(): { mcpServers: { hitpay: { url: string } } };
