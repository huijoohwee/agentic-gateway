import type { PaymentPayload, PaymentRequirementsV2, X402ErrorCode } from './x402-qualification.mjs';

export interface PaymentRequiredV2 {
  x402Version: 1 | 2;
  error?: string;
  resource?: string | { url: string; description?: string; mimeType?: string };
  accepts: readonly PaymentRequirementsV2[];
  extensions?: Record<string, unknown>;
}

export interface SettleResponse {
  success: boolean;
  transaction: string;
  network?: string;
  payer?: string;
  amount?: string;
  errorReason?: string;
}

export interface A2aTask {
  kind: 'task';
  id: string;
  contextId?: string;
  status: {
    state: 'working' | 'completed' | 'failed' | 'input-required';
    message?: {
      kind: 'message';
      messageId: string;
      role: 'agent' | 'user';
      parts: readonly Record<string, unknown>[];
      metadata?: Record<string, unknown>;
    };
  };
  artifacts?: readonly Record<string, unknown>[];
}

export interface A2aMessage {
  kind: 'message';
  messageId: string;
  taskId: string;
  role: 'user' | 'agent';
  metadata?: Record<string, unknown>;
  parts: readonly Record<string, unknown>[];
}

export interface McpCallToolResult {
  isError?: boolean;
  structuredContent?: unknown;
  content: readonly { type: string; text?: string }[];
  _meta?: Record<string, unknown>;
}

export const X402_A2A_EXTENSION_URIS: Readonly<{
  v0_1: 'https://github.com/google-a2a/a2a-x402/v0.1';
  v0_2: 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2';
  ap2_v0_1: 'https://github.com/google-agentic-commerce/ap2/tree/v0.1';
}>;

export const AP2_DATA_KEYS: Readonly<{
  intentMandate: 'ap2.mandates.IntentMandate';
  cartMandate: 'ap2.mandates.CartMandate';
  paymentMandate: 'ap2.mandates.PaymentMandate';
  paymentReceipt: 'ap2.PaymentReceipt';
}>;

export const X402_ERROR_CODES: readonly [
  'INSUFFICIENT_FUNDS',
  'INVALID_SIGNATURE',
  'EXPIRED_PAYMENT',
  'DUPLICATE_NONCE',
  'NETWORK_MISMATCH',
  'INVALID_AMOUNT',
  'SETTLEMENT_FAILED',
];

export function buildAgentCardX402Extension(options?: {
  version?: 'v0.2' | 'v0.1';
  required?: boolean;
  description?: string;
}): Readonly<{ uri: string; description: string; required: boolean }>;

export function negotiateA2aX402Header(
  requestHeaders: Headers | Record<string, string | undefined>,
  options?: { required?: boolean; acceptedUris?: readonly string[] },
): Readonly<{ active: boolean; activatedUri: string | null; responseHeaders: Readonly<Record<string, string>> }>;

export function encodeHttp402Challenge(
  challenge: PaymentRequiredV2,
  options?: { version?: 1 | 2 },
): Readonly<{ status: 402; headers: Readonly<Record<string, string>>; body: string }>;

export function decodeHttp402Challenge(input: {
  status: number;
  headers: Headers | Record<string, string | undefined>;
  bodyText?: string;
  networkAliases?: Record<string, string>;
}): PaymentRequiredV2;

export function encodeHttpPaymentSignature(
  payload: PaymentPayload,
  options?: { version?: 1 | 2 },
): Readonly<Record<string, string>>;

export function decodeHttpPaymentSignature(
  headers: Headers | Record<string, string | undefined>,
  options?: { networkAliases?: Record<string, string> },
): Readonly<{ version: 1 | 2; headerName: 'payment-signature' | 'x-payment'; payload: PaymentPayload }> | null;

export function encodeHttpPaymentResponse(
  receipt: SettleResponse,
  options?: { version?: 1 | 2 },
): Readonly<Record<string, string>>;

export function decodeHttpPaymentResponse(
  headers: Headers | Record<string, string | undefined>,
): SettleResponse | null;

export function buildA2aPaymentRequiredTask(input: {
  taskId: string;
  contextId?: string;
  messageText?: string;
  challenge: PaymentRequiredV2;
  flow?: 'standalone' | 'embedded';
  cartMandate?: Record<string, unknown>;
}): A2aTask;

export function extractA2aPaymentChallenge(
  task: unknown,
  options?: { networkAliases?: Record<string, string> },
): Readonly<{
  taskId: string;
  flow: 'standalone' | 'embedded';
  challenge: PaymentRequiredV2;
  cartContents?: Record<string, unknown>;
  merchantAuthorization?: string;
}> | null;

export function buildA2aPaymentSubmissionMessage(input: {
  taskId: string;
  messageId?: string;
  payload: PaymentPayload;
  flow?: 'standalone' | 'embedded';
  paymentMandate?: Record<string, unknown>;
  text?: string;
}): A2aMessage;

export function buildA2aPaymentRejectedMessage(input: {
  taskId: string;
  messageId?: string;
  reason?: string;
}): A2aMessage;

export function extractA2aPaymentSubmission(
  message: unknown,
  options?: { expectedTaskId?: string; networkAliases?: Record<string, string> },
): Readonly<{
  taskId: string;
  flow: 'standalone' | 'embedded';
  status: 'payment-submitted' | 'payment-rejected';
  payload: PaymentPayload | null;
  userAuthorization?: string;
}>;

export function appendA2aSettlementReceipt(input: {
  task: A2aTask;
  receipt: SettleResponse;
  status: 'payment-verified' | 'payment-completed' | 'payment-failed';
  taskState?: 'working' | 'completed' | 'failed' | 'input-required';
  errorCode?: X402ErrorCode;
  artifacts?: readonly Record<string, unknown>[];
}): A2aTask;

export function buildMcpPaymentRequiredResult(challenge: PaymentRequiredV2): McpCallToolResult;

export function extractMcpPaymentSubmission(
  paramsMeta: unknown,
  options?: { networkAliases?: Record<string, string> },
): PaymentPayload | null;

export function attachMcpPaymentReceipt(result: McpCallToolResult, receipt: SettleResponse): McpCallToolResult;

export function admitWebMcpPaymentSubmission(options?: {
  confirmed?: boolean;
  store?: boolean;
  autonomousTier1?: boolean;
}): Readonly<{ admitted: true; mode: 'confirmed' | 'autonomous-mandate' }>;
