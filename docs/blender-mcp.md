# Blender Lab MCP Contract (Portable Zero-Dep ESM)

`agentic-gateway` exposes the pure, browser+Node portable contract for local 3D authoring MCP integration
(`continuity_id: BLENDER-MCP-INTEGRATION-001@0.1.0`, Refined Option B).

> **Reference implementation**: Blender Lab [`blender-mcp`](https://projects.blender.org/lab/blender_mcp.git)
> `v1.0.2` + add-on `v1.0.0` (Blender `>= 5.1.0`, `GPL-3.0-or-later`), invoked strictly out-of-process over
> `stdio` by the product execution host (`agentic-graph`). `agentic-gateway` bundles zero GPL code, spawns zero
> subprocesses, opens zero sockets, touches zero files, and holds zero credentials.

## Architectural Boundary (Refined Option B)

- **`agentic-gateway` (`connectors/blender-mcp.mjs`)**: Headless, zero-runtime-dependency ESM (imports only
  `sha256Text` from `../presets.mjs`). Owns the standalone capability manifest (`blenderMcpProfile`), static
  26-tool risk tier table, frozen `gateway/blender-mcp-effect/v1` digest builder, host grant verifier,
  bounded GLB export Python template generator, normalized error taxonomy, and JSON snapshot projector.
- **`agentic-graph` (Stage 2 host)**: Owns the native `stdio` subprocess client, single-flight per-instance
  queue, HMAC single-use HITL approval issuance/redemption, `>= 2 MiB` PNG & allowlisted realpath temp-file
  staging, paired host relay, and 3D scene-graph projection.
- **Transport safety rule (`stdio`-only)**: Upstream `blender-mcp --transport http` disables DNS rebinding
  protection and enables wildcard CORS (`*`) with zero authentication. `buildBlenderToolEffect` unconditionally
  refuses `http`, `https`, `sse`, and `streamable-http` with `BLENDER_HTTP_TRANSPORT_FORBIDDEN`.

## Static 26-Tool Risk Tiers (`blenderMcpTools`)

| Tier | Route | Tools | Policy / Timeout / Limits |
|---|---|---|---|
| **Tier 0** (`docs-offline`) | `docs-offline` | `get_python_api_docs`, `search_api_docs`, `search_manual_docs` (3) | Read-only offline docs; `10 s`, `512 KiB`. |
| **Tier 1** (`readOnly`) | `live-addon` / `stdio-cli` | 7 live inspect (`get_blendfile_summary_*`, `get_objects_summary`, `get_object_detail_summary`), 5 CLI inspect (`*_for_cli`), 3 GUI window/screenshot (`get_screenshot_*`) (15) | Read-only; `30 s` live / `120 s` CLI; screenshot tools allow `2 MiB` (`2,097,152 B`) for ~1 MiB base64 PNGs. |
| **Tier 2** (`writeConfirmed`) | `live-addon` | `render_viewport_to_path`, `render_thumbnail_to_path`, `jump_to_tab_by_name`, `jump_to_tab_by_space_type`, `jump_to_view3d_object_by_name`, `jump_to_view3d_object_data_by_name` (6) | Requires `grant.writeConfirmed === true`; `360 s` renders / `30 s` nav. **`render_viewport_to_path` overrides upstream `readOnlyHint=true`** because it writes files under `bpy.app.tempdir/blender_mcp/`. |
| **Tier 3** (`requiresHitlApproval`) | `live-addon` / `stdio-cli` | `execute_blender_code`, `execute_blender_code_for_cli` (2) | Unrestricted local Python RCE (no OS sandbox). Requires single-use HITL grant binding `codeSha256` and `argumentsSha256`; code capped at `65,536 B`; `300 s` live / `120 s` CLI. |

## Host Reservation & HMAC-to-Grant Bridge

```js
import {
  buildBlenderToolEffect,
  verifyBlenderHostGrant,
  buildBlenderGlbExportTemplate,
  projectBlenderSnapshot,
} from './connectors/blender-mcp.mjs';

const tpl = await buildBlenderGlbExportTemplate({ outputBasename: 'scene_preview.glb' });
const effect = await buildBlenderToolEffect({
  tool: 'execute_blender_code',
  route: 'live-addon',
  transport: 'stdio',
  instanceId: 'local-blender-1',
  arguments: { code: tpl.code },
});

// Product host (agentic-graph) redeems its single-use HMAC token bound to effect digests
// and constructs the host grant:
//   - Tier 2 (blender-render / blender-scene-mutate) -> grant.writeConfirmed = true
//   - Tier 3 (blender-code-exec) -> grant.hitlApproval = { approved: true, singleUse: true,
//       approvalId, approver, codeSha256: effect.codeSha256,
//       argumentsSha256: effect.argumentsSha256, expiresAt }
const verified = verifyBlenderHostGrant(effect, hostGrant);
const snapshot = projectBlenderSnapshot('execute_blender_code', upstreamResult, {
  expectedBasename: 'scene_preview.glb',
});
```

## Bounded GLB Export Ceilings (*Reference Implementation*: `GameXR`)

`buildBlenderGlbExportTemplate` enforces basename-only `*.glb` output inside `bpy.app.tempdir/blender_mcp/`
and hard ceilings matching `GameXR/src/runtime/AssetManager.ts` & `LocalDatabase.ts`:

- `maxBytes`: `15,728,640` (`15 MiB`; deletes temp file on post-export overflow)
- `maxTriangles`: `250,000` (evaluated dependency-graph triangles)
- `maxNodes`: `1,500` · `maxLights`: `4` · `maxAnimations`: `32`
- `maxImages`: `16` · `maxImageBytes`: `4,194,304` · `maxImageDimension`: `4,096`

## Stage 1B Registration (Deferred Follow-Up)

In Stage 1A, `connectors/blender-mcp.mjs` exports standalone `blenderMcpProfile` (verified with
`validateManifest()`). Once parallel active lanes clear `connectors/profiles.json`, `package.json`, `README.md`,
and `test/provider-connectors.test.mjs`, Stage 1B will:

1. Insert `creative/blender-mcp` into `connectors/profiles.json` with `revision` set to the exact Git blob SHA-1
   of `connectors/blender-mcp.mjs` (`git hash-object connectors/blender-mcp.mjs`) and the verified `schemaDigest`.
2. Add `"./connectors/blender-mcp": "./connectors/blender-mcp.mjs"` to `package.json` `exports` and append
   `test/blender-mcp.test.mjs` to `scripts.test`.
3. Update `test/provider-connectors.test.mjs` (`records.length === 5`) and document the export in `README.md`.

## Exports (`connectors/blender-mcp.mjs`)

- `blenderMcpProfile`, `BLENDER_MCP_LIMITS`, `BLENDER_MCP_GLB_BUDGETS`, `BLENDER_MCP_DEFAULT_IPC`, `BLENDER_MCP_REFERENCE_IMPL`
- `blenderMcpTools`, `classifyBlenderTool(tool)`
- `buildBlenderToolEffect(request)`
- `verifyBlenderHostGrant(effect, grant, nowMs)`
- `buildBlenderGlbExportTemplate(options)`
- `blenderErrorCodes`, `normalizeBlenderError(input)`
- `projectBlenderSnapshot(tool, payload, options)`
