export const PRESET_PUBLISH_POLICY: 'Dev-only until explicit operator approval';

export interface McpPromptArgument {
  readonly name: string;
  readonly description?: string;
  readonly required?: boolean;
}

export interface McpPromptDescriptor {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly arguments: readonly McpPromptArgument[];
}

export const ANALYTICAL_OPEN_DATA_PROMPTS: readonly McpPromptDescriptor[];

export interface McpPromptResult {
  description: string;
  messages: Array<{
    role: 'user';
    content: { type: 'text'; text: string };
  }>;
}

export interface GatewayPromptStoreOptions {
  allowDevPresets?: boolean;
  env?: Record<string, string | undefined>;
  readPackageText?: (relativePath: string) => Promise<string>;
}

export interface GatewayPromptStore {
  readonly allowDevPresets: boolean;
  listPrompts(options?: { signal?: AbortSignal }): Promise<{ prompts: readonly McpPromptDescriptor[] }>;
  getPrompt(
    params: { name: string; arguments?: Record<string, string>; _meta?: Record<string, unknown> },
    options?: { signal?: AbortSignal },
  ): Promise<McpPromptResult>;
  listPresetMetadata(options?: { signal?: AbortSignal }): Promise<{
    allowDevPresets: boolean;
    publishPolicy: string;
    count: number;
    presets: Array<Record<string, unknown>>;
  }>;
}

export function isDevPresetsAllowed(options?: GatewayPromptStoreOptions): boolean;
export function createGatewayPromptStore(options?: GatewayPromptStoreOptions): GatewayPromptStore;
