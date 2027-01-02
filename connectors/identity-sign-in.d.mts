export type SignInProviderId = 'github' | 'google';
export type SignInProvider = Readonly<{
  id: SignInProviderId; label: string; issuer: string; authorizeUrl: string; tokenUrl: string; jwksUrl?: string;
}>;
export type SignInClient = { id: string; secret: string };
export type SignInConfiguration = {
  secret: string;
  origins: string[];
  allowLoopbackPorts: boolean;
  clients: Partial<Record<SignInProviderId, SignInClient>>;
};
/** Names that keep one product's sign-in state separate from another's. */
export type SignInBinding = Readonly<{ callbackPath: string; cookieName: string; purpose: string }>;
export type SignInState = {
  provider: SignInProviderId; clientId: string; origin: string; returnTo: string;
  linkSessionHash?: string; signup?: true;
  state: string; verifier: string; nonce: string; issuedAt: number;
};
export type SignInIdentity = { provider: SignInProviderId; issuer: string; subject: string };
export type SignInFetch = typeof fetch;
export declare const SIGN_IN_PROVIDERS: Readonly<Record<SignInProviderId, SignInProvider>>;
export declare const SIGN_IN_TTL_SECONDS: 300;
export declare class SignInFailure extends Error {
  constructor(status: number, message: string);
  readonly status: number;
}
export declare const isSignInProvider: (value: unknown) => value is SignInProviderId;
export declare const signInRandom: () => string;
export declare const signInHash: (text: string) => Promise<string>;
export declare const readSignInConfiguration: (input: {
  secret: string | undefined;
  origins: unknown;
  allowLoopbackPorts?: boolean;
  clients: Partial<Record<SignInProviderId, { id?: string; secret?: string }>>;
}) => SignInConfiguration | null;
export declare const isAllowedSignInOrigin: (origin: string, config: SignInConfiguration) => boolean;
export declare const safeSignInReturnTo: (raw: string) => string | null;
export declare const signInCookie: (binding: SignInBinding, value: string) => string;
export declare const sealSignInState: (state: SignInState, secret: string, purpose: string) => Promise<string>;
export declare const openSignInState: (sealed: string, secret: string, purpose: string, now: number) => Promise<SignInState | null>;
export declare const startSignIn: (input: {
  provider: unknown; origin: string; returnTo: string; config: SignInConfiguration; binding: SignInBinding;
  saveChallenge: (stateHash: string, expiresAt: number) => unknown;
  linkSessionHash?: string; signup?: boolean; now?: number;
}) => Promise<{ location: string; cookie: string }>;
export declare const openSignInCallback: (input: {
  request: Request; config: SignInConfiguration; binding: SignInBinding; now?: number;
}) => Promise<SignInState>;
export declare const completeSignIn: (input: {
  request: Request; state: SignInState; config: SignInConfiguration; binding: SignInBinding;
  consumeChallenge: (stateHash: string, now: number) => boolean | Promise<boolean>;
  fetcher?: SignInFetch; now?: number;
}) => Promise<SignInIdentity>;
export declare const exchangeSignInIdentity: (input: {
  state: SignInState; code: string; config: SignInConfiguration; callbackPath: string; fetcher?: SignInFetch; now?: number;
}) => Promise<string>;
