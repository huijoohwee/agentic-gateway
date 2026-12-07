export const LARK_DATABASE_ORIGIN: 'https://open.larksuite.com';
export const LARK_DATABASE_LIMITS: Readonly<{ maxBytes: 480000; maxRequestBytes: 16000; maxRows: 2000; timeoutMs: 30000 }>;
export interface LarkDatabaseReadContract {
  functionId: string;
  functionType: 'sql';
  access: 'read';
  schemaStatus: 'ready';
  agentTool: true;
  inputSchema: Record<string, unknown> | string;
  [key: string]: unknown;
}
export interface LarkDatabaseEffect {
  readonly provider: 'lark';
  readonly sourceId: string;
  readonly siteToken: string;
  readonly environment: 'prod' | 'preview';
  readonly identity: 'user' | 'bot';
  readonly principalId: string;
  readonly functionId: string;
  readonly operation: 'detail' | 'invoke';
  readonly contractDigest: string;
  readonly endpoint: string;
  readonly method: 'GET' | 'POST';
  readonly bodyJson: string | null;
}
export interface LarkDatabaseGrant {
  effect: Readonly<LarkDatabaseEffect>;
  freeTier: true;
  providerHardCapUsd: 0;
  reservedCalls: 1;
  expiresAt: number;
  bearerToken: string;
}
export interface LarkDatabaseBinding {
  sourceId: string;
  siteToken: string;
  environment: 'prod' | 'preview';
  identity: 'user' | 'bot';
  principalId: string;
  functions: ReadonlyArray<{ functionId: string; contractDigest: string }>;
  reserve(effect: Readonly<LarkDatabaseEffect>): LarkDatabaseGrant | Promise<LarkDatabaseGrant>;
}
export interface LarkDatabaseResult {
  readonly provider: 'lark';
  readonly sourceId: string;
  readonly functionId: string;
  readonly fetchedAt: string;
  readonly completeness: 'query-window';
  readonly rowCount: number;
  readonly rows: ReadonlyArray<Readonly<Record<string, unknown>>>;
  readonly logId: string | null;
}
export function digestLarkDatabaseReadContract(contract: LarkDatabaseReadContract): Promise<string>;
export function createLarkDatabaseClient(binding: LarkDatabaseBinding, options?: { fetchImpl?: typeof fetch; timeoutMs?: number }): Readonly<{
  read(request: { functionId: string; params: Record<string, unknown> }, options?: { signal?: AbortSignal }): Promise<LarkDatabaseResult>;
}>;
