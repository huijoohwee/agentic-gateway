import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createResolver, validateManifest } from '../resolver.mjs';
import {
  BLENDER_MCP_DEFAULT_IPC,
  BLENDER_MCP_GLB_BUDGETS,
  BLENDER_MCP_LIMITS,
  BLENDER_MCP_REFERENCE_IMPL,
  blenderErrorCodes,
  blenderMcpProfile,
  blenderMcpTools,
  buildBlenderGlbExportTemplate,
  buildBlenderToolEffect,
  classifyBlenderTool,
  normalizeBlenderError,
  projectBlenderSnapshot,
  verifyBlenderHostGrant,
} from '../connectors/blender-mcp.mjs';

const NOW = 1_760_000_000_000;

function makeGrant(effect, overrides = {}) {
  return {
    effect,
    costUsd: 0,
    offline: true,
    reservedCalls: 1,
    expiresAt: NOW + 60_000,
    ...overrides,
  };
}

function makeApproval(effect, overrides = {}) {
  return {
    approved: true,
    singleUse: true,
    approvalId: 'apr-001',
    approver: 'local-operator',
    codeSha256: effect.codeSha256,
    argumentsSha256: effect.argumentsSha256,
    expiresAt: NOW + 30_000,
    ...overrides,
  };
}

test('VCC-GW-01: zero node:* imports, zero runtime dependencies, and < 600 lines per Stage 1A file', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies, undefined);

  const source = readFileSync(new URL('../connectors/blender-mcp.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bfrom\s+['"]node:/);
  assert.doesNotMatch(source, /\bimport\s*\(\s*['"]node:/);
  assert.doesNotMatch(source, /\b(child_process|process\.env|fetch\s*\()/);

  for (const rel of ['../connectors/blender-mcp.mjs', '../docs/blender-mcp.md', './blender-mcp.test.mjs']) {
    const lines = readFileSync(new URL(rel, import.meta.url), 'utf8').split('\n').length;
    assert.ok(lines < 600, `${rel} exceeded 600 lines (${lines})`);
  }
});

test('standalone validateManifest(blenderMcpProfile) passes with exact SHA-256 schemaDigest and route discovery', () => {
  const validated = validateManifest(blenderMcpProfile);
  assert.equal(validated.id, 'creative/blender-mcp');
  assert.equal(validated.locality, 'device');
  assert.deepEqual(validated.routes, ['docs-offline', 'stdio-cli', 'live-addon']);
  assert.ok(Object.isFrozen(blenderMcpProfile));
  assert.ok(Object.isFrozen(blenderMcpProfile.requirements['live-addon']));

  const { schemaDigest, revision, ...schema } = blenderMcpProfile;
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.equal(createHash('sha256').update(JSON.stringify(schema)).digest('hex'), schemaDigest);

  const resolver = createResolver([{ manifest: blenderMcpProfile, bindings: {} }]);
  const [entry] = resolver.discover(['blender-mcp-stdio-runtime']);
  assert.equal(entry.routes.find(r => r.route === 'docs-offline').available, true);
  assert.equal(entry.routes.find(r => r.route === 'stdio-cli').available, false);
  assert.equal(entry.routes.find(r => r.route === 'live-addon').available, false);
  assert.deepEqual(BLENDER_MCP_DEFAULT_IPC.supportedTransports, ['stdio']);
  assert.deepEqual(BLENDER_MCP_DEFAULT_IPC.forbiddenTransports, ['http']);
  assert.equal(BLENDER_MCP_REFERENCE_IMPL.minBlenderVersion, '5.1.0');
});

test('VCC-GW-03: 26-tool tier table, render_viewport_to_path write override, and HTTP transport refusal', async () => {
  const names = Object.keys(blenderMcpTools);
  assert.equal(names.length, 26);
  const byTier = [0, 1, 2, 3].map(tier => names.filter(name => blenderMcpTools[name].tier === tier));
  assert.deepEqual(byTier.map(list => list.length), [3, 15, 6, 2]);

  const viewport = classifyBlenderTool('render_viewport_to_path');
  assert.equal(viewport.tier, 2);
  assert.equal(viewport.readOnly, false);
  assert.equal(viewport.writesDisk, true);
  assert.match(viewport.upstreamHintOverride, /readOnlyHint=true overridden/);

  for (const imgTool of ['get_screenshot_of_area_as_image', 'get_screenshot_of_window_as_image']) {
    const spec = classifyBlenderTool(imgTool);
    assert.equal(spec.guiOnly, true);
    assert.equal(spec.maxResponseBytes, BLENDER_MCP_LIMITS.imageBytes);
    assert.ok(spec.maxResponseBytes >= 2_097_152);
  }

  for (const execTool of ['execute_blender_code', 'execute_blender_code_for_cli']) {
    const spec = classifyBlenderTool(execTool);
    assert.equal(spec.tier, 3);
    assert.equal(spec.requiresHitlApproval, true);
  }

  assert.throws(() => classifyBlenderTool('nonexistent_tool'), { code: 'BLENDER_UNKNOWN_TOOL' });
  assert.throws(() => classifyBlenderTool('toString'), { code: 'BLENDER_UNKNOWN_TOOL' });

  for (const transport of ['http', 'HTTP', 'https', 'sse', 'streamable-http']) {
    await assert.rejects(
      buildBlenderToolEffect({ tool: 'get_python_api_docs', transport, arguments: { identifier: 'bpy.ops' } }),
      { code: 'BLENDER_HTTP_TRANSPORT_FORBIDDEN' },
    );
  }
  await assert.rejects(
    buildBlenderToolEffect({ tool: 'get_python_api_docs', transport: 'tcp' }),
    { code: 'BLENDER_INVALID_INPUT' },
  );
});

test('VCC-GW-04: frozen effect digests and adversarial Tier 2/3 grant bypass checks fail closed', async () => {
  // Tier 0 docs-offline canonicalizes key order and rejects scope conflicts.
  const docsA = await buildBlenderToolEffect({
    tool: 'search_api_docs',
    arguments: { max_results: 10, query: 'bpy.data' },
  });
  const docsB = await buildBlenderToolEffect({
    tool: 'search_api_docs',
    arguments: { query: 'bpy.data', max_results: 10 },
  });
  assert.equal(docsA.schema, 'gateway/blender-mcp-effect/v1');
  assert.equal(docsA.argumentsJson, docsB.argumentsJson);
  assert.equal(docsA.argumentsSha256, docsB.argumentsSha256);
  assert.equal(docsA.codeSha256, null);
  assert.ok(Object.isFrozen(docsA));
  assert.ok(Object.isFrozen(docsA.scope));
  assert.throws(() => { docsA.scope.instanceId = 'mutated'; }, TypeError);

  await assert.rejects(
    buildBlenderToolEffect({ tool: 'search_api_docs', instanceId: 'blender-1' }),
    { code: 'BLENDER_SCOPE_CONFLICT' },
  );
  await assert.rejects(
    buildBlenderToolEffect({ tool: 'get_objects_summary', route: 'docs-offline', instanceId: 'blender-1' }),
    { code: 'BLENDER_ROUTE_MISMATCH' },
  );

  // Tier 2 render_viewport_to_path requires basename-only output_path & writeConfirmed: true.
  for (const badPath of ['../escape.png', '/tmp/a.png', 'sub/a.png', 'render.exe', '']) {
    await assert.rejects(
      buildBlenderToolEffect({
        tool: 'render_viewport_to_path',
        instanceId: 'blender-1',
        arguments: { output_path: badPath },
      }),
      { code: 'BLENDER_INVALID_PATH' },
    );
  }
  const renderEffect = await buildBlenderToolEffect({
    tool: 'render_viewport_to_path',
    instanceId: 'blender-1',
    arguments: { output_path: 'view_01.png' },
    timeoutMs: 600_000,
  });
  assert.equal(renderEffect.timeoutMs, 600_000);
  assert.throws(
    () => verifyBlenderHostGrant(renderEffect, makeGrant(renderEffect), NOW),
    { code: 'BLENDER_WRITE_CONFIRMATION_REQUIRED' },
  );
  const renderVerified = verifyBlenderHostGrant(
    renderEffect,
    makeGrant(renderEffect, { writeConfirmed: true, expiresAt: NOW + 120_000 }),
    NOW,
  );
  assert.equal(renderVerified.ok, true);
  assert.equal(renderVerified.effectiveTimeoutMs, 120_000);

  // Tier 3 execute_blender_code_for_cli binds blend_file, codeSha256, and strict HITL approval.
  await assert.rejects(
    buildBlenderToolEffect({
      tool: 'execute_blender_code_for_cli',
      blendFile: 'scenes/../escape.blend',
      arguments: { code: 'result["ok"] = True' },
    }),
    { code: 'BLENDER_INVALID_PATH' },
  );
  await assert.rejects(
    buildBlenderToolEffect({
      tool: 'execute_blender_code_for_cli',
      blendFile: 'scenes/demo.blend',
      arguments: { blend_file: 'scenes/other.blend', code: 'result["ok"] = True' },
    }),
    { code: 'BLENDER_SCOPE_CONFLICT' },
  );
  await assert.rejects(
    buildBlenderToolEffect({
      tool: 'execute_blender_code',
      instanceId: 'blender-1',
      arguments: { code: 'x'.repeat(BLENDER_MCP_LIMITS.maxCodeBytes + 1) },
    }),
    { code: 'BLENDER_INVALID_CODE' },
  );

  const code = 'import bpy\nresult["objects"] = len(bpy.data.objects)';
  const execEffect = await buildBlenderToolEffect({
    tool: 'execute_blender_code_for_cli',
    blendFile: 'scenes/demo.blend',
    arguments: { code },
  });
  assert.equal(execEffect.codeSha256, createHash('sha256').update(code).digest('hex'));
  assert.equal(JSON.parse(execEffect.argumentsJson).blend_file, 'scenes/demo.blend');

  // Adversarial grant/approval failures:
  const clonedEffect = Object.freeze({ ...execEffect, scope: Object.freeze({ ...execEffect.scope }) });
  assert.throws(
    () => verifyBlenderHostGrant(execEffect, makeGrant(clonedEffect, { hitlApproval: makeApproval(execEffect) }), NOW),
    { code: 'BLENDER_GRANT_INVALID' },
  );
  for (const badGrant of [
    { costUsd: 0.01 },
    { offline: false },
    { reservedCalls: 2 },
  ]) {
    assert.throws(
      () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { ...badGrant, hitlApproval: makeApproval(execEffect) }), NOW),
      { code: 'BLENDER_GRANT_INVALID' },
    );
  }
  assert.throws(
    () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { expiresAt: NOW, hitlApproval: makeApproval(execEffect) }), NOW),
    { code: 'BLENDER_GRANT_EXPIRED' },
  );
  for (const badApproval of [
    undefined,
    makeApproval(execEffect, { approved: false }),
    makeApproval(execEffect, { singleUse: false }),
    makeApproval(execEffect, { approvalId: '   ' }),
    makeApproval(execEffect, { approver: '' }),
  ]) {
    assert.throws(
      () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { hitlApproval: badApproval }), NOW),
      { code: 'BLENDER_HITL_APPROVAL_REQUIRED' },
    );
  }
  assert.throws(
    () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { hitlApproval: makeApproval(execEffect, { expiresAt: NOW }) }), NOW),
    { code: 'BLENDER_GRANT_EXPIRED' },
  );
  assert.throws(
    () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { hitlApproval: makeApproval(execEffect, { expiresAt: NOW + 90_000 }) }), NOW),
    { code: 'BLENDER_GRANT_EXPIRED' },
  );
  assert.throws(
    () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { hitlApproval: makeApproval(execEffect, { codeSha256: 'a'.repeat(64) }) }), NOW),
    { code: 'BLENDER_APPROVAL_DIGEST_MISMATCH' },
  );
  assert.throws(
    () => verifyBlenderHostGrant(execEffect, makeGrant(execEffect, { hitlApproval: makeApproval(execEffect, { argumentsSha256: 'b'.repeat(64) }) }), NOW),
    { code: 'BLENDER_APPROVAL_DIGEST_MISMATCH' },
  );

  const okExec = verifyBlenderHostGrant(
    execEffect,
    makeGrant(execEffect, { hitlApproval: makeApproval(execEffect) }),
    NOW,
  );
  assert.equal(okExec.ok, true);
  assert.equal(okExec.effect, execEffect);
  assert.equal(okExec.effectiveTimeoutMs, 60_000);
});

test('VCC-GW-05: bounded GLB export template enforces GameXR ceilings and basename safety', async () => {
  const tpl = await buildBlenderGlbExportTemplate({
    outputBasename: 'hero_mesh.glb',
    selectionOnly: true,
    budgets: { maxBytes: 10_000_000, maxTriangles: 100_000 },
  });
  assert.equal(tpl.schema, 'gateway/blender-glb-export/v1');
  assert.equal(tpl.templateId, 'blender-glb-export/v1');
  assert.equal(tpl.budgets.maxBytes, 10_000_000);
  assert.equal(tpl.budgets.maxNodes, BLENDER_MCP_GLB_BUDGETS.maxNodes);
  assert.equal(BLENDER_MCP_GLB_BUDGETS.maxBytes, 15_728_640);
  assert.equal(BLENDER_MCP_GLB_BUDGETS.maxTriangles, 250_000);
  assert.equal(BLENDER_MCP_GLB_BUDGETS.maxNodes, 1500);
  assert.equal(tpl.codeSha256, createHash('sha256').update(tpl.code).digest('hex'));
  assert.match(tpl.code, /bpy\.ops\.export_scene\.gltf/);
  assert.match(tpl.code, /os\.remove\(out_path\)/);
  assert.match(tpl.code, /gateway\/blender-glb-export\/v1/);

  for (const badName of ['../evil.glb', '/tmp/a.glb', 'dir/a.glb', 'mesh.gltf', 'mesh.blend']) {
    await assert.rejects(
      buildBlenderGlbExportTemplate({ outputBasename: badName }),
      { code: 'BLENDER_INVALID_PATH' },
    );
  }
  for (const overBudget of [
    { maxBytes: 15_728_641 },
    { maxTriangles: 250_001 },
    { maxNodes: 1501 },
    { maxLights: 5 },
    { maxAnimations: 33 },
    { maxImages: 17 },
    { maxImageBytes: 4_194_305 },
    { maxImageDimension: 4097 },
  ]) {
    await assert.rejects(
      buildBlenderGlbExportTemplate({ outputBasename: 'ok.glb', budgets: overBudget }),
      { code: 'BLENDER_BUDGET_EXCEEDED' },
    );
  }
});

test('VCC-GW-05: error normalization and bounded snapshot projection fail closed', () => {
  assert.equal(blenderErrorCodes.BLENDER_HTTP_TRANSPORT_FORBIDDEN, 'BLENDER_HTTP_TRANSPORT_FORBIDDEN');
  assert.equal(blenderErrorCodes.BLENDER_INSTANCE_BUSY, 'BLENDER_INSTANCE_BUSY');

  assert.equal(normalizeBlenderError(new Error('connect ECONNREFUSED 127.0.0.1:9876')).code, 'BLENDER_UNREACHABLE');
  assert.equal(normalizeBlenderError('bpy.app.online_access is disabled').code, 'BLENDER_ONLINE_ACCESS_DISABLED');
  assert.equal(normalizeBlenderError('_DEFERRED_UNSUPPORTED in background mode').code, 'BLENDER_HEADLESS_UNSUPPORTED');
  assert.equal(normalizeBlenderError('Screenshot failed in headless mode').code, 'BLENDER_HEADLESS_UNSUPPORTED');
  assert.equal(normalizeBlenderError(new DOMException('timed out', 'TimeoutError')).code, 'BLENDER_TIMEOUT_DESYNC');
  assert.equal(normalizeBlenderError('Queue full for instance').code, 'BLENDER_INSTANCE_BUSY');
  assert.equal(normalizeBlenderError('Response exceeds MAX_BYTES').code, 'BLENDER_RESPONSE_TOO_LARGE');
  assert.equal(normalizeBlenderError({ status: 'error', message: 'Traceback: NameError' }).code, 'BLENDER_EXEC_ERROR');
  assert.equal(normalizeBlenderError({ code: 'BLENDER_INSTANCE_BUSY', message: 'busy' }).code, 'BLENDER_INSTANCE_BUSY');

  const sceneSnap = projectBlenderSnapshot('get_objects_summary', {
    status: 'ok',
    scene_name: 'Scene',
    collections: [{ name: 'Collection', objects: [{ name: 'Cube', type: 'MESH' }] }],
  });
  assert.equal(sceneSnap.schema, 'gateway/blender-snapshot/v1');
  assert.equal(sceneSnap.data.scene_name, 'Scene');
  assert.ok(Object.isFrozen(sceneSnap));

  const renderSnap = projectBlenderSnapshot(
    'render_viewport_to_path',
    { status: 'ok', filepath: '/tmp/blender_abc/blender_mcp/view_01.png' },
    { expectedBasename: 'view_01.png' },
  );
  assert.equal(renderSnap.data.filepath, '/tmp/blender_abc/blender_mcp/view_01.png');

  assert.throws(
    () => projectBlenderSnapshot('render_viewport_to_path', { status: 'ok', filepath: '/etc/passwd' }),
    { code: 'BLENDER_INVALID_PATH' },
  );
  assert.throws(
    () => projectBlenderSnapshot(
      'render_viewport_to_path',
      { status: 'ok', filepath: '/tmp/blender_mcp/other.png' },
      { expectedBasename: 'view_01.png' },
    ),
    { code: 'BLENDER_INVALID_PATH' },
  );

  const glbReceipt = {
    status: 'ok',
    schema: 'gateway/blender-glb-export/v1',
    filepath: '/tmp/blender_mcp/hero_mesh.glb',
    basename: 'hero_mesh.glb',
    byte_size: 2048,
    triangle_count: 1200,
    node_count: 12,
    light_count: 1,
    sha256: 'c'.repeat(64),
  };
  const glbSnap = projectBlenderSnapshot('execute_blender_code', glbReceipt, { expectedBasename: 'hero_mesh.glb' });
  assert.equal(glbSnap.tool, 'blender-glb-export/v1');
  assert.equal(glbSnap.data.byte_size, 2048);

  assert.throws(
    () => projectBlenderSnapshot('blender-glb-export/v1', { ...glbReceipt, byte_size: 15_728_641 }),
    { code: 'BLENDER_BUDGET_EXCEEDED' },
  );
  assert.throws(
    () => projectBlenderSnapshot('get_objects_summary', { status: 'error', message: 'Traceback: ZeroDivisionError' }),
    { code: 'BLENDER_EXEC_ERROR' },
  );

  // Depth > 32 and node count > 10_000 fail closed.
  let deep = { leaf: true };
  for (let i = 0; i < 35; i++) deep = { nested: deep };
  assert.throws(
    () => projectBlenderSnapshot('get_objects_summary', { status: 'ok', tree: deep }),
    { code: 'BLENDER_INVALID_SNAPSHOT' },
  );
  const wide = Array.from({ length: 10_005 }, (_, i) => ({ id: i }));
  assert.throws(
    () => projectBlenderSnapshot('get_objects_summary', { status: 'ok', objects: wide }),
    { code: 'BLENDER_INVALID_SNAPSHOT' },
  );
});
