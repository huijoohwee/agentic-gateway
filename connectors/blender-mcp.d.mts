export type BlenderMcpRoute = 'docs-offline' | 'stdio-cli' | 'live-addon';
export type BlenderMcpTier = 0 | 1 | 2 | 3;

export type BlenderMcpToolName =
  | 'get_python_api_docs'
  | 'search_api_docs'
  | 'search_manual_docs'
  | 'get_blendfile_summary_datablocks'
  | 'get_blendfile_summary_missing_files'
  | 'get_blendfile_summary_of_linked_libraries'
  | 'get_blendfile_summary_path_info'
  | 'get_blendfile_summary_usage_guess'
  | 'get_objects_summary'
  | 'get_object_detail_summary'
  | 'get_blendfile_summary_datablocks_for_cli'
  | 'get_blendfile_summary_missing_files_for_cli'
  | 'get_blendfile_summary_of_linked_libraries_for_cli'
  | 'get_blendfile_summary_path_info_for_cli'
  | 'get_blendfile_summary_usage_guess_for_cli'
  | 'get_screenshot_of_area_as_image'
  | 'get_screenshot_of_window_as_image'
  | 'get_screenshot_of_window_as_json'
  | 'render_viewport_to_path'
  | 'render_thumbnail_to_path'
  | 'jump_to_tab_by_name'
  | 'jump_to_tab_by_space_type'
  | 'jump_to_view3d_object_by_name'
  | 'jump_to_view3d_object_data_by_name'
  | 'execute_blender_code'
  | 'execute_blender_code_for_cli';

export type BlenderErrorCode =
  | 'BLENDER_UNKNOWN_TOOL'
  | 'BLENDER_ROUTE_MISMATCH'
  | 'BLENDER_HTTP_TRANSPORT_FORBIDDEN'
  | 'BLENDER_INVALID_INPUT'
  | 'BLENDER_INVALID_PATH'
  | 'BLENDER_INVALID_CODE'
  | 'BLENDER_SCOPE_CONFLICT'
  | 'BLENDER_WRITE_CONFIRMATION_REQUIRED'
  | 'BLENDER_HITL_APPROVAL_REQUIRED'
  | 'BLENDER_APPROVAL_DIGEST_MISMATCH'
  | 'BLENDER_GRANT_INVALID'
  | 'BLENDER_GRANT_EXPIRED'
  | 'BLENDER_BUDGET_EXCEEDED'
  | 'BLENDER_INVALID_SNAPSHOT'
  | 'BLENDER_UNREACHABLE'
  | 'BLENDER_ONLINE_ACCESS_DISABLED'
  | 'BLENDER_HEADLESS_UNSUPPORTED'
  | 'BLENDER_EXEC_ERROR'
  | 'BLENDER_TIMEOUT_DESYNC'
  | 'BLENDER_INSTANCE_BUSY'
  | 'BLENDER_RESPONSE_TOO_LARGE'
  | 'BLENDER_PROTOCOL_ERROR';

export interface BlenderMcpLimits {
  readonly jsonBytes: 524288;
  readonly imageBytes: 2097152;
  readonly maxCodeBytes: 65536;
  readonly maxDeferredTimeoutMs: 3600000;
  readonly maxSnapshotDepth: 32;
  readonly maxSnapshotNodes: 10000;
}

export interface BlenderMcpGlbBudgets {
  readonly maxBytes: number;
  readonly maxTriangles: number;
  readonly maxNodes: number;
  readonly maxLights: number;
  readonly maxAnimations: number;
  readonly maxImages: number;
  readonly maxImageBytes: number;
  readonly maxImageDimension: number;
}

export interface BlenderMcpProfileManifest {
  readonly id: 'creative/blender-mcp';
  readonly major: 1;
  readonly owner: 'agentic-gateway';
  readonly operation: 'author';
  readonly input: string;
  readonly output: string;
  readonly mode: 'local';
  readonly fidelity: 'declared-subset';
  readonly locality: 'device';
  readonly features: readonly string[];
  readonly losses: readonly string[];
  readonly routes: readonly BlenderMcpRoute[];
  readonly requirements: Readonly<Record<BlenderMcpRoute, readonly string[]>>;
  readonly schemaDigest: string;
  readonly revision: string;
}

export interface BlenderMcpToolSpec {
  readonly tool: BlenderMcpToolName;
  readonly tier: BlenderMcpTier;
  readonly route: BlenderMcpRoute;
  readonly readOnly: boolean;
  readonly writesDisk: boolean;
  readonly guiOnly: boolean;
  readonly requiresHitlApproval: boolean;
  readonly defaultTimeoutMs: number;
  readonly maxResponseBytes: number;
  readonly upstreamHintOverride?: string;
}

export interface BlenderToolEffectRequest {
  tool: string;
  arguments?: Record<string, unknown>;
  route?: BlenderMcpRoute;
  transport?: string;
  instanceId?: string | null;
  blendFile?: string | null;
  timeoutMs?: number;
}

export interface BlenderToolEffect {
  readonly schema: 'gateway/blender-mcp-effect/v1';
  readonly provider: 'blender-mcp';
  readonly transport: 'stdio';
  readonly route: BlenderMcpRoute;
  readonly tool: BlenderMcpToolName;
  readonly tier: BlenderMcpTier;
  readonly readOnly: boolean;
  readonly writesDisk: boolean;
  readonly guiOnly: boolean;
  readonly requiresHitlApproval: boolean;
  readonly scope: Readonly<{
    instanceId: string | null;
    blendFile: string | null;
  }>;
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  readonly argumentsJson: string;
  readonly argumentsSha256: string;
  readonly codeSha256: string | null;
}

export interface BlenderHitlApproval {
  approved: true;
  singleUse: true;
  approvalId: string;
  approver: string;
  codeSha256: string;
  argumentsSha256: string;
  expiresAt: number;
}

export interface BlenderHostGrant {
  effect: BlenderToolEffect;
  costUsd: 0;
  offline: true;
  reservedCalls: 1;
  expiresAt: number;
  writeConfirmed?: boolean;
  hitlApproval?: BlenderHitlApproval;
}

export interface VerifiedBlenderHostGrant {
  readonly ok: true;
  readonly effect: BlenderToolEffect;
  readonly remainingMs: number;
  readonly effectiveTimeoutMs: number;
}

export interface BlenderGlbExportOptions {
  outputBasename: string;
  selectionOnly?: boolean;
  applyModifiers?: boolean;
  includeAnimations?: boolean;
  budgets?: Partial<BlenderMcpGlbBudgets>;
}

export interface BlenderGlbExportTemplate {
  readonly schema: 'gateway/blender-glb-export/v1';
  readonly templateId: 'blender-glb-export/v1';
  readonly outputBasename: string;
  readonly selectionOnly: boolean;
  readonly applyModifiers: boolean;
  readonly includeAnimations: boolean;
  readonly budgets: Readonly<BlenderMcpGlbBudgets>;
  readonly code: string;
  readonly codeSha256: string;
}

export interface NormalizedBlenderError {
  readonly code: BlenderErrorCode;
  readonly retryable: false;
  readonly stage: string;
  readonly detail: string;
}

export interface BlenderSnapshotOptions {
  expectedBasename?: string;
}

export interface BlenderSnapshot {
  readonly schema: 'gateway/blender-snapshot/v1';
  readonly tool: BlenderMcpToolName | 'blender-glb-export/v1';
  readonly data: Readonly<Record<string, unknown>>;
}

export const BLENDER_MCP_LIMITS: Readonly<BlenderMcpLimits>;
export const BLENDER_MCP_GLB_BUDGETS: Readonly<BlenderMcpGlbBudgets>;
export const BLENDER_MCP_DEFAULT_IPC: Readonly<{
  host: '127.0.0.1';
  port: 9876;
  supportedTransports: readonly ['stdio'];
  forbiddenTransports: readonly ['http'];
}>;
export const BLENDER_MCP_REFERENCE_IMPL: Readonly<{
  project: 'blender-mcp';
  minBlenderVersion: '5.1.0';
  mcpServerVersion: '1.0.2';
  addonVersion: '1.0.0';
  license: 'GPL-3.0-or-later';
}>;
export const blenderMcpProfile: Readonly<BlenderMcpProfileManifest>;
export const blenderErrorCodes: Readonly<Record<BlenderErrorCode, BlenderErrorCode>>;
export const blenderMcpTools: Readonly<Record<BlenderMcpToolName, Readonly<BlenderMcpToolSpec>>>;

export function classifyBlenderTool(tool: string): Readonly<BlenderMcpToolSpec>;
export function buildBlenderToolEffect(request: BlenderToolEffectRequest): Promise<Readonly<BlenderToolEffect>>;
export function verifyBlenderHostGrant(
  effect: BlenderToolEffect,
  grant: BlenderHostGrant,
  nowMs?: number,
): Readonly<VerifiedBlenderHostGrant>;
export function buildBlenderGlbExportTemplate(
  options: BlenderGlbExportOptions,
): Promise<Readonly<BlenderGlbExportTemplate>>;
export function normalizeBlenderError(input: unknown): Readonly<NormalizedBlenderError>;
export function projectBlenderSnapshot(
  tool: string,
  payload: Record<string, unknown>,
  options?: BlenderSnapshotOptions,
): Readonly<BlenderSnapshot>;
