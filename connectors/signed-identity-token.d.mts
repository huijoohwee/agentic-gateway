export type SignedIdentityConfiguration = Readonly<{
  issuer: string;
  audience: string;
  jwksUrl: string;
  jwksTimeoutMs: number;
  jwksCacheTtlMs: number;
}>;
export type SignedIdentityResult =
  | Readonly<{ ok: true; sub: string; claims: Readonly<Record<string, unknown>> }>
  | Readonly<{ ok: false }>;
export type SignedIdentityKeyFetch = (request: Request) => Promise<Response>;
export declare const readBoundedBody: (response: Response, maxBytes: number) => Promise<Uint8Array | null>;
export declare const verifySignedIdentityToken: (
  token: string,
  config: SignedIdentityConfiguration,
  fetchKeys?: SignedIdentityKeyFetch,
  nowMs?: () => number,
) => Promise<SignedIdentityResult>;
export declare const probeSignedIdentityKeys: (
  config: SignedIdentityConfiguration,
  fetchKeys?: SignedIdentityKeyFetch,
  nowMs?: () => number,
) => Promise<boolean>;
export declare const resetSignedIdentityKeyCacheForTest: () => void;
