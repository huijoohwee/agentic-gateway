export interface CapabilityManifest {
  id: string;
  major: 1;
  owner: string;
  revision: string;
  schemaDigest: string;
  operation: string;
  input: string;
  output: string;
  fidelity: string;
  mode: string;
  locality: 'device';
  routes: readonly string[];
  features: readonly string[];
  losses: readonly string[];
  requirements?: Readonly<Record<string, readonly string[]>>;
}

export interface RouteBinding<TInput = unknown, TGrant = unknown, TResult = unknown> {
  revision: string;
  schemaDigest: string;
  offline: boolean;
  costUsd: number;
  invoke(nativeRequest: TInput, grant: TGrant, options?: { signal?: AbortSignal }): TResult | Promise<TResult>;
}

export interface ResolverEntry {
  manifest: CapabilityManifest;
  bindings: Readonly<Record<string, RouteBinding | undefined>>;
}

export interface CapabilityResolveRequest {
  id: string;
  major: number;
  owner: string;
  revision: string;
  schemaDigest: string;
  route: string;
  required: readonly string[];
  acceptedLosses: readonly string[];
}

export interface DiscoveredRouteAvailability {
  route: string;
  available: boolean;
  missing: string[];
}

export interface DiscoveredCapability {
  manifest: Readonly<CapabilityManifest>;
  configuredRoutes: string[];
  routes?: DiscoveredRouteAvailability[];
}

export type InvocationOutcome<TResult = unknown> =
  | { ok: false; reason: string }
  | { ok: true; capability: string; revision: string; losses: readonly string[]; native: TResult };

export function validateManifest(manifest: CapabilityManifest): Readonly<CapabilityManifest>;

export function createResolver(entries: readonly ResolverEntry[]): {
  discover(hostFacts?: Iterable<string>, options?: { route?: string }): DiscoveredCapability[];
  invoke<TInput = unknown, TGrant = unknown, TResult = unknown>(
    request: CapabilityResolveRequest,
    nativeRequest?: TInput,
    grant?: TGrant,
    options?: { signal?: AbortSignal },
  ): Promise<InvocationOutcome<TResult>>;
};
