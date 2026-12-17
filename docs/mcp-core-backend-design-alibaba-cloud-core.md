---
title: "MCP Core execution-backend design — agentic-gateway Alibaba Cloud Core (Phase E / F6)"
doc_type: "design-record"
version: "1.0.0"
revision: "1.0.0"
date: "2026-12-17"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-alibaba-cloud-core"
local_rung: "undocumented"
delivered_rung: "undocumented"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--alibaba-cloud-core-mcp-core-backend-design"
agent_id: "integration-engineer"
---

# MCP Core execution-backend design — agentic-gateway Alibaba Cloud Core (Phase E / F6)

## Context and authority

**Join:** consumes `portable-capability-gateway-alibaba-cloud-core@1.5.0` at agentic-gateway main
`8989d14dc9e0aea435e776bc2d4a3ac5affb984d`. This record specifies the **MCP Core execution-backend
ADR (ADR-4)** and the **credential-boundary review** named in Phase E / F6 / G5 of the joined record:
a Gateway-owned path to the plugin's bundled remote MCP Core server (`CallCLI` / `RunScript` /
`RunIaC` / `GetTask` and the discovery/docs tools) as a complement to the host CLI bridge. It is a
design record, not an implementation.

**Authority:** bounded authoring only; this lane writes one document. No live Alibaba Cloud call
(read-only or chargeable), no MCP Core connection, no credential binding, no deployment, and no
chargeable operation is authorized by this artifact. The rungs in this record's frontmatter describe
the **MCP Core backend capability**, which is unimplemented (`undocumented`); the existing read-only
connector keeps its joined-record rungs (`local_rung: runtime-ready`, `delivered_rung: undocumented`)
and the G3 chargeable gate keeps its `dev-proven` local rung unchanged. This record advances no rung.

**F6 / G5 / Phase E as recorded in the joined record:** F6 (Should, future) wants multi-call and IaC
workflows reachable through the shared registry without hand-rolled CLI chaining; G5 is
`undocumented`/`undocumented`; Phase E gates any implementation on a new ADR plus a credential-boundary
review, because the MCP Core server is remote and server-side-credentialed, unlike the host CLI bridge
of ADR-2. This design closes that specification requirement.

## Problem and threat model

| Threat | Failure mode without the design | Design response |
|---|---|---|
| Credential boundary drift | Treating MCP Core like the host CLI bridge leaks credentials into the Gateway or caller args | D2 fixes a separate remote trust boundary; the Gateway never sees credentials; payloads carry no secrets |
| Secret-bearing payload | A command/script/HCL payload embeds an AK secret or token | Secret-bearing arguments refuse before any remote dispatch (same rule as the host bridge) |
| Unconfirmed remote dispatch | An agent triggers a remote MCP Core call with no authority | Fail-closed: backend enable + Tier 2 + allowlist + `confirmCall` before any dispatch (D4) |
| Chargeable stack spend | `RunIaC apply` provisions billable resources with no estimate | Reuse the G3 recorded-estimate + confirmation gate; plan-before-apply; HITL approval (D4/D5) |
| Approval bypass | Agent auto-approves an `ApprovalPending` task | Approval is operator out-of-band only; the adapter never approves; rejected/expired are terminal (D5) |
| RunScript code abuse | Arbitrary Python reaches credentials, network, or host files | MCP Core sandbox restricts to injected `call_cli()`; the adapter still gates and refuses unsafe payloads (D3/D4) |
| Async task mishandling | Re-submitting a task while waiting, or aggressive polling, spawns duplicate processes | One submission per task; bounded `GetTask` polling; terminal states respected (D5) |
| Presigned-URL credential leak | A presigned URL's auth is embedded in a command or logged | `GetPresignedUrl` auth stays in the URL; never embedded in argv or projected into receipts (D2) |
| Offline/remote tier confusion | Remote MCP Core discovery is mislabeled $0 offline Tier 1 | Offline Tier 1 stays the host-CLI contract table; MCP Core discovery is read-only **remote** and gated (D3) |

## Decision D1 — ADR-4: MCP Core backend complements the host CLI bridge

**Decision:** Add a second execution backend that bridges the plugin's bundled remote MCP Core server
(`mcp.json`: `alibabacloud-core`, stdio, `uvx alibabacloud.mcp-proxy@latest`) behind the **same** shared
MCP registry and tier gating, selected per route by a backend abstraction. The host CLI bridge (ADR-2)
remains the default for the bounded read-only slice and the single-step G3 chargeable gate; the MCP Core
backend is added for workflows the host bridge cannot express bounded-ly — structured multi-call
(`RunScript`) and multi-resource stacks (`RunIaC` plan/apply/destroy).

**Alternatives rejected:**

- *Replace the host CLI bridge entirely with MCP Core* — discards a proven, credential-local, $0-offline
  path and moves every call behind a remote service; the offline Tier 1 surface would vanish.
- *Direct typed SDK / OpenAPI HTTP signing in-process* — ADR-2 already rejected this: it pulls credential
  handling and signing weight into the Gateway bundle.
- *Keep host CLI only and chain `CallCLI` manually* — re-introduces the hand-rolled multi-call chaining and
  cleanup risk F6 exists to remove; no plan-before-apply, no tracked stack lifecycle.

**Why:** MCP Core covers all Alibaba Cloud OpenAPI without pre-selection, provides structured multi-call
(`RunScript` with injected `call_cli()`), and provides destroyable, tracked IaC stacks (`RunIaC`) with
plan-before-apply and human approval. Keeping both backends preserves the proven host-CLI path and the
provider-neutral registry/tier contract while adding the multi-call/IaC surface.

**Consequences:** The credential trust boundary changes for MCP Core routes (D2); new failure modes appear
(async tasks, approval states, remote validation); a backend abstraction is required so the registry stays
provider-neutral and one owning component per capability is preserved. **Revisit** if MCP Core becomes the
sole backend, if the credential boundary cannot be satisfied, or if the registry/tier contract changes.

## Decision D2 — Credential-boundary review

The two backends have **different** trust boundaries; the design must not collapse them.

- **Host CLI bridge (ADR-2, unchanged):** credentials live in the operator-host `aliyun` CLI profile store.
  The bridge passes argv only, never reads profile files, and caller arguments never carry secret material.
  Trust boundary: the operator host.
- **MCP Core backend (new):** the MCP Core server is **remote**; it authenticates to Alibaba Cloud
  server-side using an **operator-configured MCP Core connection** established out-of-band. The Gateway
  bridge passes only the tool payload (command text, Python script, HCL `code`, or a `presignToken`) to the
  MCP server; the Gateway never holds, reads, or projects credentials, and caller arguments never carry
  secret material. Trust boundary: the remote MCP Core service plus the operator's connection configuration.

**Diagram D1** · Class: Runtime topology (MCP Core backend) · Notation: flowchart TB · Version: 1 — 2026-12-17
**Caption:** Credentials never cross into the Gateway or caller boundary; the MCP Core adapter passes tool
payloads only, and the remote MCP Core service holds the operator-configured connection credentials.

```mermaid
flowchart TB
  subgraph caller_boundary["Caller boundary"]
    client("MCP client<br/>(agent or operator)")
  end
  subgraph gateway_host["Gateway host boundary — no credentials"]
    registry["mcp/tools.mjs<br/>shared registry + tier gate"]
    abstraction["backend abstraction<br/>select host-cli | mcp-core"]
    hostbridge["connectors/alibaba-cloud-core.mjs<br/>host CLI bridge (ADR-2)"]
    mcpadapter["connectors/alibaba-cloud-core-mcp.mjs<br/>MCP Core adapter (new)"]
  end
  subgraph operator_host["Operator host boundary"]
    cli["aliyun CLI + profile store<br/>host-owned credentials"]
    connconfig["MCP Core connection config<br/>operator-owned, out-of-band"]
  end
  subgraph remote_service["Remote MCP Core service boundary"]
    mcpcore["alibabacloud.mcp-proxy<br/>server-side credentials"]
  end
  subgraph provider_boundary["Provider boundary"]
    api("Alibaba Cloud OpenAPI")
  end
  client -->|"MCP request — no secrets"| registry
  registry --> abstraction
  abstraction -->|"host-cli route"| hostbridge
  abstraction ==>|"mcp-core route — Tier 2 gate"| mcpadapter
  hostbridge -->|"execFile argv"| cli
  cli -->|"HTTPS"| api
  mcpadapter -->|"tool payload only — no secrets"| mcpcore
  connconfig -.->|"operator establishes"| mcpcore
  mcpcore -->|"HTTPS"| api
```

| Boundary | What crosses | What never crosses | Owner |
|---|---|---|---|
| Caller → Gateway | MCP request with typed, non-secret args | AK secrets, tokens, profile material | Caller |
| Gateway → host CLI | argv (no secrets) | credential reads, profile files | Operator host |
| Gateway → MCP Core | tool payload (command/script/HCL/presignToken) | credentials, connection secrets | Remote MCP Core service |
| Operator → MCP Core | out-of-band connection configuration | anything via the Gateway or caller args | Operator |
| MCP Core → Provider | authenticated OpenAPI calls | Gateway-visible credentials | MCP Core service |

**Credential walk (dispositions):**

1. The operator establishes the MCP Core connection out-of-band (the plugin's `uvx alibabacloud.mcp-proxy`
   connection / auth). The Gateway neither stores nor reads it; `agentic-base` is the future connection-config
   UI surface, still operator-owned (joined-record related-repo table).
2. The adapter refuses any payload carrying secret-bearing arguments before dispatch (same typed refusal as
   the host bridge); it never projects credentials into a result, cost log, or receipt.
3. `GetPresignedUrl` returns a URL that carries its own auth plus a `presignToken`; the URL's auth is never
   embedded in a command or logged, and only the `presignToken` is fed to `RunIaC`.
4. Receipts for the public repo are digest-bound and redacted, exactly as the V6 read-only rehearsal receipt;
   identity values and connection material never appear.

**Consequence:** MCP Core routes are only as credential-safe as the operator's connection configuration and
the remote service; the Gateway's guarantee is limited to "no credentials in the Gateway or caller args, no
secret-bearing payloads, fail-closed gating." **Revisit** if the MCP Core connection model changes or if a
delivered surface requires the Gateway to hold credentials (that would need a new ADR and boundary review).

## Decision D3 — Backend abstraction and tool-surface classification

A single `ExecutionBackend` abstraction (build / dispatch / project) with two implementations: `host-cli`
(existing) and `mcp-core` (new). Tool specs select a backend; the shared registry, tier gating, profile
filtering, and annotations are unchanged. One owning component per capability; no second registry or ledger.

**Tier classification of the MCP Core tool surface (15 tools):**

| Class | Tools | Tier / gate | Cost note |
|---|---|---|---|
| Offline contract inspection | host-CLI `describe` / `build_command` (existing) | Tier 1, offline | $0, no network — unchanged |
| Read-only **remote** discovery/docs | `SearchApis`, `GetApiDefinition`, `ListApis`, `ListProducts`, `ListProductRegions`, `GenerateCLICommand`, `SearchDocuments`, `GetDocument`, `GetDocumentTree`, `GrepDocuments` | Tier 2 gated, read-only allowlist, `confirmCall` | Remote read-only; **not** $0 offline Tier 1 |
| Read-only remote single call | `CallCLI` (read-only commands only), `GetTask` (poll) | Tier 2 gated, read-only allowlist, `confirmCall` | One remote dispatch per call |
| Read-only multi-call | `RunScript` whose `call_cli()` calls are all read-only | Tier 2 gated, read-only allowlist, `confirmCall`, sandbox restrictions | Bounded polling (D5) |
| IaC plan (preview) | `RunIaC action=plan`, `GetPresignedUrl` (upload staging) | Tier 2 gated; plan is preview-only, no resources created | Plan-before-apply |
| Chargeable / mutating | `RunIaC action=apply/destroy`, chargeable `CallCLI`, mutating `RunScript` | Tier 2 + **separate chargeable allowlist** + G3 record + confirmation + HITL approval | Reuses the G3 gate; never auto-approved |

The read-only allowlist never admits chargeable/mutating tools; each chargeable admission is a reviewed
record change with its own VCCs (mirrors G3 D5). Remote discovery is read-only but **not offline**, so it
rides the gated read-only path, never the $0 offline Tier 1 surface.

## Decision D4 — Fail-closed gate ordering and refusal codes

Strict order; every miss is a typed refusal before any remote dispatch:

1. MCP Core backend explicitly enabled (a new `enableMcpCore` / env flag, distinct from `enableTier2`).
2. Tier 2 explicitly enabled (existing `AGENTIC_GATEWAY_ENABLE_TIER2` / `enableTier2` contract).
3. Tool on the correct allowlist — read-only allowlist for read-only routes; **separate chargeable allowlist**
   for mutating routes; the two never overlap.
4. `confirmCall === true`.
5. For chargeable/mutating routes: a fresh G3 `CostEstimateRecord` for the exact operation plus a matching,
   unexpired `confirmation` (reuse G3 D2/D3 digest binding); for `RunIaC apply`, a reviewed `plan`
   (`previousProcessId`) must exist — plan-before-apply.
6. For `RunIaC apply` with cost/data-deletion/security-sensitive changes: operator HITL approval recorded
   (D5); the adapter never self-approves.
7. Exactly one remote dispatch via the MCP Core adapter; bounded timeout and response cap; no auto-retry.
8. Cost log emitted (existing `costLog` shape) plus `processId` (async tasks) and `OrderId` (chargeable)
   capture when present; reconciliation rides the read-only gate (G3 D5), never auto-dispatched.

New typed refusal codes (extending the `ALIBABA_CLOUD_CORE_*` family with an `MCP_` prefix):

| Code | Trigger |
|---|---|
| `MCP_BACKEND_NOT_ENABLED` | MCP Core backend flag off |
| `MCP_TOOL_NOT_ALLOWLISTED` | Tool absent from the read-only or chargeable allowlist |
| `MCP_CONFIRMATION_REQUIRED` | Missing `confirmCall` |
| `MCP_SECRET_ARGUMENT_FORBIDDEN` | Payload carries secret-bearing arguments |
| `MCP_COST_ESTIMATE_REQUIRED` | Chargeable route without a fresh G3 record (reuse G3 code semantics) |
| `MCP_PLAN_REQUIRED` | `RunIaC apply` without a reviewed `previousProcessId` plan |
| `MCP_APPROVAL_REQUIRED` | Chargeable/sensitive apply without recorded operator approval |
| `MCP_APPROVAL_REJECTED` | Approval rejected or expired (terminal) |
| `MCP_TASK_TERMINAL` | Attempt to act on a terminal/missing task process |

All refusals precede dispatch and carry the existing costLog envelope; no partial silent success.

## Decision D5 — Async task and human-approval model

`RunScript` and `RunIaC` return a `processId` plus `nextAction`; the adapter drives follow-up via `GetTask`:

| `nextAction` | Adapter action |
|---|---|
| `None` | Task succeeded; use `result` |
| `CallGetTask` / `CallGetTaskAgain` | Poll `GetTask` with the same `processID`, bounded cadence (few seconds), until terminal |
| `Stop` | Validation failed / approval rejected or expired / task expired / process missing — stop, no auto-retry |
| `InspectError` | Execution failed; inspect `error` (and `error.failedCall`); one corrected re-submission only |

Rules: one submission per task — never re-submit `RunScript`/`RunIaC` while waiting (that spawns a new
process); `ApprovalPending` + `approvalReqId` means the operator approves out-of-band, then the adapter
polls `GetTask` again — the adapter **never** approves; `ApprovalRejected`/`ApprovalExpired` are terminal.
Polling is bounded by the caller's iteration budget; no aggressive loop. `RunIaC apply` binds the exact
reviewed plan via `previousProcessId` (template and state identical); rollback is `action=destroy` on that
`previousProcessId`, not chained manual cleanup.

## Decision D6 — First-increment scope (explore → validate → codify → restrict)

The first MCP Core increment admits the **read-only remote surface only**: discovery/docs tools and a single
read-only `CallCLI`, each with its own named admission VCC, proven with mocked MCP transport. `RunScript`
multi-call and `RunIaC` stacks are recorded as later admissions within Phase E (they inherit D3–D5 when a
later record admits them); chargeable stacks reuse the G3 recorded-estimate gate. This mirrors the plugin's
explore → validate → codify → restrict progression and G3 D4's single-step discipline, keeping the first
remote surface small, read-only, and fail-closed. A safety policy restricting the MCP connection to only the
admitted commands is the production hardening step (codify → restrict), recorded not implemented here.

## Bounds and non-goals

- $0 FOSS bounds: <600 lines/file, <500 kB/chunk, no new paid dependency. The MCP Core proxy is the plugin's
  bundled stdio server (`uvx alibabacloud.mcp-proxy@latest`); the Gateway adds no credential handling.
- No billing cap is claimed; a quote/estimate is never a cap. Chargeable stacks reuse the G3 gate verbatim.
- Won't (this design): credential storage/rotation, auto-approval of HITL tasks, a new remote Gateway
  deployment surface, a generic multi-cloud abstraction, multi-step chargeable execution beyond G3's rules.
  Recorded, not silently dropped.
- This lane implements nothing; the connector's read-only surface, the G3 gate, and all rungs are untouched.

## Acceptance VCCs for the successor implementation lane

| VCC | Measurable end state | Check (named, unrun) | Current state |
|---|---|---|---|
| MCP-V1 | Backend abstraction selects host-cli vs mcp-core per route; registry/tier contract unchanged | Mocked-transport suite + registry test | Not yet evidenced |
| MCP-V2 | MCP Core read-only tools refuse before remote dispatch on backend-off / allowlist miss / missing `confirmCall`; typed codes | Mocked-transport suite, zero remote dispatch | Not yet evidenced |
| MCP-V3 | Secret-bearing payloads refuse; the adapter never reads or projects credentials; boundary test | Mocked-transport + boundary suite | Not yet evidenced |
| MCP-V4 | `RunIaC apply` requires a reviewed plan + G3 record + confirmation + operator approval; no auto-approval; refusal codes | Mocked-transport suite | Not yet evidenced |
| MCP-V5 | Async polling bounded; `ApprovalPending` never auto-approved; terminal states respected; one submission per task | Mocked-transport suite | Not yet evidenced |
| MCP-V6 | One operator-authorized live MCP Core **read-only** rehearsal returns a typed result + cost log; chargeable rehearsal needs separate spend authority | Operator rehearsal receipt, exact revision, explicit connection authority | Not yet evidenced; requires operator MCP Core connection authority (and spend authority for chargeable) |

## Evidence

| ID | Evidence | Result |
|---|---|---|
| E1 | Source inspection at agentic-gateway main `8989d14d`: `connectors/alibaba-cloud-core.mjs` (injectable `execFileImpl`, `confirmCall`, typed refusals, `costLog`, G3 chargeable gate), `mcp/tools.mjs` Tier 2 gate, read-only + chargeable allowlists | Confirms the backend abstraction extends existing surfaces; registry/tier contract reusable unchanged |
| E2 | Plugin `alibabacloud-core@qoder-marketplace` 1.0.37: `mcp.json` bundles `alibabacloud-core` (stdio, `uvx alibabacloud.mcp-proxy@latest`); `mcp-core-best-practices` skill documents 15 `AlibabaCloud___*` tools (`CallCLI`/`RunScript`/`RunIaC`/`GetTask`/`GetPresignedUrl` + discovery/docs), async `nextAction` model, HITL approval, plan-before-apply, sandbox restrictions, CLI constraints | A remote, server-side-credentialed MCP Core execution surface exists; its credential boundary differs from the host CLI bridge (D2) |
| E3 | Joined record @1.5.0 (`docs/prd-tad-adr-mvp-gtm-alibaba-cloud-core-connector.md`): F6, V7, G5, Phase E, ADR-2 host CLI bridge, G3 chargeable gate | This design satisfies Phase E's new-ADR + credential-boundary-review requirement; closure is recorded in a successor joined-record revision |

No implementation or runtime evidence exists for the MCP Core backend; all MCP-VCCs are unrun.

## Readiness and next action

This design is **specified, not implemented**: the MCP Core backend capability is `undocumented` on both
rungs. On baselining (reviewed merge), a successor joined-record revision may mark G5 closed at the design
level; an implementation lane then proves MCP-V1–V5 with mocked MCP transport, and MCP-V6 requires separate,
explicit operator MCP Core connection authority (and separate spend authority for any chargeable rehearsal)
— never implied by this record. Until then, no MCP Core connection or dispatch is authorized, and the
connector's read-only surface and G3 gate remain the only live-capable paths under their existing gates.