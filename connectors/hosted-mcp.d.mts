export type HostedMcpProvider = 'cloudflare' | 'supabase' | 'google-maps';

export interface HostedMcpEffect {
  provider: HostedMcpProvider;
  scope: string;
  endpoint: string;
  tool: string;
  skuTier?: 'free_ids_only' | 'essentials' | 'pro';
  argumentsJson: string;
}

export interface HostedMcpGrant {
  effect: Readonly<HostedMcpEffect>;
  freeTier: true;
  providerHardCapUsd: 0;
  reservedCalls: 1;
  expiresAt: number;
  bearerToken?: string;
  apiKey?: string;
  oauthScope?: string;
  userProject?: string;
  allowProSku?: boolean;
}

export type HostedMcpReserve = (effect: Readonly<HostedMcpEffect>) => HostedMcpGrant | Promise<HostedMcpGrant>;

export type HostedMcpBinding =
  | { provider: 'cloudflare'; accountId: string; reserve: HostedMcpReserve }
  | { provider: 'supabase'; projectRef: string; reserve: HostedMcpReserve }
  | {
      provider: 'google-maps';
      projectId?: string;
      userProject?: string;
      allowProSku?: boolean;
      authMode?: 'api-key' | 'oauth-bearer';
      reserve: HostedMcpReserve;
    };

export interface HostedMcpCallRequest {
  provider?: HostedMcpProvider;
  projectRef?: string;
  projectId?: string;
  tool: string;
  arguments?: Record<string, unknown>;
}

export type HostedMcpToolResult =
  | { resultType?: 'complete'; content: unknown[]; isError?: boolean; [key: string]: unknown }
  | { resultType: 'input_required'; inputRequests: Record<string, unknown>; [key: string]: unknown };

export interface HostedMcpOptions {
  fetchImpl?: typeof fetch;
}

export interface HostedMcpGateway {
  callTool(request: HostedMcpCallRequest, options?: { signal?: AbortSignal }): Promise<HostedMcpToolResult>;
}

export function createHostedMcpGateway(
  bindings: readonly HostedMcpBinding[],
  options?: HostedMcpOptions,
): Readonly<HostedMcpGateway>;
