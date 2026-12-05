export const GITHUB_MCP_PROVIDER: 'github';
export const GITHUB_MCP_BINARY: 'github-mcp-server';
export const GITHUB_MCP_HOMEBREW_FORMULA: 'github-mcp-server';
export const GITHUB_MCP_REPOSITORY: 'https://github.com/github/github-mcp-server';
export const GITHUB_MCP_LICENSE: 'MIT';
export const GITHUB_MCP_PROTOCOL_VERSION: '2025-11-25';
export const GITHUB_MCP_TOKEN_ENV: 'GITHUB_PERSONAL_ACCESS_TOKEN';
export const GITHUB_MCP_MAX_BYTES: 480000;
export const GITHUB_MCP_TOOLSETS: readonly string[];
export const GITHUB_MCP_DEFAULT_TOOLSETS: readonly string[];
export const GITHUB_MCP_PAID_RISK_TOOLSETS: readonly string[];

export const githubMcp: Readonly<{
  provider: 'github';
  binary: string;
  homebrewFormula: string;
  repository: string;
  license: 'MIT';
  transport: 'stdio';
  protocolVersion: '2025-11-25';
  tokenEnv: string;
  defaultReadOnly: true;
  defaultToolsets: readonly string[];
  toolsets: readonly string[];
  paidRiskToolsets: readonly string[];
  costUsd: 0;
}>;

export interface GitHubMcpOptions {
  binary?: string;
  serverName?: string;
  toolsets?: readonly string[];
  tools?: readonly string[];
  excludeTools?: readonly string[];
  readOnly?: boolean;
  lockdownMode?: boolean;
  host?: string;
  tokenEnv?: string;
  contentWindowSize?: number;
  allowCopilotToolsets?: boolean;
}

export interface ValidatedGitHubMcpOptions {
  binary: string;
  serverName: string;
  toolsets: readonly string[];
  tools: readonly string[] | null;
  excludeTools: readonly string[] | null;
  readOnly: boolean;
  lockdownMode: boolean;
  host: string | null;
  tokenEnv: string;
  contentWindowSize: number | null;
  allowCopilotToolsets: boolean;
}

export interface GitHubMcpEffect {
  provider: 'github';
  transport: 'stdio';
  binary: string;
  readOnly: boolean;
  lockdownMode: boolean;
  toolsets: readonly string[];
  host: string | null;
  method: 'tools/list' | 'tools/call';
  tool: string | null;
  argumentsJson: string;
}

export interface GitHubMcpGrant {
  effect: Readonly<GitHubMcpEffect>;
  freeTier: true;
  providerHardCapUsd: 0;
  reservedCalls: 1;
  expiresAt: number;
  token: string;
  writeApproved?: boolean;
}

export interface GitHubMcpBinding extends GitHubMcpOptions {
  reserve(effect: Readonly<GitHubMcpEffect>): GitHubMcpGrant | Promise<GitHubMcpGrant>;
  clientInfo?: { name: string; version: string };
}

export function validateGitHubMcpOptions(options?: GitHubMcpOptions): Readonly<ValidatedGitHubMcpOptions>;
export function buildGitHubMcpStdioArgs(options?: GitHubMcpOptions): readonly string[];
export function githubMcpClientConfig(options?: GitHubMcpOptions): Readonly<{
  provider: 'github';
  transport: 'stdio';
  protocolVersion: '2025-11-25';
  readOnly: boolean;
  lockdownMode: boolean;
  toolsets: readonly string[];
  install: Readonly<{
    manager: 'homebrew';
    formula: string;
    command: readonly string[];
    repository: string;
    license: 'MIT';
  }>;
  mcpServers: Readonly<Record<string, Readonly<{ command: string; args: readonly string[]; env: Readonly<Record<string, string>> }>>>;
}>;

export function buildGitHubMcpWireRequest(frame: {
  id: number | string;
  method: 'initialize' | 'tools/list' | 'tools/call';
  params?: Record<string, unknown>;
}): string;

export function parseGitHubMcpWireReply(line: string, expectedId: number | string): Record<string, unknown> | undefined;

export function createGitHubMcpClient(
  binding: GitHubMcpBinding,
  options?: { spawnImpl?: (...args: unknown[]) => unknown; pathEnv?: string; timeoutMs?: number },
): Readonly<{
  describe(): Readonly<ValidatedGitHubMcpOptions & { args: readonly string[] }>;
  listTools(options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  callTool(request: { tool: string; arguments?: Record<string, unknown> }, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
}>;
