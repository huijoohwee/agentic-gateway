export interface McpResourceDescriptor {
  readonly uri: string;
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly mimeType: string;
}

export interface McpResourceTemplateDescriptor {
  readonly uriTemplate: string;
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly mimeType: string;
}

export interface McpResourceContent {
  readonly uri: string;
  readonly mimeType: string;
  readonly text?: string;
  readonly blob?: string;
}

export interface GatewayResourceStoreOptions {
  ownersDir?: string | null;
  env?: Record<string, string | undefined>;
  readPackageText?: (relativePath: string) => Promise<string>;
  readDiskBytes?: (absolutePath: string) => Promise<Uint8Array | Buffer>;
}

export interface GatewayResourceStore {
  listResources(options?: { signal?: AbortSignal }): { resources: readonly McpResourceDescriptor[] };
  listResourceTemplates(options?: { signal?: AbortSignal }): { resourceTemplates: readonly McpResourceTemplateDescriptor[] };
  readResource(
    params: { uri: string; _meta?: Record<string, unknown> },
    options?: { signal?: AbortSignal },
  ): Promise<{ contents: McpResourceContent[] }>;
  resolveEntryBody(idOrAlias: string, signal?: AbortSignal): Promise<{ contents: McpResourceContent[] }>;
  readonly ownersDir: string | null;
}

export const GATEWAY_RESOURCES: readonly McpResourceDescriptor[];
export const GATEWAY_RESOURCE_TEMPLATES: readonly McpResourceTemplateDescriptor[];
export function createGatewayResourceStore(options?: GatewayResourceStoreOptions): GatewayResourceStore;
