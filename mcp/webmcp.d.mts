export interface WebMcpModelContext {
  registerTool(tool: Record<string, unknown>, options?: { signal?: AbortSignal; exposedTo?: unknown }): unknown | Promise<unknown>;
  unregisterTool?(name: string): void;
}

export interface GatewayWebMcpOptions {
  allowDevPresets?: boolean;
  signal?: AbortSignal;
  exposedTo?: unknown;
  rawEnvelope?: boolean;
  env?: Record<string, string | undefined>;
}

export interface GatewayWebMcpRegistration {
  readonly supported: boolean;
  readonly names: readonly string[];
  dispose(): void;
}

export function resolveWebMcpContext(target?: unknown): WebMcpModelContext | null;
export function registerGatewayWebMcp(target?: unknown, options?: GatewayWebMcpOptions): Promise<GatewayWebMcpRegistration>;
