import type { OpenDataHttpClient } from '../connectors/open-data-http.mjs';
import type { JsonSchema, ToolAnnotations } from './schemas.mjs';

export interface OpenDataToolSpec {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: ToolAnnotations;
  handler: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<Record<string, unknown>>;
}

export interface OpenDataTier2Context {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  openDataHttpClient?: OpenDataHttpClient | null;
}

export function buildOpenDataTier1Specs(): OpenDataToolSpec[];
export function buildOpenDataTier2Specs(ctx: OpenDataTier2Context): OpenDataToolSpec[];
