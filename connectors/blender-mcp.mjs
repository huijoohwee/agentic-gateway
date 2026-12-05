// Pure, zero-dependency, browser+Node portable contract for local 3D authoring MCP
// integration (Refined Option B, continuity_id: BLENDER-MCP-INTEGRATION-001@0.1.0).
// Performs zero process spawning, zero network or disk I/O, and holds no credentials;
// the product host owns stdio execution, HITL approval signing, staging, and retention.
import { sha256Text } from '../presets.mjs';

const ENCODER = new TextEncoder();
const INSTANCE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const OUTPUT_IMAGE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(png|jpg|jpeg|exr|webp)$/i;
const OUTPUT_GLB = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.glb$/;
const HEX64 = /^[a-f0-9]{64}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const BLENDER_TEMP_SUBDIR = /(?:^|[/\\])blender_mcp[/\\]([^/\\]+)$/;
const FORBIDDEN_TRANSPORTS = new Set(['http', 'https', 'sse', 'streamable-http']);

function deepFreeze(value) {
  if (!value || typeof value !== 'object') return value;
  if (!Object.isFrozen(value)) Object.freeze(value);
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return value;
}

export const BLENDER_MCP_LIMITS = deepFreeze({
  jsonBytes: 524_288, imageBytes: 2_097_152, maxCodeBytes: 65_536,
  maxDeferredTimeoutMs: 3_600_000, maxSnapshotDepth: 32, maxSnapshotNodes: 10_000,
});

export const BLENDER_MCP_GLB_BUDGETS = deepFreeze({
  maxBytes: 15_728_640, maxTriangles: 250_000, maxNodes: 1500, maxLights: 4,
  maxAnimations: 32, maxImages: 16, maxImageBytes: 4_194_304, maxImageDimension: 4096,
});

export const BLENDER_MCP_DEFAULT_IPC = deepFreeze({
  host: '127.0.0.1', port: 9876, supportedTransports: ['stdio'], forbiddenTransports: ['http'],
});

export const BLENDER_MCP_REFERENCE_IMPL = deepFreeze({
  project: 'blender-mcp', minBlenderVersion: '5.1.0', mcpServerVersion: '1.0.2',
  addonVersion: '1.0.0', license: 'GPL-3.0-or-later',
});

// Standalone capability manifest ready for validateManifest() and Stage 1B profiles.json
// registration. Stage 1B replaces the 40-hex placeholder revision with the Git blob SHA-1
// of connectors/blender-mcp.mjs when inserting into connectors/profiles.json.
export const blenderMcpProfile = deepFreeze({
  id: 'creative/blender-mcp',
  major: 1,
  owner: 'agentic-gateway',
  operation: 'author',
  input: 'local 3D authoring tool request, scene selector, or bounded GLB export parameters',
  output: 'classified tool effect, bounded GLB export script, or projected scene/render JSON',
  mode: 'local',
  fidelity: 'declared-subset',
  locality: 'device',
  features: [
    'tool-tier-classification', 'frozen-effect-digest', 'bounded-gltf-export-template',
    'scene-snapshot-projection', 'error-normalization',
  ],
  losses: [
    'connector does not spawn processes, open sockets, touch disk, or hold credentials',
    'upstream Python execution has no OS-level sandbox and requires host-verified single-use HITL approval',
    'live scene mutations have no per-call undo checkpoint or automatic rollback',
    'screenshots and deferred renders are unavailable in headless background CLI mode',
    'no push notifications, streaming progress, or cancellation propagation to the 3D host',
    '3D exports are scripted via bounded template and retrieved out-of-band by the host',
  ],
  routes: ['docs-offline', 'stdio-cli', 'live-addon'],
  requirements: {
    'docs-offline': ['blender-mcp-stdio-runtime'],
    'stdio-cli': ['blender-mcp-stdio-runtime', 'blender-5.1-plus', 'blender-cli-path', 'workspace-blend-allowlist'],
    'live-addon': ['blender-mcp-stdio-runtime', 'blender-5.1-plus', 'blender-online-mode', 'loopback-9876', 'tempdir-artifact-allowlist'],
  },
  schemaDigest: '9df5727409c9aeb1204e72cca5027eff60775935a93f678862702a17b4a9be10',
  revision: '0000000000000000000000000000000000000000',
});

const ERROR_CODE_NAMES = [
  'BLENDER_UNKNOWN_TOOL', 'BLENDER_ROUTE_MISMATCH', 'BLENDER_HTTP_TRANSPORT_FORBIDDEN',
  'BLENDER_INVALID_INPUT', 'BLENDER_INVALID_PATH', 'BLENDER_INVALID_CODE', 'BLENDER_SCOPE_CONFLICT',
  'BLENDER_WRITE_CONFIRMATION_REQUIRED', 'BLENDER_HITL_APPROVAL_REQUIRED',
  'BLENDER_APPROVAL_DIGEST_MISMATCH', 'BLENDER_GRANT_INVALID', 'BLENDER_GRANT_EXPIRED',
  'BLENDER_BUDGET_EXCEEDED', 'BLENDER_INVALID_SNAPSHOT', 'BLENDER_UNREACHABLE',
  'BLENDER_ONLINE_ACCESS_DISABLED', 'BLENDER_HEADLESS_UNSUPPORTED', 'BLENDER_EXEC_ERROR',
  'BLENDER_TIMEOUT_DESYNC', 'BLENDER_INSTANCE_BUSY', 'BLENDER_RESPONSE_TOO_LARGE',
  'BLENDER_PROTOCOL_ERROR',
];
export const blenderErrorCodes = deepFreeze(Object.fromEntries(ERROR_CODE_NAMES.map(code => [code, code])));

function toolSpec(tool, tier, route, opts) {
  return [tool, {
    tool, tier, route, readOnly: opts.readOnly, writesDisk: opts.writesDisk, guiOnly: opts.guiOnly,
    requiresHitlApproval: opts.requiresHitlApproval, defaultTimeoutMs: opts.defaultTimeoutMs,
    maxResponseBytes: opts.maxResponseBytes ?? BLENDER_MCP_LIMITS.jsonBytes,
    ...(opts.upstreamHintOverride ? { upstreamHintOverride: opts.upstreamHintOverride } : {}),
  }];
}

const T0 = { readOnly: true, writesDisk: false, guiOnly: false, requiresHitlApproval: false, defaultTimeoutMs: 10_000 };
const T1_LIVE = { readOnly: true, writesDisk: false, guiOnly: false, requiresHitlApproval: false, defaultTimeoutMs: 30_000 };
const T1_CLI = { readOnly: true, writesDisk: false, guiOnly: false, requiresHitlApproval: false, defaultTimeoutMs: 120_000 };
const T1_IMG = {
  readOnly: true, writesDisk: false, guiOnly: true, requiresHitlApproval: false,
  defaultTimeoutMs: 30_000, maxResponseBytes: BLENDER_MCP_LIMITS.imageBytes,
};
const T1_WIN = { readOnly: true, writesDisk: false, guiOnly: true, requiresHitlApproval: false, defaultTimeoutMs: 30_000 };
const T2_RENDER = { readOnly: false, writesDisk: true, guiOnly: false, requiresHitlApproval: false, defaultTimeoutMs: 360_000 };
const T2_NAV = { readOnly: false, writesDisk: false, guiOnly: true, requiresHitlApproval: false, defaultTimeoutMs: 30_000 };
const T3_LIVE = { readOnly: false, writesDisk: true, guiOnly: false, requiresHitlApproval: true, defaultTimeoutMs: 300_000 };
const T3_CLI = { readOnly: false, writesDisk: true, guiOnly: false, requiresHitlApproval: true, defaultTimeoutMs: 120_000 };

// Static 26-tool classification table for blender-mcp v1.0.2.
export const blenderMcpTools = deepFreeze(Object.fromEntries([
  toolSpec('get_python_api_docs', 0, 'docs-offline', T0),
  toolSpec('search_api_docs', 0, 'docs-offline', T0),
  toolSpec('search_manual_docs', 0, 'docs-offline', T0),
  toolSpec('get_blendfile_summary_datablocks', 1, 'live-addon', T1_LIVE),
  toolSpec('get_blendfile_summary_missing_files', 1, 'live-addon', T1_LIVE),
  toolSpec('get_blendfile_summary_of_linked_libraries', 1, 'live-addon', T1_LIVE),
  toolSpec('get_blendfile_summary_path_info', 1, 'live-addon', T1_LIVE),
  toolSpec('get_blendfile_summary_usage_guess', 1, 'live-addon', T1_LIVE),
  toolSpec('get_objects_summary', 1, 'live-addon', T1_LIVE),
  toolSpec('get_object_detail_summary', 1, 'live-addon', T1_LIVE),
  toolSpec('get_blendfile_summary_datablocks_for_cli', 1, 'stdio-cli', T1_CLI),
  toolSpec('get_blendfile_summary_missing_files_for_cli', 1, 'stdio-cli', T1_CLI),
  toolSpec('get_blendfile_summary_of_linked_libraries_for_cli', 1, 'stdio-cli', T1_CLI),
  toolSpec('get_blendfile_summary_path_info_for_cli', 1, 'stdio-cli', T1_CLI),
  toolSpec('get_blendfile_summary_usage_guess_for_cli', 1, 'stdio-cli', T1_CLI),
  toolSpec('get_screenshot_of_area_as_image', 1, 'live-addon', T1_IMG),
  toolSpec('get_screenshot_of_window_as_image', 1, 'live-addon', T1_IMG),
  toolSpec('get_screenshot_of_window_as_json', 1, 'live-addon', T1_WIN),
  toolSpec('render_viewport_to_path', 2, 'live-addon', {
    ...T2_RENDER,
    upstreamHintOverride: 'readOnlyHint=true overridden: writes under bpy.app.tempdir/blender_mcp/',
  }),
  toolSpec('render_thumbnail_to_path', 2, 'live-addon', T2_RENDER),
  toolSpec('jump_to_tab_by_name', 2, 'live-addon', T2_NAV),
  toolSpec('jump_to_tab_by_space_type', 2, 'live-addon', T2_NAV),
  toolSpec('jump_to_view3d_object_by_name', 2, 'live-addon', T2_NAV),
  toolSpec('jump_to_view3d_object_data_by_name', 2, 'live-addon', T2_NAV),
  toolSpec('execute_blender_code', 3, 'live-addon', T3_LIVE),
  toolSpec('execute_blender_code_for_cli', 3, 'stdio-cli', T3_CLI),
]));

const DEFERRED_CAPABLE_TOOLS = new Set(['render_viewport_to_path', 'render_thumbnail_to_path', 'execute_blender_code']);
const SNAPSHOT_TOOLS = new Set([
  'get_objects_summary', 'get_object_detail_summary',
  'get_blendfile_summary_datablocks', 'get_blendfile_summary_missing_files',
  'get_blendfile_summary_of_linked_libraries', 'get_blendfile_summary_path_info',
  'get_blendfile_summary_usage_guess', 'get_blendfile_summary_datablocks_for_cli',
  'get_blendfile_summary_missing_files_for_cli', 'get_blendfile_summary_of_linked_libraries_for_cli',
  'get_blendfile_summary_path_info_for_cli', 'get_blendfile_summary_usage_guess_for_cli',
  'get_screenshot_of_window_as_json', 'render_viewport_to_path', 'render_thumbnail_to_path',
  'blender-glb-export/v1',
]);
const REQUEST_KEYS = Object.freeze(['tool', 'arguments', 'route', 'transport', 'instanceId', 'blendFile', 'timeoutMs']);
const EXPORT_KEYS = Object.freeze(['outputBasename', 'selectionOnly', 'applyModifiers', 'includeAnimations', 'budgets']);
const BUDGET_KEYS = Object.freeze(Object.keys(BLENDER_MCP_GLB_BUDGETS));

function reject(code, message = code, extra = null) {
  throw Object.assign(new Error(message), { code, ...(extra ?? {}) });
}

function plain(value, code = blenderErrorCodes.BLENDER_INVALID_INPUT) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) reject(code);
  return value;
}

function exactKeys(value, allowed, code = blenderErrorCodes.BLENDER_INVALID_INPUT) {
  plain(value, code);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) reject(code);
  return value;
}

function canonicalValue(value, depth = 0, seen = new Set()) {
  if (depth > BLENDER_MCP_LIMITS.maxSnapshotDepth) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
    return value;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
    seen.add(value);
    const out = [];
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i)) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
      out.push(canonicalValue(value[i], depth + 1, seen));
    }
    seen.delete(value);
    return out;
  }
  plain(value, blenderErrorCodes.BLENDER_INVALID_INPUT);
  if (seen.has(value)) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
  seen.add(value);
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype' || value[key] === undefined) {
      reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
    }
    out[key] = canonicalValue(value[key], depth + 1, seen);
  }
  seen.delete(value);
  return out;
}

function validateBlendFile(pathValue) {
  if (typeof pathValue !== 'string' || pathValue.length < 7 || pathValue.length > 1024 ||
      pathValue.trim() !== pathValue || CONTROL_CHARS.test(pathValue) ||
      !pathValue.toLowerCase().endsWith('.blend') || pathValue.split(/[/\\]/).includes('..')) {
    reject(blenderErrorCodes.BLENDER_INVALID_PATH);
  }
  return pathValue;
}

export function classifyBlenderTool(tool) {
  if (typeof tool !== 'string' || !Object.hasOwn(blenderMcpTools, tool)) {
    reject(blenderErrorCodes.BLENDER_UNKNOWN_TOOL);
  }
  return blenderMcpTools[tool];
}

export async function buildBlenderToolEffect(request) {
  exactKeys(request, REQUEST_KEYS);
  const transport = Object.hasOwn(request, 'transport') ? request.transport : 'stdio';
  if (typeof transport !== 'string') reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
  if (FORBIDDEN_TRANSPORTS.has(transport.toLowerCase())) reject(blenderErrorCodes.BLENDER_HTTP_TRANSPORT_FORBIDDEN);
  if (transport !== 'stdio') reject(blenderErrorCodes.BLENDER_INVALID_INPUT);

  const spec = classifyBlenderTool(request.tool);
  const route = Object.hasOwn(request, 'route') ? request.route : spec.route;
  if (route !== spec.route) reject(blenderErrorCodes.BLENDER_ROUTE_MISMATCH);

  const normalizedArgs = canonicalValue(
    Object.hasOwn(request, 'arguments') ? plain(request.arguments) : {},
  );
  let instanceId = null;
  let blendFile = null;
  if (route === 'live-addon') {
    if (Object.hasOwn(request, 'blendFile') && request.blendFile !== null) reject(blenderErrorCodes.BLENDER_SCOPE_CONFLICT);
    if (typeof request.instanceId !== 'string' || !INSTANCE_ID.test(request.instanceId)) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
    instanceId = request.instanceId;
  } else if (route === 'stdio-cli') {
    if (Object.hasOwn(request, 'instanceId') && request.instanceId !== null) reject(blenderErrorCodes.BLENDER_SCOPE_CONFLICT);
    blendFile = validateBlendFile(request.blendFile);
    if (Object.hasOwn(normalizedArgs, 'blend_file') && normalizedArgs.blend_file !== blendFile) {
      reject(blenderErrorCodes.BLENDER_SCOPE_CONFLICT);
    }
    normalizedArgs.blend_file = blendFile;
  } else if ((Object.hasOwn(request, 'instanceId') && request.instanceId !== null) ||
      (Object.hasOwn(request, 'blendFile') && request.blendFile !== null)) {
    reject(blenderErrorCodes.BLENDER_SCOPE_CONFLICT);
  }

  if ((spec.tool === 'render_viewport_to_path' || spec.tool === 'render_thumbnail_to_path') &&
      (typeof normalizedArgs.output_path !== 'string' || !OUTPUT_IMAGE.test(normalizedArgs.output_path))) {
    reject(blenderErrorCodes.BLENDER_INVALID_PATH);
  }

  let codeSha256 = null;
  if (spec.tier === 3) {
    const code = normalizedArgs.code;
    if (typeof code !== 'string' || !code.trim() || ENCODER.encode(code).byteLength > BLENDER_MCP_LIMITS.maxCodeBytes) {
      reject(blenderErrorCodes.BLENDER_INVALID_CODE);
    }
    codeSha256 = await sha256Text(code);
  }

  let timeoutMs = spec.defaultTimeoutMs;
  if (Object.hasOwn(request, 'timeoutMs')) {
    const maxAllowed = DEFERRED_CAPABLE_TOOLS.has(spec.tool) ? BLENDER_MCP_LIMITS.maxDeferredTimeoutMs : spec.defaultTimeoutMs;
    if (!Number.isSafeInteger(request.timeoutMs) || request.timeoutMs < 1_000 || request.timeoutMs > maxAllowed) {
      reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
    }
    timeoutMs = request.timeoutMs;
  }

  const argumentsJson = JSON.stringify(canonicalValue(normalizedArgs));
  if (ENCODER.encode(argumentsJson).byteLength > BLENDER_MCP_LIMITS.jsonBytes) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
  const argumentsSha256 = await sha256Text(argumentsJson);

  return deepFreeze({
    schema: 'gateway/blender-mcp-effect/v1',
    provider: 'blender-mcp',
    transport: 'stdio',
    route,
    tool: spec.tool,
    tier: spec.tier,
    readOnly: spec.readOnly,
    writesDisk: spec.writesDisk,
    guiOnly: spec.guiOnly,
    requiresHitlApproval: spec.requiresHitlApproval,
    scope: { instanceId, blendFile },
    timeoutMs,
    maxResponseBytes: spec.maxResponseBytes,
    argumentsJson,
    argumentsSha256,
    codeSha256,
  });
}

export function verifyBlenderHostGrant(effect, grant, nowMs = Date.now()) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
  if (!effect || effect.schema !== 'gateway/blender-mcp-effect/v1' ||
      !Object.isFrozen(effect) || !Object.isFrozen(effect.scope)) reject(blenderErrorCodes.BLENDER_GRANT_INVALID);
  plain(grant, blenderErrorCodes.BLENDER_GRANT_INVALID);
  if (grant.effect !== effect || grant.costUsd !== 0 || grant.offline !== true || grant.reservedCalls !== 1) {
    reject(blenderErrorCodes.BLENDER_GRANT_INVALID);
  }
  if (!Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= nowMs) reject(blenderErrorCodes.BLENDER_GRANT_EXPIRED);
  if (effect.tier === 2 && grant.writeConfirmed !== true) reject(blenderErrorCodes.BLENDER_WRITE_CONFIRMATION_REQUIRED);
  if (effect.tier === 3) {
    const approval = grant.hitlApproval;
    if (!approval || typeof approval !== 'object' || Array.isArray(approval) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(approval)) ||
        approval.approved !== true || approval.singleUse !== true ||
        typeof approval.approvalId !== 'string' || !approval.approvalId.trim() || approval.approvalId.length > 128 ||
        typeof approval.approver !== 'string' || !approval.approver.trim() || approval.approver.length > 128) {
      reject(blenderErrorCodes.BLENDER_HITL_APPROVAL_REQUIRED);
    }
    if (!Number.isSafeInteger(approval.expiresAt) || approval.expiresAt <= nowMs || approval.expiresAt > grant.expiresAt) {
      reject(blenderErrorCodes.BLENDER_GRANT_EXPIRED);
    }
    if (!HEX64.test(effect.codeSha256 ?? '') || approval.codeSha256 !== effect.codeSha256 ||
        approval.argumentsSha256 !== effect.argumentsSha256) {
      reject(blenderErrorCodes.BLENDER_APPROVAL_DIGEST_MISMATCH);
    }
  }
  const remainingMs = grant.expiresAt - nowMs;
  return Object.freeze({ ok: true, effect, remainingMs, effectiveTimeoutMs: Math.min(effect.timeoutMs, remainingMs) });
}

export async function buildBlenderGlbExportTemplate(options) {
  exactKeys(options, EXPORT_KEYS);
  const { outputBasename } = options;
  if (typeof outputBasename !== 'string' || !OUTPUT_GLB.test(outputBasename)) reject(blenderErrorCodes.BLENDER_INVALID_PATH);
  const selectionOnly = Object.hasOwn(options, 'selectionOnly') ? options.selectionOnly : false;
  const applyModifiers = Object.hasOwn(options, 'applyModifiers') ? options.applyModifiers : true;
  const includeAnimations = Object.hasOwn(options, 'includeAnimations') ? options.includeAnimations : false;
  if (typeof selectionOnly !== 'boolean' || typeof applyModifiers !== 'boolean' || typeof includeAnimations !== 'boolean') {
    reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
  }
  const budgets = { ...BLENDER_MCP_GLB_BUDGETS };
  if (Object.hasOwn(options, 'budgets')) {
    exactKeys(options.budgets, BUDGET_KEYS);
    for (const key of BUDGET_KEYS) {
      if (!Object.hasOwn(options.budgets, key)) continue;
      const val = options.budgets[key];
      if (!Number.isSafeInteger(val) || val < 1) reject(blenderErrorCodes.BLENDER_INVALID_INPUT);
      if (val > BLENDER_MCP_GLB_BUDGETS[key]) reject(blenderErrorCodes.BLENDER_BUDGET_EXCEEDED);
      budgets[key] = val;
    }
  }
  const pyBool = flag => (flag ? 'True' : 'False');
  const code = [
    'import bpy, hashlib, os',
    `BASENAME = ${JSON.stringify(outputBasename)}`,
    `SELECTION_ONLY, APPLY_MODIFIERS, INCLUDE_ANIMATIONS = ${pyBool(selectionOnly)}, ${pyBool(applyModifiers)}, ${pyBool(includeAnimations)}`,
    `MAX_BYTES, MAX_TRIANGLES, MAX_NODES = ${budgets.maxBytes}, ${budgets.maxTriangles}, ${budgets.maxNodes}`,
    `MAX_LIGHTS, MAX_ANIMATIONS, MAX_IMAGES, MAX_IMAGE_DIM = ${budgets.maxLights}, ${budgets.maxAnimations}, ${budgets.maxImages}, ${budgets.maxImageDimension}`,
    'objs = list(bpy.context.selected_objects) if SELECTION_ONLY else list(bpy.context.scene.objects)',
    'node_count, light_count = len(objs), sum(1 for o in objs if o.type == "LIGHT")',
    'anim_count = len(bpy.data.actions) if INCLUDE_ANIMATIONS else 0',
    'imgs = [img for img in bpy.data.images if img.size[0] > 0 and img.size[1] > 0]',
    'max_img_dim = max((max(img.size[0], img.size[1]) for img in imgs), default=0)',
    'depsgraph, tri_count = bpy.context.evaluated_depsgraph_get(), 0',
    'for o in objs:',
    '    if o.type != "MESH": continue',
    '    eo = o.evaluated_get(depsgraph)',
    '    mesh = eo.to_mesh()',
    '    try:',
    '        mesh.calc_loop_triangles()',
    '        tri_count += len(mesh.loop_triangles)',
    '    finally:',
    '        eo.to_mesh_clear()',
    'if node_count > MAX_NODES or light_count > MAX_LIGHTS or tri_count > MAX_TRIANGLES or anim_count > MAX_ANIMATIONS or len(imgs) > MAX_IMAGES or max_img_dim > MAX_IMAGE_DIM:',
    '    result = {"status": "error", "code": "BLENDER_BUDGET_EXCEEDED", "message": "Scene exceeds GameXR GLB pre-export budgets", "node_count": node_count, "light_count": light_count, "triangle_count": tri_count, "animation_count": anim_count, "image_count": len(imgs), "max_image_dimension": max_img_dim}',
    'else:',
    '    out_dir = os.path.join(bpy.app.tempdir, "blender_mcp")',
    '    os.makedirs(out_dir, exist_ok=True)',
    '    out_path = os.path.join(out_dir, BASENAME)',
    '    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=SELECTION_ONLY, export_apply=APPLY_MODIFIERS, export_animations=INCLUDE_ANIMATIONS)',
    '    byte_size = os.path.getsize(out_path)',
    '    if byte_size > MAX_BYTES:',
    '        os.remove(out_path)',
    '        result = {"status": "error", "code": "BLENDER_BUDGET_EXCEEDED", "message": "Exported GLB exceeds byte ceiling", "byte_size": byte_size, "max_bytes": MAX_BYTES}',
    '    else:',
    '        h = hashlib.sha256()',
    '        with open(out_path, "rb") as fh:',
    '            for chunk in iter(lambda: fh.read(65536), b""): h.update(chunk)',
    '        result = {"status": "ok", "schema": "gateway/blender-glb-export/v1", "filepath": out_path, "basename": BASENAME, "byte_size": byte_size, "triangle_count": tri_count, "node_count": node_count, "light_count": light_count, "sha256": h.hexdigest()}',
  ].join('\n');

  return deepFreeze({
    schema: 'gateway/blender-glb-export/v1',
    templateId: 'blender-glb-export/v1',
    outputBasename,
    selectionOnly,
    applyModifiers,
    includeAnimations,
    budgets,
    code,
    codeSha256: await sha256Text(code),
  });
}

function cleanDetail(text) {
  return String(text ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 512);
}

const ERROR_MATCHERS = [
  [/econnrefused|connection refused|could not connect|9876/, blenderErrorCodes.BLENDER_UNREACHABLE, 'transport'],
  [/online_access|--online-mode|online access/, blenderErrorCodes.BLENDER_ONLINE_ACCESS_DISABLED, 'addon'],
  [/(deferred.*(unsupported|background)|_deferred_unsupported|screenshot.*(background|headless|window))/, blenderErrorCodes.BLENDER_HEADLESS_UNSUPPORTED, 'addon'],
  [/timeout|etimedout|timed out|timeouterror/, blenderErrorCodes.BLENDER_TIMEOUT_DESYNC, 'transport'],
  [/queue.*(full|busy|overflow)|instance.?busy/, blenderErrorCodes.BLENDER_INSTANCE_BUSY, 'queue'],
  [/too large|max_bytes|exceeds.*byte/, blenderErrorCodes.BLENDER_RESPONSE_TOO_LARGE, 'transport'],
];

export function normalizeBlenderError(input) {
  const explicitCode = typeof input?.code === 'string' && Object.hasOwn(blenderErrorCodes, input.code) ? input.code : null;
  const rawMessage = typeof input === 'string'
    ? input
    : [input?.message, input?.stderr, input?.name].filter(v => typeof v === 'string' && v.trim()).join(': ');
  const detail = cleanDetail(rawMessage || explicitCode || 'Unknown Blender MCP error');
  if (explicitCode) {
    const stage = typeof input?.stage === 'string' && input.stage.trim() ? input.stage.trim() : 'policy';
    return Object.freeze({ code: explicitCode, retryable: false, stage, detail });
  }
  const text = detail.toLowerCase();
  for (const [pattern, code, stage] of ERROR_MATCHERS) {
    if (pattern.test(text)) return Object.freeze({ code, retryable: false, stage, detail });
  }
  if (input?.status === 'error' || /traceback|syntaxerror|runtimeerror|nameerror|typeerror|valueerror/.test(text)) {
    return Object.freeze({ code: blenderErrorCodes.BLENDER_EXEC_ERROR, retryable: false, stage: 'execution', detail });
  }
  return Object.freeze({ code: blenderErrorCodes.BLENDER_PROTOCOL_ERROR, retryable: false, stage: 'protocol', detail });
}

function sanitizeSnapshotNode(value, depth, state) {
  if (depth > BLENDER_MCP_LIMITS.maxSnapshotDepth) reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
    return value;
  }
  if (++state.nodes > BLENDER_MCP_LIMITS.maxSnapshotNodes) reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
  if (Array.isArray(value)) {
    const out = [];
    for (let i = 0; i < value.length; i++) {
      if (!Object.hasOwn(value, i)) reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
      out.push(sanitizeSnapshotNode(value[i], depth + 1, state));
    }
    return out;
  }
  plain(value, blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
  const out = {};
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype' || value[key] === undefined) continue;
    out[key] = sanitizeSnapshotNode(value[key], depth + 1, state);
  }
  return out;
}

function validateTempArtifactPath(filepath, expectedBasename) {
  if (typeof filepath !== 'string' || !filepath.length || filepath.length > 1024 ||
      CONTROL_CHARS.test(filepath) || filepath.split(/[/\\]/).includes('..')) {
    reject(blenderErrorCodes.BLENDER_INVALID_PATH);
  }
  const match = BLENDER_TEMP_SUBDIR.exec(filepath);
  if (!match || (expectedBasename !== undefined && match[1] !== expectedBasename)) {
    reject(blenderErrorCodes.BLENDER_INVALID_PATH);
  }
  return match[1];
}

export function projectBlenderSnapshot(tool, payload, options = {}) {
  const isGlbExport = tool === 'blender-glb-export/v1' ||
    ((tool === 'execute_blender_code' || tool === 'execute_blender_code_for_cli') &&
      payload?.schema === 'gateway/blender-glb-export/v1');
  if (!isGlbExport) {
    if (typeof tool !== 'string' || !Object.hasOwn(blenderMcpTools, tool)) reject(blenderErrorCodes.BLENDER_UNKNOWN_TOOL);
    if (!SNAPSHOT_TOOLS.has(tool)) reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
  }
  plain(payload, blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
  exactKeys(options, ['expectedBasename']);
  if (payload.status === 'error') {
    const normalized = normalizeBlenderError(payload);
    reject(normalized.code, normalized.detail, { normalized });
  }
  if (payload.status !== 'ok') reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);

  const sanitized = sanitizeSnapshotNode(payload, 0, { nodes: 0 });
  if (tool === 'render_viewport_to_path' || tool === 'render_thumbnail_to_path') {
    const basename = validateTempArtifactPath(sanitized.filepath, options.expectedBasename);
    if (!OUTPUT_IMAGE.test(basename)) reject(blenderErrorCodes.BLENDER_INVALID_PATH);
  }
  if (isGlbExport) {
    if (sanitized.schema !== 'gateway/blender-glb-export/v1') reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
    const basename = validateTempArtifactPath(sanitized.filepath, options.expectedBasename);
    if (!OUTPUT_GLB.test(basename)) reject(blenderErrorCodes.BLENDER_INVALID_PATH);
    if (typeof sanitized.sha256 !== 'string' || !HEX64.test(sanitized.sha256) ||
        !Number.isSafeInteger(sanitized.byte_size) || sanitized.byte_size < 1 ||
        !Number.isSafeInteger(sanitized.triangle_count) || sanitized.triangle_count < 0 ||
        !Number.isSafeInteger(sanitized.node_count) || sanitized.node_count < 0) {
      reject(blenderErrorCodes.BLENDER_INVALID_SNAPSHOT);
    }
    if (sanitized.byte_size > BLENDER_MCP_GLB_BUDGETS.maxBytes ||
        sanitized.triangle_count > BLENDER_MCP_GLB_BUDGETS.maxTriangles ||
        sanitized.node_count > BLENDER_MCP_GLB_BUDGETS.maxNodes) {
      reject(blenderErrorCodes.BLENDER_BUDGET_EXCEEDED);
    }
  }
  return deepFreeze({
    schema: 'gateway/blender-snapshot/v1',
    tool: isGlbExport ? 'blender-glb-export/v1' : tool,
    data: sanitized,
  });
}
