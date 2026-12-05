export type X402ErrorCode =
  | 'INSUFFICIENT_FUNDS'
  | 'INVALID_SIGNATURE'
  | 'EXPIRED_PAYMENT'
  | 'DUPLICATE_NONCE'
  | 'NETWORK_MISMATCH'
  | 'INVALID_AMOUNT'
  | 'SETTLEMENT_FAILED';

export interface PaymentRequirementsV2 {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds?: number;
  resource?: string | { url: string; description?: string; mimeType?: string };
  extra?: Record<string, unknown>;
}

export interface PaymentPayload {
  x402Version: 1 | 2;
  scheme?: string;
  network?: string;
  resource?: { url: string; description?: string; mimeType?: string };
  accepted?: PaymentRequirementsV2;
  payload: Record<string, unknown>;
}

export interface QuoteClaims {
  amount: string;
  asset: string;
  expiresAt: number;
  inputDigest: string;
  issuedAt: number;
  network: string;
  payTo: string;
  quoteId: string;
  resource: string;
  scheme: string;
  taskId: string;
}

export interface SpendMandateGrantV1 {
  schema: 'agentic-x402-spend-grant/v1';
  grantId: string;
  ownerSubjectId: string;
  delegateKeyId: string;
  userCartConfirmationRequired: boolean;
  allowedNetworks: readonly string[];
  allowedAssets: readonly string[];
  allowedPayees: readonly string[];
  maxPerCallAtomic: string;
  maxWindowAtomic: string;
  maxEscalationAtomic?: string;
  allowUpfrontFlow: boolean;
  issuedAt: number;
  expiresAt: number;
}

export type SchemePayloadValidator = (input: {
  matched: PaymentRequirementsV2;
  namespace: string;
  payload: Record<string, unknown>;
  nowMs: number;
}) => Promise<
  | { ok: true; payer: string; nonce: string; expiresAt: number }
  | { ok: false; errorCode: X402ErrorCode; reason: string }
>;

export type OutboundSpendDecision = Readonly<
  | { decision: 'deny'; code: string }
  | { decision: 'allow_autonomous'; grantId: string; delegateKeyId: string }
  | { decision: 'require_human_review'; reason: string; reviewPayload: Record<string, unknown> }
>;

export function bytesToHex(bytes: Uint8Array, upper?: boolean): string;
export function hexToBytes(hex: string, code?: string): Uint8Array;
export function parseCaip2Network(
  network: string,
  aliases?: Readonly<Record<string, string>>,
): Readonly<{ caip2: string; namespace: string; reference: string }>;
export function atomicAmount(value: unknown, code?: string): string;
export function generatePaymentNonce32(): `0x${string}`;
export function canonicalJson(value: unknown): string;
export function canonicalJsonSha256Hex(value: unknown): Promise<string>;
export function xrplTransactionHash(signedTxBlobHex: string): Promise<string>;
export function signQuoteCommitment(claims: QuoteClaims, hmacSecret: Uint8Array | string): Promise<string>;
export function verifyQuoteCommitment(
  claims: QuoteClaims,
  commitmentHex: string,
  hmacSecret: Uint8Array | string,
): Promise<boolean>;
export function qualifyPaymentSubmission(input: {
  offered: readonly PaymentRequirementsV2[];
  submission: PaymentPayload;
  nowMs?: number;
  hmacSecret?: Uint8Array | string;
  expectedTaskId?: string;
  expectedInputDigest?: string;
  reserveNonce: (entry: {
    network: string;
    asset: string;
    payer: string;
    nonce: string;
    expiresAt: number;
  }) => Promise<boolean>;
  networkAliases?: Readonly<Record<string, string>>;
  schemeValidators?: Readonly<Record<string, SchemePayloadValidator>>;
}): Promise<
  Readonly<
    | {
        ok: true;
        matchedRequirement: PaymentRequirementsV2;
        payer: string;
        nonce: string;
        paymentFlow: 'authorization' | 'upfront' | 'escrow';
      }
    | { ok: false; errorCode: X402ErrorCode; reason: string }
  >
>;
export function selectAcceptableRequirement(
  accepts: readonly PaymentRequirementsV2[],
  grant: SpendMandateGrantV1,
): PaymentRequirementsV2 | null;
export function verifySpendMandateGrant(
  grant: SpendMandateGrantV1,
  signatureHex: string,
  ownerPublicKey: CryptoKey | JsonWebKey,
): Promise<boolean>;
export function qualifyOutboundSpend(input: {
  accepted: PaymentRequirementsV2;
  grant?: SpendMandateGrantV1 | null;
  grantSignatureHex?: string;
  ownerPublicKey?: CryptoKey | JsonWebKey;
  callerType: 'direct' | 'sandbox';
  nowMs?: number;
  quoteExpiresAtMs: number;
  cartContents?: Record<string, unknown>;
  intentKey: string;
  budgetLedger?: {
    reserve(req: {
      grantId: string;
      intentKey: string;
      amountAtomic: string;
      maxWindowAtomic: string;
    }): Promise<boolean>;
  };
}): Promise<OutboundSpendDecision>;
