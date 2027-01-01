import type { MessageChannel } from '../connectors/message-channel.mjs';
import type { OpenDataHttpClient } from '../connectors/open-data-http.mjs';
import type { JsonSchema, ToolAnnotations, ToolCallEnvelope } from './schemas.mjs';
import type { GatewayResourceStore } from './resources.mjs';
import type { GatewayPromptStore } from './prompts.mjs';

export interface McpToolDescriptor {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly outputSchema: JsonSchema;
  readonly annotations: ToolAnnotations;
}

/**
 * Local tables that a host offers for read-only SQL. Each function returns a JSON object and must never change data.
 * Failures carry a `code` and a message fit for the caller.
 */
export interface TableSource {
  list(input: { search?: string }, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  describe(input: { table: string }, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  profile(input: { table: string; columns?: string[] }, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  query(input: { sql: string; maxRows?: number }, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
}

export interface GatewayToolRegistryOptions {
  profile?: string;
  enableTier2?: boolean;
  enableOpenData?: boolean;
  allowDevPresets?: boolean;
  /** Leaves out tools whose required credential is missing from env. */
  omitUnavailableTools?: boolean;
  env?: Record<string, string | undefined>;
  resourceStore?: GatewayResourceStore | null;
  promptStore?: GatewayPromptStore | null;
  hostedMcpBindings?: Array<Record<string, unknown>>;
  hostedMcpGateway?: { callTool(request: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<unknown> };
  /** One or more host GitHub MCP stdio bindings; the first supplies binary, toolsets, token env and $0 reservation. */
  githubMcpBindings?: Array<Record<string, unknown>>;
  /** Pre-built GitHub MCP client (see connectors/github-mcp.mjs createGitHubMcpClient) injected by the host for tests. */
  githubMcpGateway?: { callTool(request: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<unknown> };
  openDataHttpClient?: OpenDataHttpClient | null;
  fetchImpl?: typeof fetch;
  /** Sends WhatsApp replies. Without it, gateway.whatsapp_cloud.send refuses. */
  messageChannel?: Pick<MessageChannel, 'answer'> | null;
  /** Adds the gateway.tables.* tools. HTTP callers must then authenticate. */
  tableSource?: TableSource | null;
  audioAdapter?: {
    transcribeAudio?(input: { baseUrl: string; model: string; file: Blob; signal?: AbortSignal }): Promise<string>;
    synthesizeSpeech?(input: { baseUrl: string; model: string; input: string; voice: string; signal?: AbortSignal }): Promise<Blob>;
  };
}

export interface GatewayToolRegistry {
  readonly profile: string;
  readonly enableTier2: boolean;
  readonly enableOpenData: boolean;
  /** True when the host supplied a table source. */
  readonly servesTables: boolean;
  listTools(): readonly McpToolDescriptor[];
  hasTool(name: string): boolean;
  executeRaw(name: string, rawArgs?: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
  callTool(
    params: { name: string; arguments?: Record<string, unknown>; _meta?: Record<string, unknown> },
    options?: { signal?: AbortSignal; modern?: boolean; serverMeta?: Record<string, unknown> },
  ): Promise<ToolCallEnvelope>;
}

export function createGatewayToolRegistry(options?: GatewayToolRegistryOptions): GatewayToolRegistry;
