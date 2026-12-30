export type StripeDirectoryRouteType = 'api' | 'mcp' | 'ucp' | 'browser_checkout';
export type StripeDirectoryMechanism = 'card' | 'link' | 'machine_payments_protocol' | 'mpp' | 'shared_payment_token' | 'x402';

export const stripeDirectory: Readonly<{
  docs: string;
  docsDigest: string;
  endpoint: string;
  apiVersion: '2026-10-28.preview';
  preview: true;
  routeTypes: readonly StripeDirectoryRouteType[];
  paymentMechanisms: readonly StripeDirectoryMechanism[];
}>;

interface StripeDirectoryBoundary {
  readonly authority: false;
  readonly networkDispatched: false;
  readonly paymentOrSettlementAuthority: false;
  readonly humanApprovalRequired: true;
  readonly protocol: 'stripe-directory';
  readonly protocolVersion: '2026-10-28.preview';
  readonly merchant: string;
}

export interface StripeDirectoryRequest extends StripeDirectoryBoundary {
  readonly method: 'GET';
  readonly url: string;
  readonly headers: Readonly<{ 'Stripe-Version': '2026-10-28.preview' }>;
  readonly hostOwnedRequirements: readonly string[];
  readonly dispatchReady: false;
}

export interface StripeDirectoryRoute {
  readonly type: StripeDirectoryRouteType;
  readonly priority: number | null;
  readonly paymentMechanisms: readonly StripeDirectoryMechanism[];
  readonly wellKnownEndpoint?: string;
}

export interface StripeDirectoryProjection extends StripeDirectoryBoundary {
  readonly responseDigest: string;
  readonly listed: boolean;
  readonly entryId?: string;
  readonly businessProfile?: string;
  readonly routes: readonly StripeDirectoryRoute[];
  readonly paymentMechanisms: readonly Readonly<{ name: StripeDirectoryMechanism; currencies: readonly string[] }>[];
  readonly documentation: readonly string[];
  readonly fallback?: 'existing-integration';
  readonly losses: readonly string[];
}

export function normalizeStripeDirectoryHost(value: string): string;
export function buildStripeDirectoryInspectRequest(input: { merchant: string }): StripeDirectoryRequest;
export function projectStripeDirectoryInspect(input: { merchant: string; response: string | Record<string, unknown> }): Promise<StripeDirectoryProjection>;
