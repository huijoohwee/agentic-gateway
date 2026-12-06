import type { CommerceRequestDescriptor, CommerceResponseProjection } from './commerce-interoperability.mjs';

export const UCP_CHECKOUT_CAPABILITY: 'dev.ucp.shopping.checkout';
export const UCP_CHECKOUT_OPERATIONS: readonly ['create', 'get', 'update'];
export function inspectUcpProfile(profile: string | Record<string, unknown>): Promise<Readonly<{
  authority: false; networkDispatched: false; protocol: 'ucp'; protocolVersion: string;
  protocolSpecRevision: string; protocolSpecDigest: string;
  capability: typeof UCP_CHECKOUT_CAPABILITY; transport: 'rest'; endpoint: string;
  profileDigest: string; operations: typeof UCP_CHECKOUT_OPERATIONS;
}>>;
export function buildUcpCheckoutRequest(input: {
  profile: string | Record<string, unknown>; operation: 'create' | 'get' | 'update'; sessionId?: string;
  body?: Record<string, unknown>; agentProfileUrl: string; idempotencyKey?: string;
}): Promise<CommerceRequestDescriptor & { profileDigest: string }>;
export function projectUcpCheckoutResponse(input: {
  response: string | Record<string, unknown>; allowedOrigins?: readonly string[];
}): Promise<CommerceResponseProjection>;
