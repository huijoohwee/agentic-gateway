import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { GatewayMcpServer, GatewayMcpServerOptions } from './server.mjs';

export const MCP_HTTP_PATH: '/mcp';
export const MCP_HTTP_MAX_BYTES: number;
export const MCP_HTTP_DEFAULT_TIMEOUT_MS: number;
export const MCP_HTTP_SECURITY_HEADERS: Readonly<Record<string, string>>;

export const MCP_BEARER_TOKEN_ENV: 'AGENTIC_GATEWAY_MCP_BEARER_TOKEN';

export interface OriginHostValidationResult {
  ok: boolean;
  status?: number;
  error?: string;
  corsOrigin?: string | null;
}

export type McpCallerAuth =
  | { type: 'bearer'; token: string }
  | ((headers: Record<string, string | string[] | undefined>) => boolean | Promise<boolean>);

export interface GatewayMcpHttpHandlerOptions extends GatewayMcpServerOptions {
  maxBytes?: number;
  timeoutMs?: number;
  loopbackOnly?: boolean;
  allowedOrigins?: readonly string[] | null;
  extraHeaders?: Record<string, string>;
  callerAuth?: McpCallerAuth | null;
  /** True only when the listening socket is bound to loopback. Defaults to false, which refuses anonymous Tier 2 access. */
  loopbackBind?: boolean;
}

export interface GatewayMcpHttpServerOptions extends GatewayMcpHttpHandlerOptions {
  host?: string;
  port?: number;
  mcpServer?: GatewayMcpServer;
}

export interface GatewayMcpHttpServerHandle {
  readonly server: Server;
  readonly mcpServer: GatewayMcpServer;
  readonly host: string;
  readonly port: number;
  readonly origin: string;
  readonly endpoint: string;
  close(): Promise<void>;
}

export function validateMcpHttpOriginAndHost(
  headers: Record<string, string | string[] | undefined>,
  options?: { loopbackOnly?: boolean; allowedOrigins?: readonly string[] | null },
): OriginHostValidationResult;

export function isLoopbackHost(host: unknown): boolean;

/** Throws `MCP_AUTH_REQUIRED` for anonymous Tier 2 beyond loopback, or `MCP_BEARER_TOKEN_INVALID`. */
export function resolveMcpHttpAccess(
  mcpServer: GatewayMcpServer,
  options?: Pick<GatewayMcpHttpHandlerOptions, 'callerAuth' | 'loopbackBind' | 'env'>,
): { readonly callerAuth: McpCallerAuth | null; readonly requireLoopbackHost: boolean };

export function createGatewayMcpHttpHandler(
  mcpServer?: GatewayMcpServer,
  options?: GatewayMcpHttpHandlerOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void>;

export function createGatewayMcpHttpServer(
  options?: GatewayMcpHttpServerOptions,
): Promise<GatewayMcpHttpServerHandle>;
