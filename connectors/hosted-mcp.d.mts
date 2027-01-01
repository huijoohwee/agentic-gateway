export type HostedMcpProvider = 'cloudflare' | 'google-maps' | 'byteplus-supabase' | 'tiktok-ads' | 'tiktok-adlib' | 'tiktok-asset' | 'self-hosted-mcp';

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
  /** Mandatory on Cloudflare grants, measured after all concurrent reservations. */
  quotaDenied?: true;
  remainingAfterReservation?: number;
  expiresAt: number;
  bearerToken?: string;
  appId?: string;
  appSecret?: string;
  apiKey?: string;
  oauthScope?: string;
  userProject?: string;
  allowProSku?: boolean;
}

export type HostedMcpReserve = (effect: Readonly<HostedMcpEffect>) => HostedMcpGrant | Promise<HostedMcpGrant>;

export type HostedMcpBinding =
  | { provider: 'cloudflare'; accountId: string; reserve: HostedMcpReserve }
  | { provider: 'byteplus-supabase'; region: string; workspace_id: string; branch_id: string; reserve: HostedMcpReserve }
  | { provider: 'tiktok-ads'; advertiserId: string; reserve: HostedMcpReserve }
  | { provider: 'tiktok-adlib'; reserve: HostedMcpReserve }
  | { provider: 'tiktok-asset'; advertiserId: string; reserve: HostedMcpReserve }
  | { provider: 'self-hosted-mcp'; endpoint: string; tools: readonly string[]; readOnly: true; reserve: HostedMcpReserve }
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

export function isDedicatedMcpHost(endpoint: string): boolean;
