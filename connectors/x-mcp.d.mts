export type XMcpTool =
  | 'search_posts_all'
  | 'get_posts_by_id'
  | 'get_users_by_username'
  | 'get_users_posts'
  | 'get_posts_counts_recent'
  | 'get_trends_by_woeid';

export interface XMcpArguments {
  search_posts_all: { query: string; start_time?: string; max_results?: number; pagination_token?: string };
  get_posts_by_id: { id: string };
  get_users_by_username: { username: string };
  get_users_posts: { id: string; start_time?: string; max_results?: number; pagination_token?: string };
  get_posts_counts_recent: { query: string; granularity?: 'minute' | 'hour' | 'day' };
  get_trends_by_woeid: { woeid: number; max_trends?: number };
}

export type XMcpAdmitted = Readonly<Record<string, string | number | readonly string[]>>;

export const xMcp: Readonly<{
  provider: 'x-mcp';
  endpoint: 'https://api.x.com/mcp?read_only=true';
  protocolVersion: '2025-06-18';
  readOnly: true;
  scopes: readonly ['tweet.read', 'users.read', 'offline.access'];
  tools: readonly XMcpTool[];
  arguments: Readonly<Record<XMcpTool, Readonly<{ required: readonly string[]; optional: readonly string[] }>>>;
  pricing: Readonly<{
    source: string;
    asOf: string;
    usd: Readonly<{ postRead: number; userRead: number; recentCount: number; trends: number }>;
  }>;
}>;

export function admitXMcpTool<T extends XMcpTool>(tool: T, args: XMcpArguments[T]): XMcpAdmitted;

export function buildXMcpRequest<T extends XMcpTool>(input: { tool: T; arguments: XMcpArguments[T] }): Readonly<{
  networkDispatched: false;
  request: Readonly<{
    method: 'POST';
    url: string;
    headers: Readonly<Record<string, string>>;
    body: Readonly<{ jsonrpc: '2.0'; method: 'tools/call'; params: Readonly<{ name: T; arguments: XMcpAdmitted }> }>;
  }>;
  estimate: Readonly<{ maxUsd: number; basis: 'published-price'; asOf: string; authority: false }>;
}>;

export function xMcpClientConfig(options?: { serverName?: string }): Readonly<{
  mcpServers: Readonly<Record<string, Readonly<{
    url: string;
    auth: Readonly<{ CLIENT_ID: '${env:X_MCP_CLIENT_ID}'; scopes: readonly string[] }>;
  }>>>;
}>;

export function xPostIntent(input: { text: string; url?: string; hashtags?: readonly string[] }): Readonly<{
  url: string;
  requiresUserAction: true;
  networkDispatched: false;
  costUsd: 0;
}>;
