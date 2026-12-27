export const MAX_WIRE_BYTES: 262144;
export const TOOL_NAME_PATTERN: RegExp;

export const RPC_CODES: Readonly<{
  PARSE_ERROR: -32700;
  INVALID_REQUEST: -32600;
  METHOD_NOT_FOUND: -32601;
  INVALID_PARAMS: -32602;
  INTERNAL_ERROR: -32603;
  HEADER_MISMATCH: -32020;
  UNSUPPORTED_PROTOCOL_VERSION: -32022;
  SERVER_OVERLOADED: -31000;
}>;

export interface ToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

export interface JsonSchema {
  readonly type?: string | readonly string[];
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | JsonSchema;
  readonly maxProperties?: number;
  readonly items?: JsonSchema;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly uniqueItems?: boolean;
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly anyOf?: readonly JsonSchema[];
  readonly oneOf?: readonly JsonSchema[];
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  readonly allowControlChars?: boolean;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly description?: string;
}

export interface ToolCallEnvelope {
  resultType?: 'complete';
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
  isError: boolean;
  _meta?: Record<string, unknown>;
}

export function deepFreeze<T>(value: T): Readonly<T>;
export const EMPTY_OBJECT_SCHEMA: JsonSchema;
export const STRUCTURED_OUTPUT_SCHEMA: JsonSchema;
export function createToolAnnotations(options?: Partial<ToolAnnotations>): ToolAnnotations;
export const TIER1_ANNOTATIONS: ToolAnnotations;
export const TIER2_READ_ANNOTATIONS: ToolAnnotations;
export function utf8Bytes(text: string): number;
export function isPlainObject(value: unknown): value is Record<string, unknown>;
export function isValidRequestId(value: unknown): value is string | number;

export class RpcError extends Error {
  readonly code: number;
  readonly data?: unknown;
  constructor(code: number, message: string, data?: unknown);
}

export function parseError(message?: string, data?: unknown): RpcError;
export function invalidRequest(message?: string, data?: unknown): RpcError;
export function methodNotFound(message?: string, data?: unknown): RpcError;
export function invalidParams(message?: string, data?: unknown): RpcError;
export function unsupportedProtocolVersion(requested: unknown, supported: Iterable<string>): RpcError;
export function normalizeMcpToolName(rawId: string): string;
export function validateJsonSchema<T = unknown>(schema: JsonSchema, value: T, path?: string): T;
export function enforceWireCap(serialized: string, label?: string): string;
export function isAbortError(error: unknown): boolean;
export function normalizeDomainFailure(error: unknown): { ok: false; code: string; message: string };
export function formatToolResult(
  payload: Record<string, unknown>,
  options?: { modern?: boolean; serverMeta?: Record<string, unknown> },
): ToolCallEnvelope;
export function formatToolError(
  error: unknown,
  options?: { modern?: boolean; serverMeta?: Record<string, unknown> },
): ToolCallEnvelope;
export function formatRpcSuccess(id: string | number, result: unknown): { jsonrpc: '2.0'; id: string | number; result: unknown };
export function formatRpcError(
  id: unknown,
  error: unknown,
): { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string; data?: unknown } };
