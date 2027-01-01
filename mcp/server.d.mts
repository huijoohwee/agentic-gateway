import type { GatewayPromptStore, GatewayPromptStoreOptions, McpPromptDescriptor } from './prompts.mjs';
import type { GatewayResourceStore, GatewayResourceStoreOptions, McpResourceDescriptor, McpResourceTemplateDescriptor } from './resources.mjs';
import type { GatewayToolRegistry, GatewayToolRegistryOptions, McpToolDescriptor } from './tools.mjs';

export const MODERN_PROTOCOL_VERSION: '2026-07-28';
export const LEGACY_PROTOCOL_VERSION: '2025-11-25';
export const SUPPORTED_PROTOCOL_VERSIONS: readonly ['2026-07-28', '2025-11-25'];
export const DEFAULT_SERVER_INFO: Readonly<{ name: string; version: string }>;
export const DEFAULT_INSTRUCTIONS: string;

export interface GatewayMcpServerOptions
  extends GatewayResourceStoreOptions,
    GatewayPromptStoreOptions,
    GatewayToolRegistryOptions {
  serverInfo?: { name: string; version: string };
  instructions?: string;
  toolRegistry?: GatewayToolRegistry;
  packagedSkills?: {
    manifest: { text: string; digest: string };
    read(path: string, size: number): Promise<Uint8Array>;
  };
}

export interface HandleRequestOptions {
  era?: 'modern' | 'legacy';
  allowInitialize?: boolean;
  legacyReady?: boolean;
  onInternalError?: (error: unknown) => void;
  signal?: AbortSignal;
}

export interface GatewayMcpServer {
  readonly serverInfo: Readonly<{ name: string; version: string }>;
  readonly serverMeta: Readonly<Record<string, unknown>>;
  readonly capabilities: Readonly<{ tools: Record<string, never>; resources: Record<string, never>; prompts: Record<string, never> }>;
  readonly resourceStore: GatewayResourceStore;
  readonly promptStore: GatewayPromptStore;
  readonly toolRegistry: GatewayToolRegistry;
  handleRequest(message: unknown, options?: HandleRequestOptions): Promise<Record<string, unknown> | null>;
  listTools(): readonly McpToolDescriptor[];
  listResources(options?: { signal?: AbortSignal }): { resources: readonly McpResourceDescriptor[] };
  listResourceTemplates(options?: { signal?: AbortSignal }): { resourceTemplates: readonly McpResourceTemplateDescriptor[] };
  listPrompts(options?: { signal?: AbortSignal }): Promise<{ prompts: readonly McpPromptDescriptor[] }>;
  callTool(name: string, args?: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>;
}

export function validateModernMeta(params: unknown): void;
export function hasModernMetadata(message: unknown): boolean;
export function hasValidModernMetadata(message: unknown): boolean;
export function createGatewayMcpServer(options?: GatewayMcpServerOptions): GatewayMcpServer;
