export interface WebMcpModelContext {
  registerTool(tool: Record<string, unknown>, options?: Record<string, unknown>): unknown | Promise<unknown>;
  unregisterTool?(name: string): void;
}

export interface WebMcpRegistrationOptions {
  profile?: string;
  allowDevPresets?: boolean;
  env?: Record<string, string | undefined>;
  signal?: AbortSignal;
  exposedTo?: unknown;
  rawEnvelope?: boolean;
}

export interface WebMcpRegistrationHandle {
  readonly supported: boolean;
  readonly names: readonly string[];
  dispose(): void;
}

export function resolveWebMcpContext(target?: unknown): WebMcpModelContext | null;
export function registerGatewayWebMcp(
  target?: unknown,
  options?: WebMcpRegistrationOptions,
): Promise<WebMcpRegistrationHandle>;
