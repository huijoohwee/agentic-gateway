export const READONLY_MCP_LIMITS: Readonly<{
  maxBytes: 480000;
  maxRequestBytes: 16000;
  maxRequests: 24;
  timeoutMs: 30000;
}>;

export type ReadonlyMcpProvider = 'notion' | 'airtable';
export type ReadonlyMcpProtocolVersion = '2026-07-28' | '2025-06-18';
export type ReadonlyMcpJson = null | boolean | number | string | ReadonlyMcpJson[] | { [key: string]: ReadonlyMcpJson };

export interface ReadonlyMcpEffect {
  readonly provider: ReadonlyMcpProvider;
  readonly sourceId: string;
  readonly principalId: string;
  readonly endpoint: 'https://mcp.notion.com/mcp' | 'https://mcp.airtable.com/mcp';
  readonly method: 'POST';
  readonly protocolVersion: ReadonlyMcpProtocolVersion;
  readonly rpcMethod: 'initialize' | 'notifications/initialized' | 'tools/call';
  readonly tool: string | null;
  /** Exact serialized request, including the RPC id and admitted arguments. */
  readonly bodyJson: string;
}

export interface ReadonlyMcpGrant {
  effect: Readonly<ReadonlyMcpEffect>;
  freeTier: true;
  providerHardCapUsd: 0;
  reservedCalls: 1;
  expiresAt: number;
  bearerToken: string;
}

export type ReadonlyMcpReserve = (effect: Readonly<ReadonlyMcpEffect>) => ReadonlyMcpGrant | Promise<ReadonlyMcpGrant>;

/** Internal trusted adapter binding. The host must atomically reserve each exact effect. */
export type ReadonlyMcpBinding = {
  sourceId: string;
  principalId: string;
  reserve: ReadonlyMcpReserve;
  /** Compile-time read-only allowlist owned by the provider wrapper; copied at construction. */
  tools: readonly string[];
  protocolVersion: ReadonlyMcpProtocolVersion;
} & (
  | { provider: 'notion'; endpoint: 'https://mcp.notion.com/mcp' }
  | { provider: 'airtable'; endpoint: 'https://mcp.airtable.com/mcp' }
);

export interface ReadonlyMcpToolResult {
  resultType?: 'complete';
  isError?: false;
  content: Array<{ type: 'text' | 'image' | 'audio' | 'resource_link' | 'resource'; [key: string]: ReadonlyMcpJson }>;
  structuredContent?: { [key: string]: ReadonlyMcpJson };
  [key: string]: unknown;
}

export type ReadonlyMcpCallTool = (tool: string, args: { [key: string]: ReadonlyMcpJson }) => Promise<ReadonlyMcpToolResult>;
export interface ReadonlyMcpSession {
  /** Fresh isolated budget and deadline; concurrent runs and retained calls after closure are denied. */
  run<T>(operation: (callTool: ReadonlyMcpCallTool) => T | Promise<T>, options?: { signal?: AbortSignal }): Promise<T>;
}

export function createReadonlyMcpSession(
  binding: ReadonlyMcpBinding,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Readonly<ReadonlyMcpSession>;
