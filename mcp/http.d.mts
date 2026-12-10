import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { GatewayMcpServer, GatewayMcpServerOptions } from './server.mjs';

export const MCP_HTTP_PATH: '/mcp';
export const MCP_HTTP_MAX_BYTES: number;
export const MCP_HTTP_DEFAULT_TIMEOUT_MS: number;
export const MCP_HTTP_SECURITY_HEADERS: Readonly<Record<string, string>>;

export interface OriginHostValidationResult {
  ok: boolean;
  status?: number;
  error?: string;
  corsOrigin?: string | null;
}

export interface GatewayMcpHttpHandlerOptions extends GatewayMcpServerOptions {
  maxBytes?: number;
  timeoutMs?: number;
  loopbackOnly?: boolean;
  allowedOrigins?: readonly string[] | null;
  extraHeaders?: Record<string, string>;
  callerAuth?: { type: 'bearer'; token: string } | ((headers: Record<string, string | string[] | undefined>) => boolean | Promise<boolean>) | null;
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

export function createGatewayMcpHttpHandler(
  mcpServer?: GatewayMcpServer,
  options?: GatewayMcpHttpHandlerOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void>;

export function createGatewayMcpHttpServer(
  options?: GatewayMcpHttpServerOptions,
): Promise<GatewayMcpHttpServerHandle>;
