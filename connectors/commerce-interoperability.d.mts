export interface CommerceRequestDescriptor {
  authority: false;
  networkDispatched: false;
  protocol: string;
  protocolVersion: string;
  protocolSpecRevision: string;
  protocolSpecDigest: string;
  operation: string;
  method?: string;
  url?: string;
  headers: Readonly<Record<string, string>>;
  hostOwnedRequirements: readonly string[];
  dispatchReady: false;
  body?: Readonly<Record<string, unknown>>;
  bodyDigest?: string;
}

export interface CommerceResponseProjection {
  authority: false;
  networkDispatched: false;
  paymentOrSettlementAuthority: false;
  protocol: string;
  protocolVersion: string;
  resourceId: string | null;
  nativeStatus: string | null;
  responseDigest: string;
  protocolSpecRevision?: string;
  protocolSpecDigest?: string;
  continueUrl?: string;
  handoff: Readonly<{ eligible: boolean; humanClickRequired: boolean }>;
  losses?: readonly string[];
}

export const COMMERCE_PROTOCOL_RELEASES: Readonly<Record<string, Readonly<{
  version: string; sourceRevision: string; sourceDigest: string;
}>>>;
export const COMMERCE_JSON_MAX_BYTES: 128000;
export function commerceFailure(code: string, message?: string): never;
export function isPlainCommerceRecord(value: unknown): value is Record<string, unknown>;
export function canonicalCommerceJson(value: unknown, maxBytes?: number): string;
export function parseCommerceJson(value: unknown, maxBytes?: number): Record<string, unknown>;
export function freezeCommerceJson<T>(value: T): Readonly<T>;
export function sha256CommerceText(text: string): Promise<string>;
export function digestCommerceJson(value: unknown, maxBytes?: number): Promise<string>;
export function requireCommerceHttpsUrl(value: string, code?: string, options?: { allowSearchHash?: boolean }): URL;
export function requireCommerceId(value: string, field?: string): string;
export function requireCommerceIdempotencyKey(value: string, code: string): string;
export function projectCommerceResponse(input: {
  protocol: string; version: string; response: unknown; allowedOrigins?: readonly string[];
  resourceId?: string; nativeStatus?: string; continueUrl?: string;
}): Promise<CommerceResponseProjection>;
