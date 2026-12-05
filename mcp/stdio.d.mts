import type { GatewayMcpServer } from './server.mjs';

export const MAX_LINE_BYTES: 262144;
export const MAX_IN_FLIGHT: 8;
export const DEFAULT_TIMEOUT_MS: 30000;

export interface LineFramer {
  push(chunk: string | Uint8Array): void;
  end(): void;
}

export interface StdioConnectionOptions {
  write?: (message: Record<string, unknown>) => void | Promise<void>;
  maxInFlight?: number;
  timeoutMs?: number;
}

export interface StdioConnection {
  receive(message: unknown): void;
  receiveLine(line: string): void;
  readonly era: 'unselected' | 'modern' | 'legacy';
  readonly inFlight: number;
  idle(): Promise<void>;
  close(): Promise<void>;
}

export interface RunStdioOptions extends StdioConnectionOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  maxLineBytes?: number;
}

export function createLineFramer(options: {
  onLine: (line: string) => void;
  onOversize: () => void;
  maxBytes?: number;
}): LineFramer;

export function createStdioConnection(server: GatewayMcpServer, options?: StdioConnectionOptions): StdioConnection;
export function runGatewayMcpStdio(server: GatewayMcpServer, options?: RunStdioOptions): Promise<void>;
