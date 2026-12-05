import type { OutboundSpendDecision, PaymentPayload, PaymentRequirementsV2, X402ErrorCode } from './x402-qualification.mjs';
import type { A2aTask, PaymentRequiredV2, SettleResponse } from './x402-wire.mjs';

export { xrplTransactionHash } from './x402-qualification.mjs';

export interface CapabilityManifest {
  id: string;
  major: 1;
  owner: string;
  operation: string;
  input: string;
  output: string;
  mode: string;
  fidelity: string;
  locality: 'device';
  features: readonly string[];
  losses: readonly string[];
  routes: readonly string[];
  requirements: Readonly<Record<string, readonly string[]>>;
  schemaDigest: string;
  revision: string;
}

export interface HttpRequestSpec {
  url: string;
  method: 'GET' | 'POST';
  headers: Readonly<Record<string, string>>;
  body?: string;
}

export interface VerifyResponse {
  isValid: boolean;
  payer?: string;
  invalidReason?: string;
  errorCode?: X402ErrorCode;
}

export interface FacilitatorSupportedResponse {
  kinds: readonly Readonly<Record<string, unknown>>[];
}

export type ReserveEffectFn = (req: {
  mode: 'facilitator' | 'json-rpc' | 'xrpl-rpc';
  operation: string;
  endpoint: string;
}) => Promise<{
  freeTier: boolean;
  providerHardCapUsd: number;
  reservedCalls: number;
  expiresAt: number;
}>;

export type LocalSignatureVerifyFn = (input: {
  x402Version: 1 | 2;
  paymentPayload: PaymentPayload;
  paymentRequirements: PaymentRequirementsV2;
}) => Promise<VerifyResponse>;

export interface ClientPaymentJournalRecord {
  intentKey: string;
  state: 'SIGNED_JOURNALED' | 'SUBMITTED' | 'SETTLEMENT_PENDING' | 'PAUSED_HUMAN_REVIEW' | 'COMPLETED' | 'FAILED_TERMINAL';
  taskId?: string | null;
  accepted: PaymentRequirementsV2;
  nonce?: string;
  paymentPayload?: PaymentPayload;
  validBeforeSec?: number;
  transaction?: string;
  holdBudget?: boolean;
  holdBudgetUntilSec?: number;
  reviewPayload?: Record<string, unknown>;
}

export interface ClientPaymentJournalPort {
  get(intentKey: string): Promise<ClientPaymentJournalRecord | null | undefined>;
  put(record: ClientPaymentJournalRecord): Promise<void>;
}

export type ClientTransportChallengeOrResult =
  | { type: 'challenge'; taskId?: string; challenge?: PaymentRequiredV2; accepted?: PaymentRequirementsV2 }
  | { type: 'result'; result: unknown; receipt?: SettleResponse & { pending?: boolean; errorCode?: X402ErrorCode } };

export type ClientFlowOutcome = Readonly<
  | { status: 'completed'; paid: boolean; nonce?: string; transaction?: string; receipt?: SettleResponse; result: unknown }
  | { status: 'denied'; code: string }
  | { status: 'paused'; reason: string; reviewPayload: Record<string, unknown> }
  | { status: 'settlement_pending'; transaction: string; network: string; holdBudget: true }
  | { status: 'failed'; errorCode: string; receipt?: SettleResponse; holdBudgetUntilSec?: number }
>;

export const x402Manifest: CapabilityManifest;

export function buildFacilitatorVerifyRequest(
  endpoint: string,
  input: { x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 },
): HttpRequestSpec;
export function projectFacilitatorVerifyResponse(wireText: string): VerifyResponse;
export function buildFacilitatorSettleRequest(
  endpoint: string,
  input: { x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 },
): HttpRequestSpec;
export function projectFacilitatorSettleResponse(
  wireText: string,
  fallbackNetwork: string,
): Readonly<SettleResponse & { pending: boolean; errorCode?: X402ErrorCode }>;
export function projectFacilitatorSupportedResponse(wireText: string): FacilitatorSupportedResponse;
export function buildJsonRpcCallRequest(
  endpoint: string,
  method: 'eth_call' | 'eth_getTransactionReceipt' | 'getSignatureStatuses' | 'server_info' | 'tx',
  params: readonly unknown[],
  id?: string,
): HttpRequestSpec;
export function reconcileXrplPayment(input: {
  serverInfoWire: string;
  txWire: string;
  expectedTxHash: string;
  requirements: PaymentRequirementsV2;
}): Promise<Readonly<SettleResponse & { pending: boolean; errorCode?: X402ErrorCode }>>;
export function createX402VerifierGateway(
  binding:
    | { mode: 'facilitator'; endpoint: string; reserve: ReserveEffectFn }
    | { mode: 'json-rpc'; endpoint: string; localVerify?: LocalSignatureVerifyFn; reserve: ReserveEffectFn }
    | { mode: 'xrpl-rpc'; endpoint: string; localVerify?: LocalSignatureVerifyFn; reserve: ReserveEffectFn },
  options?: { fetchImpl?: typeof fetch },
): Readonly<{
  verify(
    input: { x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 },
    opts?: { signal?: AbortSignal },
  ): Promise<VerifyResponse>;
  settle(
    input: { x402Version: 1 | 2; paymentPayload: PaymentPayload; paymentRequirements: PaymentRequirementsV2 },
    opts?: { signal?: AbortSignal },
  ): Promise<Readonly<SettleResponse & { pending: boolean; errorCode?: X402ErrorCode }>>;
  checkReceiptFinality(
    input: { network: string; transaction: string },
    opts?: { signal?: AbortSignal },
  ): Promise<Readonly<{ finalized: boolean; reverted: boolean; raw: unknown }>>;
  supported?(opts?: { signal?: AbortSignal }): Promise<FacilitatorSupportedResponse>;
}>;
export function runX402ClientFlow(input: {
  intentKey: string;
  sendRequest: (payment?: PaymentPayload) => Promise<ClientTransportChallengeOrResult>;
  readbackTask?: (taskId: string) => Promise<A2aTask>;
  checkFinality?: (tx: { network: string; transaction: string }) => Promise<{ finalized: boolean; reverted: boolean }>;
  journal: ClientPaymentJournalPort;
  qualifySpend: (accepted: PaymentRequirementsV2) => Promise<OutboundSpendDecision>;
  signer: { sign(req: { accepted: PaymentRequirementsV2; taskId?: string }): Promise<{ payload: PaymentPayload; nonce: string; validBeforeSec: number }> };
  nowMs?: () => number;
}): Promise<ClientFlowOutcome>;
