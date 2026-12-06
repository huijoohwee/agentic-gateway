import type { CommerceRequestDescriptor, CommerceResponseProjection } from './commerce-interoperability.mjs';

export const ACP_CHECKOUT_OPERATIONS: readonly ['create', 'get', 'update'];
export function inspectAcpEndpoint(input: { endpoint: string; apiVersion?: string }): Readonly<{
  authority: false; networkDispatched: false; protocol: 'acp'; protocolVersion: string;
  protocolSpecRevision: string; protocolSpecDigest: string;
  transport: 'rest'; endpoint: string; discovery: 'explicit-merchant-configuration'; operations: typeof ACP_CHECKOUT_OPERATIONS;
}>;
export function buildAcpCheckoutRequest(input: {
  endpoint: string; apiVersion?: string; operation: 'create' | 'get' | 'update'; sessionId?: string;
  body?: Record<string, unknown>; idempotencyKey?: string;
}): Promise<CommerceRequestDescriptor>;
export function projectAcpCheckoutResponse(input: {
  response: string | Record<string, unknown>; allowedOrigins?: readonly string[];
}): Promise<CommerceResponseProjection>;
