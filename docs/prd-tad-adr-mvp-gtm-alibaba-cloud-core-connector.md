---
title: "Capability gateway — reference implementation: agentic-gateway Alibaba Cloud Core"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "1.8.0"
revision: "1.8.0"
prd_revision: "1.4.0"
tad_revision: "1.2.0"
adr_revision: "1.0.0"
mvp_revision: "1.3.0"
gtm_revision: "1.2.0"
date: "2026-12-17"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-alibaba-cloud-core"
local_rung: "runtime-ready"
delivered_rung: "undocumented"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--alibaba-cloud-core-runscript-roadmap-doc"
agent_id: "integration-engineer"
---

# Capability gateway — reference implementation: agentic-gateway Alibaba Cloud Core

## Context and authority

**Join:** `portable-capability-gateway-alibaba-cloud-core@1.6.0`. All five section roles consume this one revision. Revision 1.1.0 recorded the Phase B implementation receipts (E4–E6); revision 1.2.0 recorded the Phase C live read-only rehearsal receipt (E7); revision 1.3.0 recorded G3 design-level closure on the baselined chargeable-gate design record (E8); revision 1.4.0 records the G3 implementation proofs (E9): the chargeable gate is implemented and G3-V1–V5 are proven with mocked exec at `68ab56a4`, advancing the G3 gap row to `dev-proven` while the connector's read-only rungs stay unchanged. Revision 1.5.0 plans the MCP Core execution-backend integration as a future roadmap increment (F6, G5, Phase E): the plugin's bundled remote MCP Core server (`CallCLI`/`RunScript`/`RunIaC`/`GetTask`) is recorded as a planned alternative/complement to the host CLI bridge, with named VCCs and related-repository reuse, but it stays `undocumented` and demand-gated — no rung advances and no implementation or MCP Core dispatch is authorized. Revision 1.6.0 records G5 design-level closure on the baselined MCP Core execution-backend design record (E10): ADR-4 and the credential-boundary review named in Phase E are authored at `c8eb2a5c`, advancing the G5 gap row to `spec-complete` locally while the backend itself stays unimplemented and both its rungs stay `undocumented`; no implementation or MCP Core dispatch is authorized by this revision. Revision 1.7.0 records the MCP Core implementation proofs (E11): the backend abstraction (`connectors/alibaba-cloud-core-backend.mjs`) and the MCP Core adapter (`connectors/alibaba-cloud-core-mcp.mjs`) are implemented and MCP-V1–V5 are proven with mocked MCP transport at `87f6e0bd`, advancing the G5 gap row to `dev-proven` locally while the connector's read-only rungs stay unchanged and the MCP Core delivered rung stays `undocumented`; no live MCP Core connection or dispatch is proven or authorized by this revision (MCP-V6 live read-only awaits separate, explicit operator MCP Core connection authority). Revision 1.8.0 plans the next bounded Phase E increment — admission of the MCP Core `RunScript` sandboxed multi-call tool (F7, V8, gap G6, roadmap Phase F): the remaining named backend tool not yet admitted by the implemented adapter. It records the required sandbox/code-execution boundary review, the read-only-first script-classification gate (chargeable scripts reuse the G3 recorded-estimate gate), and the shared async GetTask / human-approval model as named-but-unrun acceptance checks; no rung advances, no implementation or MCP Core dispatch is authorized, and `RunScript` stays `undocumented` until evidenced. The implementation lane consumed the baselined `@1.0.0` specification unchanged. This document specifies one bounded connector slice inside `agentic-gateway`: a host-bound Alibaba Cloud CLI capability exposed through the shared MCP registry with Tier 1 offline inspection and Tier 2 fail-closed read-only invocation. Provider and plugin names appear only as this reference implementation; the surrounding Gateway transport, registry, and tier contracts remain provider-neutral. No generic multi-cloud abstraction is claimed.

**0:** An operator using the Alibaba Cloud Core plugin (reference implementation: `alibabacloud-core@qoder-marketplace` 1.0.37, ten authoring skills plus a bundled constrained MCP Core server — `alibabacloud.mcp-proxy` over stdio, exposing the `AlibabaCloud___*` OpenAPI tools) can get CLI guidance and command suggestions, but has no Gateway-owned, inspectable, credential-safe invocation path comparable to the existing WhatsApp Cloud and Lark CLI connectors. Problem evidence is this operator request and the observed integration duplication across prior connector lanes; it is not market demand. Pain remains `unvalidated` economically.

**1:** One joined record that grounds the reuse surfaces, specifies the connector contract, tier gating, and fail-closed boundaries, and defines the smallest evidenced MVP slice with named checks. Target outcome: an operator can inspect an exact `aliyun` CLI command offline and, under explicit Tier 2 authority, dispatch one allowlisted read-only call with a typed result and cost log. Acceptance is V1–V5 below; observation period is the implementation lane plus one operator rehearsal.

**Authority:** Local source inspection and bounded authoring only. This lane writes one document. No live Alibaba Cloud call, no credential binding, no deployment, and no chargeable operation is authorized by this artifact; the single authorized live rehearsal was executed and receipted in the separate Phase C lane (E7). `local_rung` advances to `runtime-ready` on the Phase B and Phase C Evidence References (E4–E7); `delivered_rung` remains `undocumented` until remote receipts exist. The chargeable-gate capability's rung is tracked separately in the G3 gap row (`dev-proven` on E9, mocked exec only); no live chargeable dispatch is proven or authorized by this revision. The MCP Core execution backend (F6, G5, Phase E) has its ADR-4 and credential-boundary review baselined at the design level (E10) and is now implemented, with MCP-V1–V5 proven with mocked MCP transport at `87f6e0bd` (E11, G5 gap row `dev-proven` locally); its delivered rung stays `undocumented`, and no live MCP Core connection, credential binding, or remote dispatch is proven or authorized by this revision (MCP-V6 live read-only awaits separate, explicit operator MCP Core connection authority; chargeable MCP Core awaits spend authority). The `RunScript` sandboxed multi-call admission (F7, V8, G6, Phase F) is recorded as a planned future increment only: it requires a sandbox/code-execution boundary review extending the ADR-4 credential-boundary review, a read-only-first script-classification gate (chargeable scripts reuse the G3 recorded-estimate gate), and mocked-MCP-transport proof before any live dispatch; no `RunScript` implementation, connection, or dispatch is proven or authorized by this revision.

## PRD

### Purpose, scope, and user stories

Target operator: an integration owner who already runs Gateway transports and holds an Alibaba Cloud account. Target developer: a host owner who binds the `aliyun` CLI and credentials. Beneficiary: MCP clients that need safe inspection and bounded read-only cloud queries.

| Feature | MoSCoW | User story | Acceptance intent |
|---|---|---|---|
| F1 offline describe/build | Must | As an operator, I want deterministic offline command building so I can inspect exact outbound `aliyun` argv without holding secrets or dispatching | Build path is inspectable, stable, and network-free |
| F2 shared MCP registry exposure | Must | As a developer, I want `gateway.alibaba_cloud_core.describe` and `build_command` at Tier 1 and `call` at Tier 2 so the capability is reachable through existing Gateway discovery | Registry lists and executes the bounded tools under existing profile filtering |
| F3 fail-closed live-call gate | Must | As a host owner, I want live calls restricted to a read-only allowlist with explicit confirmation so no chargeable or write operation dispatches by default | Missing Tier 2 authority, allowlist miss, or missing confirmation returns a typed refusal before exec |
| F4 typed harness envelope | Must | As an operator, I want typed inputs, typed outputs, an emitted cost log, and a stated fallback for every invocation | Timeout, buffer cap, and typed error codes match the existing CLI-bridge contract |
| F5 multi-account resolution | Should | As an operator with a Resource Directory, I want explicit account-alias resolution and assume-role selection so queries target the intended member account | Unknown alias refuses; assume path requires an explicit account identifier |
| F6 MCP Core execution backend (future) | Should | As an operator, I want a Gateway-owned path to the plugin's bundled remote MCP Core server (`CallCLI`/`RunScript`/`RunIaC`/`GetTask`) so multi-call and IaC workflows are reachable through the shared registry without hand-rolled CLI chaining | A future increment specifies a backend abstraction, a new ADR plus credential-boundary review, and tier/gate contracts proven with mocked MCP transport; `undocumented` until evidenced (Phase E) |
| F7 RunScript sandboxed multi-call admission (future) | Should | As an operator, I want the MCP Core `RunScript` sandboxed Python tool admitted through the shared registry so pagination, List-to-Describe enrichment, and multi-resource collection run as one self-contained script instead of hand-chained `CallCLI` round-trips | A future increment specifies a sandbox/code-execution boundary review, script-authoring validation (reachable module-level `call_cli()`, no imports/comments/sensitive names/credentials/host paths), a read-only-first script-classification gate (chargeable scripts reuse the G3 recorded-estimate gate), and the shared async `GetTask` / human-approval model, proven with mocked MCP transport; `undocumented` until evidenced (Phase F) |

Won't (this MVP increment): Terraform/RunIaC generation or import, RunScript Python generation, write or chargeable operations beyond the G3 gate, credential storage or rotation, a new remote deployment surface, and skill discovery. These are recorded, not silently dropped. The MCP Core execution backend (`CallCLI`/`RunScript`/`RunIaC`/`GetTask`) is now recorded as a planned future increment (F6, Phase E) rather than an implicit exclusion; it remains out of scope for the current MVP and requires a new ADR plus a credential-boundary review before any implementation, because the MCP Core server is remote and handles credentials server-side (unlike the host CLI bridge of ADR-2). `RunScript` admission specifically is now recorded as a planned future increment (F7, V8, Phase F) — the remaining named Phase E backend tool not yet admitted by the implemented adapter; it stays out of scope for the current MVP and requires a sandbox/code-execution boundary review plus a read-only-first script-classification gate before any implementation.

### Pain-point-to-feature mapping

| Feature | Pain point | Hook | Break | Fix | Close | Min-time-resource-max-value note |
|---|---|---|---|---|---|---|
| F1 | Hand-assembled `aliyun` commands fail on parameter syntax and cost retry cycles; plugin suggestions are not a Gateway-owned inspectable contract | "Inspect the exact command before anything runs" | Today no Gateway surface projects exact argv offline | Offline `describe`/`build_command` over a bounded contract table | Exact argv plus tool contract returned with zero dispatch | Reuse `connectors/lark-cli.mjs` bridge shape and `mcp/schemas.mjs` helpers; new delta is only the Alibaba Cloud contract table |
| F3 | Agent-triggered cloud calls can spend money or mutate resources without cost authority | "No spend or mutation without an explicit gate" | Generic call surfaces can dispatch chargeable operations | Read-only allowlist + Tier 2 gate + `confirmCall` before exec | Typed refusal receipt precedes any exec; cost log emitted on success | Reuse existing Tier 1/Tier 2 gating in `mcp/tools.mjs`; new delta is the allowlist and refusal codes |

Pain evidence: operator request plus prior connector-lane duplication (scoped problem evidence). WTP unmeasured; no `demand-proven` claim.

### Success metrics and time-to-value

| Metric | Target | Method |
|---|---|---|
| TTV | ≤ 10 minutes from clean lane checkout to first inspectable offline command on a host with the `aliyun` CLI installed | Estimate at Phase 0; validate on a clean environment before Phase 3 sign-off |
| Inspection cost | 0 tokens and $0 for every describe/build/read route | Tier 1 offline path; registry test asserts no exec |
| Dispatch safety | 0 chargeable or write dispatches without a future explicit gate | Allowlist test with mocked exec asserts refusal before exec |

### Success criteria (VCCs)

| VCC | Measurable end state | Check | Current state |
|---|---|---|---|
| V1 | `describe` lists the bounded tool contracts with no network and no credential read | `node --test test/alibaba-cloud-core.test.mjs` (describe suite) | dev-proven (E4–E6) at `f4554455` |
| V2 | `build_command` projects exact `aliyun` argv from typed args and rejects secret-bearing arguments | Same file, build suite | dev-proven (E4–E6) at `f4554455` |
| V3 | Shared registry lists describe/build at Tier 1 and exposes `call` only under Tier 2 | `node --test test/alibaba-cloud-core-mcp.test.mjs` plus `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1 npm test` | dev-proven (E4–E6) at `f4554455` |
| V4 | Live call refuses before exec on missing Tier 2, allowlist miss, missing `confirmCall`, or unavailable CLI/identity; errors are typed | Mocked-exec suite in `test/alibaba-cloud-core.test.mjs` | dev-proven (E4–E6) at `f4554455`; mocked exec only |
| V5 | Account-alias resolution refuses unknown aliases; assume path requires an explicit account identifier | Same file, multi-account suite | dev-proven (E4–E6) at `f4554455` |
| V6 | One live read-only call against an operator-configured `aliyun` CLI returns a typed result and cost log | Operator rehearsal receipt, exact revision named | Evidenced (E7) at connector revision `16ec1668`; receipt merged at `7893dc1e` |
| V7 | A future MCP Core backend exposes bounded MCP Core tools through the shared registry under explicit tier gating, with a typed refusal before any remote dispatch and a new ADR + credential-boundary review on record | Future implementation lane: mocked-MCP-transport suite plus registry test; live MCP Core rehearsal only under separate operator connection authority | undocumented (planned, Phase E); no implementation authorized by this revision |
| V8 | A future `RunScript` admission exposes the sandboxed multi-call tool through the shared registry under explicit tier gating, validates script authoring (reachable module-level `call_cli()`, no imports/comments/sensitive names/credentials/host paths), classifies scripts read-only-first (chargeable scripts reuse the G3 recorded-estimate gate + confirmation + human approval), and reuses the bounded async `GetTask` / never-auto-approved approval model, with a typed refusal before any remote dispatch and a sandbox/code-execution boundary review on record | Future implementation lane: mocked-MCP-transport suite plus registry test; live `RunScript` rehearsal only under separate operator connection authority (and spend authority for chargeable scripts) | undocumented (planned, Phase F); no implementation authorized by this revision |

## TAD

### Architecture and component inventory

Shape vocabulary for all diagrams: rectangle = service/component, rounded = external actor, diamond = decision, database = store, double edge = boundary gateway.

| Component | File / owner | Reuse-or-new | Role |
|---|---|---|---|
| CLI bridge contract | `connectors/alibaba-cloud-core.mjs` + `.d.mts` (agentic-gateway) | New; pattern reused from `connectors/lark-cli.mjs` | Validate typed args, build argv, single dispatch via `execFile`, project JSON, emit cost log |
| Cloud tool specs | `mcp/tools-cloud.mjs` (agentic-gateway) | New module; composed by existing `mcp/tools.mjs` like `mcp/tools-messaging.mjs` | `gateway.alibaba_cloud_core.describe`, `build_request`-style `build_command`, Tier 2 `call` |
| Shared registry | `mcp/tools.mjs` (agentic-gateway) | Reuse unchanged contract | Tier gating (`AGENTIC_GATEWAY_ENABLE_TIER2=1`), profile filtering, annotations from `mcp/schemas.mjs` |
| Tests | `test/alibaba-cloud-core.test.mjs`, `test/alibaba-cloud-core-mcp.test.mjs` | New; node --test pattern reused | V1–V5 with injectable `execFileImpl`, no live dispatch |
| Lane lifecycle | `agentic-os` (node_modules dependency) | Reuse unchanged | START/LAND/END, checks, receipts |
| Portable skill projection | `agentic-skills` catalog via existing Gateway refresh flow | Reuse; deferred (Should) | Optional projection of plugin guidance skills; no second skill owner |
| MCP Core backend adapter (planned, Phase E) | future `connectors/alibaba-cloud-core-mcp.mjs` + a backend abstraction in `agentic-gateway` | New; not in MVP | Bridge the plugin's bundled remote MCP Core server (`CallCLI`/`RunScript`/`RunIaC`/`GetTask`) behind the same shared registry; requires a new ADR + credential-boundary review and mocked-transport proof before any live dispatch |
| RunScript admission (planned, Phase F) | future `RunScript` route in `connectors/alibaba-cloud-core-mcp.mjs` + a script-classification gate in `agentic-gateway` | New; not in MVP | Admit the sandboxed multi-call `RunScript` tool behind the same shared registry: script-authoring validation, read-only-first classification (chargeable scripts reuse the G3 gate), shared async `GetTask` / human-approval model; requires a sandbox/code-execution boundary review extending ADR-4 and mocked-transport proof before any live dispatch |

One owning component per capability; no second registry, store, or ledger is introduced.

### Runtime topology

**Diagram D1** · Class: Runtime topology · Notation: flowchart TB · Version: 1 — 2026-12-17
**Caption**: Credentials never cross the operator-host boundary; the Gateway bridge passes argv only, and the Tier 2 gate is the single boundary gateway to live dispatch.

```mermaid
flowchart TB
  subgraph caller_boundary["Caller boundary"]
    client("MCP client<br/>(agent or operator)")
  end
  subgraph gateway_host["Gateway host boundary"]
    http["server.mjs<br/>/mcp surface"]
    registry["mcp/tools.mjs<br/>shared registry"]
    cloudtools["mcp/tools-cloud.mjs<br/>cloud tool specs"]
    bridge["connectors/alibaba-cloud-core.mjs<br/>typed CLI bridge"]
  end
  subgraph operator_host["Operator host boundary — credentials stay here"]
    cli["aliyun CLI<br/>host binary"]
    profiles[("CLI profile store<br/>host-owned credentials")]
  end
  subgraph provider_boundary["Provider boundary"]
    api("Alibaba Cloud OpenAPI<br/>reference implementation")
  end
  client -->|"MCP request"| http
  http --> registry
  registry --> cloudtools
  cloudtools ==>|"Tier 2 gate"| bridge
  bridge -->|"execFile argv — no secrets in args"| cli
  cli --> profiles
  cli -->|"HTTPS"| api
```

| Node | Boundary | Role | Trust note |
|---|---|---|---|
| client | Caller | Issues MCP requests | Untrusted args; never carries secrets |
| http | Gateway host | Serves `/mcp` | Existing transport, unchanged |
| registry | Gateway host | Tier gating and profile filtering | Reused contract |
| cloudtools | Gateway host | Bounded tool specs | New module, existing composition |
| bridge | Gateway host | Typed argv build and single dispatch | New connector; no credential read |
| cli | Operator host | Executes `aliyun` | Host-owned binary and identity |
| profiles | Operator host | Credential store | Never read or projected by the bridge |
| api | Provider | Fulfills read-only OpenAPI calls | Reached only by the CLI |

### Orchestration / harness flow

**Diagram D2** · Class: Orchestration / harness flow · Notation: flowchart LR · Version: 1 — 2026-12-17
**Caption**: Every request terminates in either an offline projection or a typed refusal unless the Tier 2 gate, read-only allowlist, and explicit confirmation all pass; exactly one bounded dispatch is possible per call.

```mermaid
flowchart LR
  req("Caller request") --> tier{"Tier gate"}
  tier -->|"Tier 1"| build["Offline describe /<br/>build_command"]
  build --> proj["Typed projection<br/>+ cost log"]
  tier -->|"Tier 2 enabled"| allow{"Read-only allowlist<br/>+ confirmCall?"}
  allow -->|"missing"| refuse["Typed refusal<br/>before exec"]
  allow -->|"pass"| exec["Single CLI dispatch<br/>timeout + buffer cap"]
  exec --> proj
  proj --> out("Caller response")
```

| Stage | Owner | Bound | Failure mode |
|---|---|---|---|
| Tier gate | `mcp/tools.mjs` | Tier 2 off by default | `call` absent from listing |
| Offline build | connector | 0 network, 0 credential reads | Typed validation error |
| Allowlist + confirm | connector | Read-only tools only; `confirmCall === true` | Typed refusal before exec |
| Dispatch | connector via `execFile` | One dispatch per call; timeout ≤ 300 s; maxBuffer 512 kB; no auto-retry | Typed `CLI_REQUEST_FAILED` / `INVALID_JSON` |
| Projection | connector | Typed output + emitted cost log (duration, exit, bytes) | Fallback: refusal receipt, never partial silent success |

The loop bound is structural: one request → at most one dispatch → one projection; there is no iterative agent loop inside the connector. A harness retrying on failure is bounded by the caller's own max-iteration budget and the two-failed-fixes restart rule.

### Flow classification

| Flow type | Disposition | Reason |
|---|---|---|
| User workflow | Not applicable | Single operator role; the request/response order is fully specified by D2; no multi-actor event sequence exists in this slice |
| Workflow (system) | Covered by D2 | Tier gate → allowlist → dispatch order is the system workflow |
| Data flow | Not applicable | No persistence or transformation pipeline; request/response projection is inline and specified by the D2 stage table and the bridge contract |
| Orchestration / harness | D2 | AI control path from caller to dispatch to projection |
| Topology | D1 | Four runtime boundaries with a credential trust boundary |

### Boundaries

- Credentials remain host-owned in the `aliyun` CLI profile store; caller arguments never carry secret material; the bridge never reads profile files.
- Live dispatch is fail-closed: Tier 2 must be explicitly enabled, the tool must be on the read-only allowlist, and `confirmCall` must be true. Any miss returns a typed refusal before exec.
- Write, chargeable, Terraform/RunIaC, and RunScript operations are refused in this increment. A future chargeable gate must require a recorded cost estimate plus explicit confirmation; the plugin's cost-estimation guidance is authoring input, not a provider-backed $0 billing cap.
- The MCP Core execution backend (remote `CallCLI`/`RunScript`/`RunIaC`/`GetTask`) is a planned future increment (F6, Phase E), not part of this MVP. It differs fundamentally from the host CLI bridge (ADR-2): the MCP Core server is remote and handles credentials server-side, and `RunIaC`/`RunScript` can provision or mutate multi-resource stacks. Adopting it therefore requires a new ADR and a credential-boundary review before any implementation, plus the same fail-closed tier gating and a recorded cost estimate for any chargeable stack. No MCP Core connection or dispatch is authorized by this revision.
- `RunScript` admission (F7, Phase F) is a planned future sub-increment, not part of this MVP. Unlike single-command `CallCLI`, a `RunScript` payload is a restricted Python script whose injected `call_cli()` can target several OpenAPI actions — read-only or chargeable — so the gate cannot classify by tool name alone: it must validate script authoring (reachable module-level `call_cli()`; no imports/comments, sensitive names, credentials, profiles, shell flags, or host file paths; no CLI meta products) and classify the script's API surface read-only-first, routing any chargeable script through the G3 recorded-estimate gate plus confirmation and human approval. It reuses the implemented bounded `GetTask` polling and never-auto-approved `ApprovalPending` model and one-submission-per-task ledger. Adopting it requires a sandbox/code-execution boundary review extending the ADR-4 credential-boundary review (the script runs in a provider-side sandbox; the Gateway still never holds or projects credentials) and mocked-MCP-transport proof before any live dispatch. No `RunScript` connection or dispatch is authorized by this revision.
- $0 FOSS runtime bounds apply: <600 lines per file, <500 kB per chunk; no new paid dependency.
- This authoring lane makes no live cloud call. Local runtime readiness and delivered production proof remain separate rungs.

### Invocation Register

| Route | Identity | Tier | Cost |
|---|---|---|---|
| MCP tool | `gateway.alibaba_cloud_core.describe` | 1 | 0 tokens, offline |
| MCP tool | `gateway.alibaba_cloud_core.build_command` | 1 | 0 tokens, offline |
| MCP tool | `gateway.alibaba_cloud_core.call` | 2, gated | Host CLI execution; read-only allowlist |

No `/`, `#`, or `@` route is added by this slice; federation stays on the existing MCP surface.

### Lanes and Deploy Boundary Register

| Lane | Surface | State |
|---|---|---|
| authoring | This document and the future connector lane in `agentic-gateway` | Open; writes only reserved paths |
| mirror | Protected `main` via reviewed PR and required CI | Closed to authoring commands |
| delivery | Existing guarded Cloudflare Worker release path | Closed; no new remote surface in this increment |

| Boundary | Gate | State |
|---|---|---|
| authoring → mirror | Named checks green at exact head, review, Integration Receipt | Closed until LAND/END receipts exist |
| mirror → delivery | Operator instruction, exact protected revision, cost/quota authority, rollback target | Closed; no operator instruction exists |

### Related repository integration

| Repo | Join | Change |
|---|---|---|
| agentic-gateway | Sole owner of connector, tool specs, tests | This record + successor implementation lane; future MCP Core backend adapter + backend abstraction (Phase E, F6) |
| agentic-os | Lifecycle governance via existing `node_modules/agentic-os` | None; reuse START/LAND/END and checks |
| agentic-skills | Portable skill catalog; existing refresh flow | None now; optional Should projection later, single owner preserved; future projection of `mcp-core-best-practices` guidance (Phase E) |
| agentic-base | Settings host adapter is the future credential-binding UI surface | None; named as a gap, not a dependency of the MVP; future MCP Core connection-config surface (Phase E), still operator-owned credentials |

## ADR

### ADR-1: Reuse the shared MCP registry and tier gating

**Decision:** Compose a new `mcp/tools-cloud.mjs` module into the existing `mcp/tools.mjs` registry, mirroring `mcp/tools-messaging.mjs`.
**Alternatives:** a standalone Alibaba Cloud MCP registry; a private non-shared invocation path.
**Why:** Preserves interoperability, profile filtering, and Tier 2 semantics already proven by the WhatsApp and Lark slices; avoids a second invocation model (`duplicate-owner`).
**Consequences:** The slice inherits transport semantics and gating unchanged. Revisit if the registry contract itself changes.

### ADR-2: Host CLI bridge instead of a direct SDK or OpenAPI HTTP client

**Decision:** Bridge the host `aliyun` CLI via injectable `execFile`, following `connectors/lark-cli.mjs`.
**Alternatives:** typed product SDKs in-process; generic OpenAPI HTTP signing in the Worker.
**Why:** Credentials stay in the host profile store, no new dependency or signing code enters the bundle, $0 runtime bounds hold, and the pattern is already test-proven. SDK/HTTP paths would pull credential handling and bundle weight into the Gateway.
**Consequences:** A host with the configured CLI is required for live calls; the Worker-delivered surface keeps only the offline Tier 1 path unless a host bridge is present. Revisit if a delivered live-call requirement appears; that needs a new ADR and credential-boundary review.

### ADR-3: Fail-closed read-only allowlist; chargeable gate deferred

**Decision:** MVP dispatches only allowlisted read-only tools under Tier 2 plus `confirmCall`. Write/chargeable operations refuse outright; a future gate must pair a recorded cost estimate with explicit confirmation.
**Alternatives:** open call surface with confirmation only; per-tool billing caps claimed from plugin guidance.
**Why:** Plugin cost-estimation guidance is not provider-backed billing authority; an open surface risks spend without evidence (`unproven-claim`).
**Consequences:** `local_rung` can advance on mocked and live read-only proof while `delivered_rung` stays `undocumented` until remote receipts exist. Recovery: any observed unsafe dispatch trips the allowlist test and blocks the lane.

## MVP

### Smallest complete slice

1. Offline `describe` and `build_command` over a bounded read-only contract table (V1, V2).
2. Shared registry exposure with Tier 1/Tier 2 split (V3).
3. Fail-closed live gate with typed refusals and cost log, proven with mocked exec (V4).
4. Explicit multi-account resolution refusals (V5, Should).
5. One operator-rehearsed live read-only call (V6) — only after operator authority exists.

### Demo beat table (F1/F3, budget 5 minutes)

| Beat | Bound | Content |
|---|---|---|
| Hook | 30 s | "Inspect the exact cloud command before anything runs" |
| Probe | 60 s | Show a hand-written CLI attempt failing on parameter syntax |
| Reveal | 60 s | V1/V2: offline `build_command` returns exact argv, zero dispatch |
| [domain action] | 90 s | Operator runs `gateway.alibaba_cloud_core.call` on an allowlisted read-only tool; show the cost log; then show a non-allowlisted tool refusing before exec (V4) |
| Close | 60 s | Rung split: local proof vs delivered proof; no spend without a gate |

Sum of bounds = 300 s, within the 5-minute feature budget. Reveal anchors to V1/V2; the domain action is the product's own MCP invocation, not a hardcoded channel.

### Current rung

- **Local rung:** `runtime-ready` — V1–V5 evidenced by mocked-exec suites and green CI at `f4554455` (E4–E6), and V6 evidenced by one operator-authorized live read-only rehearsal at connector revision `16ec1668` (E7). Read-only scope only. The separate chargeable-gate capability is `dev-proven` with mocked exec at `68ab56a4` (E9, G3-V1–V5); no live chargeable path is proven or authorized (G3-V6 unrun, explicit spend authority absent).
- **Delivered rung:** `undocumented` — no deployment, no remote provider receipt.

## GTM

### Immediate value path

Reduced integration effort for operators already using Gateway transports who want a credential-safe Alibaba Cloud read capability without a second runtime model. Not a market-validated product by itself.

### Buyer and offer hypothesis

| Dimension | Current state |
|---|---|
| Buyer | Hypothesized integration owner / technical operator |
| Pain frequency | Observed technically (this request, prior lanes), not economically measured |
| WTP | Unverified |
| Delivery mode | Local host bridge; existing Cloudflare Free target for the offline surface only |
| First-dollar path | Not evidenced in this revision |

### Monetization

Explicitly deferred (PAG-070): this is an internal interoperability slice with no monetization mechanism in this increment. `mechanism-proven` and `demand-validated` are both untracked; no first-dollar claim is made. Nearest hypothetical stream, if external demand appears: paid integration support for multi-cloud connector setups — ranked after any evidenced pain, not before.

### Roadmap

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| A: baselined joined record (this lane) | Operator request / 1 | WhatsApp/Lark doc precedent / one doc / Integration Engineering | Lane admission / doc checks green at reviewed head | ≤ 1 h active; $0; ≤ 600 lines | If checks fail twice on the same cause, record learning, restart clean |
| B: connector MVP (V1–V5) | Same pain / 1 | lark-cli bridge + tier gating / connector, specs, tests / Integration Engineering | A baselined / V1–V5 evidence references | ≤ 4 h active; ≤ 60 k tokens; $0; <600 L/file | Two failed fixes of one check → clean-context restart; allowlist regression blocks lane |
| C: live read-only proof (V6) | Same pain / 1 | B receipt / rehearsal receipt / operator | External wait: operator-configured `aliyun` CLI + account authority; recheck on operator confirmation | ≤ 30 min active; read-only; $0 target, no billing claim | No authority → stay at B rung; no chargeable call ever |
| D: Should extensions (multi-account depth, skill projection) | Hypothesis / 2 | F5 + agentic-skills refresh / delta per extension / Integration Engineering | B accepted + named demand signal / new VCCs per extension | Re-estimated at entry | Won't items stay Won't until a new increment records them |
| E: MCP Core execution-backend integration (F6, future) | Hypothesis / 2 | Host CLI bridge + shared registry + plugin `mcp-core-best-practices` guidance / backend abstraction + MCP Core adapter + new ADR + credential-boundary review / Integration Engineering | B accepted + G3 gate proven + named demand signal / V7 plus new VCCs per backend tool | Re-estimated at entry; operator MCP Core connection authority required; progression explore → validate → codify → restrict (discovery/docs read-only first, then `CallCLI`, then `RunScript`, then `RunIaC` stacks); $0 offline inspection preserved | New ADR + credential-boundary review gate any implementation; mocked-MCP-transport proof before any live dispatch; chargeable stacks reuse the G3 recorded-estimate gate; no live MCP Core call without separate operator authority |
| F: RunScript sandboxed multi-call admission (F7, future) | Hypothesis / 2 | Implemented MCP Core adapter + shared async `GetTask`/approval model + G3 gate + plugin `mcp-core-best-practices` / `alibabacloud-mcp-core-script-generate` guidance / `RunScript` route + script-authoring validation + read-only-first script-classification gate + sandbox/code-execution boundary review / Integration Engineering | E read-only/`CallCLI`/`RunIaC` proven + sandbox/code-execution boundary review baselined + named demand signal / V8 plus new VCCs per script class | Re-estimated at entry; operator MCP Core connection authority required (and spend authority for chargeable scripts); read-only-first scripts before any chargeable script; $0 offline inspection preserved | Sandbox/code-execution boundary review gates any implementation; mocked-MCP-transport proof before any live dispatch; chargeable scripts reuse the G3 recorded-estimate gate + confirmation + human approval; never re-submit a script while awaiting approval; no live `RunScript` call without separate operator authority |

## Coverage record (C01–C16)

| ID | Disposition | Source / owner | Evidence or gap | Next check |
|---|---|---|---|---|
| C01 | covered | PRD / Product Manager | Pain recorded, `unvalidated` economically | First external user signal |
| C02 | deferred | GTM / Product Manager | No sizing; internal slice | Revisit at first external buyer signal |
| C03 | covered | GTM + ADR-2 / Product Manager | Offer and alternatives recorded | MVP acceptance |
| C04 | covered | PRD / Product Manager | Stories, VCCs, offline reach; TTV estimate | TTV clean-environment validation |
| C05 | covered | TAD / System Architect | D1, D2, inventory, boundaries | Implementation lane grounding |
| C06 | covered | TAD boundaries / System Architect | Secret-leak and spend threat cases; typed fallback | V4 mocked refusal suite |
| C07 | covered | ADR-1..3 / System Architect | Alternatives, consequences, revisit triggers | Any contract change |
| C08 | covered | MVP / Integration Engineering | V1–V6 receipts exist (E4–E7); G3 design baselined (E8); G3-V1–V5 implementation proofs exist (E9); MCP Core backend design baselined (E10) and MCP-V1–V5 implementation proofs exist (E11, F6/Phase E); RunScript admission planned (V8, F7/Phase F, unrun); delivered gap explicit | G3-V6 live rehearsal (explicit spend authority); MCP-V6 live read-only (operator connection authority); RunScript sandbox-boundary review + mocked proof; delivered receipts |
| C09 | deferred | GTM / Product Manager | No channel yet | First external user |
| C10 | covered | TAD lanes / Integration Engineering | Lane workflow, refusal receipts as incident surface | END receipt |
| C11 | not-applicable | Operator (reviewer) | Solo-operator internal slice; no entity/hiring change | New external obligation |
| C12 | deferred | GTM / Product Manager | Serving cost = host CLI, $0 runtime; no unit economics | Monetization revisit |
| C13 | not-applicable | Operator (reviewer) | Bootstrap; no capital ask | Funding decision |
| C14 | covered | Context + lanes / Integration Engineering | Scope, bounds, checks named; Phase B and Phase C LAND/END receipts exist (E5–E7) | Phase D receipts |
| C15 | deferred | GTM / Product Manager | No audience projection requested | Deck/plan request |
| C16 | covered | Roadmap + gaps / Integration Engineering | Thresholds, successor trigger named; Phases B and C exited on E4–E7; Phase E (MCP Core backend) design baselined (E10) and MCP-V1–V5 implementation proven (E11); Phase F (RunScript admission) planned, demand-gated | Phase D entry; MCP-V6 live read-only; Phase F sandbox-boundary review |

Counts: 16/16 dispositioned; covered 10; deferred 4 (C02, C09, C12, C15); not-applicable 2 (C11, C13). Covered applicable domains: 10/14. A linked heading alone proves no VCC; V1–V6 are evidenced (E4–E7) and G3-V1–V5 are evidenced (E9); V7 (MCP Core backend) is designed (E10) and implemented with MCP-V1–V5 proven with mocked MCP transport (E11, G5 `dev-proven` locally), but its delivered rung stays `undocumented` and MCP-V6 live read-only is unrun (Phase E); V8 (RunScript admission) is planned only (F7, Phase F, G6 `undocumented`), no implementation or dispatch authorized; delivered claims remain unevidenced.

## Evidence

| ID | Evidence | Result |
|---|---|---|
| E1 | Source inspection at `agentic-gateway` main `d5bf08c`: `connectors/lark-cli.mjs`, `connectors/whatsapp-cloud.mjs`, `mcp/tools.mjs` (Tier 2 gate via `AGENTIC_GATEWAY_ENABLE_TIER2`), `mcp/tools-messaging.mjs` | Confirms reuse surfaces: injectable exec bridge, tier annotations, registry composition |
| E2 | Session plugin manifest inspected at `alibabacloud-core@qoder-marketplace` 1.0.37: ten authoring skills plus a bundled constrained MCP Core server (`mcp.json`: `alibabacloud-core`, stdio, `uvx alibabacloud.mcp-proxy@latest`) exposing the `AlibabaCloud___*` OpenAPI tools (`SearchApis`/`GetApiDefinition`/`ListApis`/`ListProducts`/`ListProductRegions`/`GenerateCLICommand`/`CallCLI`/`RunScript`/`GetTask`/`RunIaC`/`GetPresignedUrl`/`SearchDocuments`/`GetDocument`/`GetDocumentTree`/`GrepDocuments`) | Confirms the plugin ships both authoring guidance and a remote MCP Core execution surface; the current MVP still bridges only the host `aliyun` CLI (ADR-2), and the MCP Core backend is the planned future increment (F6, Phase E) |
| E3 | `docs/prd-tad-adr-mvp-gtm-agentic-gateway-whatsapp-cloud.md` at the same revision | Confirms the joined-record precedent and rung-split discipline |
| E4 | Lane-local full suite `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1 npm test` at lane head `68fb9f47d209a8387a6dfd3139759aa2e9cdf1b8` (worktree `device-0232231d4a19--alibaba-cloud-core-mvp`): 536 tests, 536 pass, 0 fail, 0 skipped; includes `test/alibaba-cloud-core.test.mjs` (10 tests) and `test/alibaba-cloud-core-mcp.test.mjs` (7 tests) | V1–V5 proven with injectable mocked `execFileImpl`; zero live dispatch, zero credential read |
| E5 | PR #129 Integration Gate green (run `49939808879`, job `153924595655`) at exact head `68fb9f47d209a8387a6dfd3139759aa2e9cdf1b8`; squash-merged to protected `main` as `f45544550dbd1f758d97fe686d4fecd899d3919a` | V1–V5 receipts integrated at revision `f4554455`; 11 changed paths match the merged tree exactly |
| E6 | Protected-push Integration run `49940041513` green at `f45544550dbd1f758d97fe686d4fecd899d3919a`; agentic-os dev-release receipt `ready:true`, lane END `workspaceClosed:true` | Integrated revision re-proven on `main`; Phase B lane closed with merge, sync, and cleanup receipts |
| E7 | `qualification/alibaba-cloud-core-v6-rehearsal.md` merged at `7893dc1e1fd9d0f683e5a6c078853986f30727f9` (PR #131): one confirmed `sts/GetCallerIdentity` dispatch via `callAlibabaCloudCoreTool` at connector revision `16ec1668`, host `aliyun-cli` 3.6.6, operator-configured default profile; costLog `{durationMs:236, stdoutBytes:209, exitCode:0, dispatched:true}`; result digest `sha256:73a02d59ff0e8d04cdf8ad908595d6b866cf2cd86238098cd6d1a3712d7aeb3c` (identity values redacted, public repo) | V6 proven: typed live read-only result plus emitted cost log; exactly one dispatch, credentials host-owned, G2 host-binding gap closed |
| E8 | `docs/chargeable-gate-design-alibaba-cloud-core.md` merged at `daae0738d033de0a928fbc5f4a1535a09524adc7` (PR #133): decisions D1–D5 — provider-quote hierarchy (`--estimate-cost`, quote-only), digest-bound CostEstimateRecord (TTL ≤ 15 min, four cost natures, operator-supplied assumptions), one-confirmation-one-dispatch contract, single-step MVP scope, separate chargeable allowlist + gate ordering + typed refusals; G3-V1–V6 acceptance checks named but unrun | G3 closed at the design level: cost-estimate source and confirmation contract are baselined; the chargeable capability itself remains unimplemented and unproven |
| E9 | G3 implementation lane `alibaba-cloud-core-g3-implementation` (worktree `device-0232231d4a19--alibaba-cloud-core-g3-implementation`): lane-local full suite `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1 npm test` at lane head `14e5792fa5856101b8dc585fa9c65c3cd7cbf36c` — 549 tests, 549 pass, 0 fail, including `test/alibaba-cloud-core-chargeable.test.mjs` (10 tests) proving G3-V1–V5 with injectable mocked `execFileImpl` (all eight typed refusals pre-exec with zero dispatch; one-confirmation-one-dispatch incl. reuse, clone, and fresh-confirmation-on-same-record refusal; argv-drift refusal plus flag-strip positive control; operator-only FUTURE assumptions). PR #135 Integration Gate green (run `49951577453`) at exact head `14e5792fa`; squash-merged to protected `main` as `68ab56a4a872097b7275942b0c8a1c78b33cf5d3`; protected-push Integration run `49951724153` green at `68ab56a4`; 8 changed paths match the merged tree exactly. Chargeable surface: separate allowlist with one D4 single-step admission (`ecs/ModifyPrepayInstanceSpec`), offline quote builder, D2 record validation, D5 gate order, costLog + OrderId capture; read-only surface unchanged | G3-V1–V5 proven with mocked exec at `68ab56a4`; the chargeable gate is implemented and fail-closed. G3-V6 (live chargeable rehearsal) remains unrun and requires separate explicit operator spend authority; no live chargeable dispatch is evidenced |
| E10 | `docs/mcp-core-backend-design-alibaba-cloud-core.md` merged at `c8eb2a5cf800ec734292b369cc9b35703c044e01` (PR #138): decisions D1–D6 — ADR-4 MCP Core backend complements the host CLI bridge via a backend abstraction (`host-cli` \| `mcp-core`) behind the same shared registry/tier gate; credential-boundary review (remote + server-side-credentialed, operator-configured connection out-of-band, Gateway never holds/reads/projects credentials, no secret-bearing payloads, presigned-URL auth stays in the URL); 15-tool tier classification (offline Tier 1 stays the host-CLI contract table, MCP Core discovery/docs are read-only remote → gated Tier 2); fail-closed gate ordering + `ALIBABA_CLOUD_CORE_MCP_*` refusal codes; async task + human-approval model (never auto-approve); read-only-first increment; MCP-V1–V6 acceptance checks named but unrun | G5 closed at the design level: ADR-4 and the credential-boundary review named in Phase E are baselined; the MCP Core backend itself remains unimplemented and unproven, and no MCP Core connection or dispatch is evidenced |
| E11 | MCP Core implementation lane `alibaba-cloud-core-mcp-core-implementation` (worktree `device-0232231d4a19--alibaba-cloud-core-mcp-core-implementation`): lane-local full suite `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1 npm test` at lane head `180e97222fae0e52430d16d94fb852a25860ccb9` — 556 tests, 556 pass, 0 fail, including `test/alibaba-cloud-core-mcp-backend.test.mjs` (7 tests) proving MCP-V1–V5 with injectable mocked `mcpCallImpl` (backend abstraction selects `host-cli` vs `mcp-core` per route with the registry/tier contract unchanged; read-only refusals on backend-off/allowlist-miss/missing-confirmCall with zero dispatch; secret-bearing payload refusal and a payloads-only credential boundary; RunIaC plan preview-only and apply/destroy plan-before-apply + digest-bound record + confirmation + operator HITL approval never auto-approved + one-dispatch ledger; bounded GetTask polling that never re-submits and stops on terminal/pending states). PR #140 Integration Gate green (run `49962375420`) at exact head `180e9722`; squash-merged to protected `main` as `87f6e0bd6f50b664dbeba5e83ddca75b4e8e808b`; protected-push Integration run `49962565692` green at `87f6e0bd`; 7 changed paths match the merged tree exactly. MCP Core surface: backend abstraction `connectors/alibaba-cloud-core-backend.mjs`, adapter `connectors/alibaba-cloud-core-mcp.mjs` (read-only remote allowlist + CallCLI read-only guard, separate chargeable allowlist `RunIaC`, `ALIBABA_CLOUD_CORE_MCP_*` refusals, opt-in `AGENTIC_GATEWAY_ENABLE_MCP_CORE`), two new Tier 2 tools `gateway.alibaba_cloud_core_mcp.call`/`.call_chargeable`; the host CLI read-only surface is unchanged | MCP-V1–V5 proven with mocked MCP transport at `87f6e0bd`; the MCP Core backend is implemented and fail-closed. MCP-V6 (live read-only rehearsal) remains unrun and requires separate, explicit operator MCP Core connection authority; chargeable MCP Core requires spend authority; no live MCP Core dispatch is evidenced |

No delivered evidence exists yet; any delivered claim waits on remote receipts. G3-V1–V5 implementation proofs exist (E9) and MCP-V1–V5 implementation proofs exist (E11); any live chargeable operation still waits on G3-V6 plus explicit operator spend authority, and any live MCP Core dispatch waits on MCP-V6 plus explicit operator MCP Core connection authority. `RunScript` admission (V8, F7, Phase F) is planned only — no sandbox/code-execution boundary review, implementation, or mocked-transport proof exists yet, and no `RunScript` dispatch is evidenced or authorized.

## Readiness, gaps, and next action

### Readiness statement

This slice is **runtime-ready locally, read-only only**: `local_rung` is `runtime-ready` on E4–E7 — V1–V5 proven with mocked exec and green CI at `f4554455`, V6 proven by one operator-authorized live read-only rehearsal at connector revision `16ec1668` (receipt merged at `7893dc1e1fd9d0f683e5a6c078853986f30727f9`). `delivered_rung` remains `undocumented`: no deployment or remote receipt exists. The G3 chargeable gate is implemented and `dev-proven` with mocked exec at `68ab56a4` (E9, G3-V1–V5); it stays fail-closed, and no live chargeable operation is proven or authorized before G3-V6 is evidenced under separate, explicit operator spend authority. The MCP Core execution backend (F6, G5, Phase E) has its ADR-4 and credential-boundary review baselined at the design level (E10) and is now implemented, with the backend abstraction + MCP Core adapter proven by MCP-V1–V5 with mocked MCP transport at `87f6e0bd` (E11, G5 gap row `dev-proven` locally); its delivered rung stays `undocumented`, and no live MCP Core connection or dispatch is proven or authorized by this revision — MCP-V6 live read-only awaits separate, explicit operator MCP Core connection authority, and chargeable MCP Core awaits spend authority. The `RunScript` sandboxed multi-call admission (F7, V8, G6, Phase F) is planned only and stays `undocumented`: it requires a sandbox/code-execution boundary review extending ADR-4, a read-only-first script-classification gate (chargeable scripts reuse the G3 recorded-estimate gate), and mocked-MCP-transport proof before any live dispatch; no `RunScript` implementation, connection, or dispatch is proven or authorized by this revision.

### Open gaps

| Gap | Local rung | Delivered rung | Missing evidence |
|---|---|---|---|
| G1 connector implementation | dev-proven | undocumented | Closed locally by E4–E6 (V1–V5 at `f4554455`); delivered receipt still missing |
| G2 operator CLI authority | runtime-ready | undocumented | Closed locally by E7 (host `aliyun-cli` 3.6.6, operator-configured profile, one live read-only rehearsal); delivered receipt still missing |
| G3 chargeable gate | dev-proven | undocumented | Design closed by E8 (`daae0738`); G3-V1–V5 proven with mocked exec at `68ab56a4` (E9); G3-V6 live chargeable rehearsal and explicit operator spend authority still missing; delivered receipt still missing |
| G4 economic validation | undocumented | undocumented | TTV validation, support cost, WTP evidence |
| G5 MCP Core execution backend | dev-proven | undocumented | Design closed by E10 (`c8eb2a5c`); backend abstraction + MCP Core adapter implemented and MCP-V1–V5 proven with mocked MCP transport at `87f6e0bd` (E11); MCP-V6 live read-only rehearsal and operator MCP Core connection authority still missing; chargeable MCP Core reuses the G3 recorded-estimate gate and awaits spend authority; delivered receipt still missing |
| G6 RunScript sandboxed multi-call admission | undocumented | undocumented | Planned only (F7, V8, Phase F); sandbox/code-execution boundary review extending ADR-4, script-authoring validation + read-only-first script-classification gate (chargeable scripts reuse the G3 gate), mocked-MCP-transport proof, and operator MCP Core connection authority all missing; no implementation or dispatch authorized by this revision |

### Next bounded action

Phase C is complete (E7), G3 is closed at the design level (E8), the G3 implementation lane proved G3-V1–V5 with mocked exec at `68ab56a4` (E9), and G5 is closed at the design level (E10) with its backend abstraction + MCP Core adapter implemented and MCP-V1–V5 proven with mocked MCP transport at `87f6e0bd` (E11). Next bounded action: MCP-V6 — one live read-only MCP Core rehearsal — only under separate, explicit operator MCP Core connection authority (the MCP Core server is remote and server-side-credentialed, unlike the host CLI bridge; the operator establishes the connection out-of-band and the Gateway never holds or projects credentials); a digest-bound, redacted receipt binds the single confirmed dispatch. G3-V6 — one operator-authorized live chargeable rehearsal (quote equals order amount, costLog + OrderId + reconciliation entry) — remains gated on separate, explicit operator spend authority; never implied by the design or the implementation proofs, and chargeable MCP Core stacks reuse the same G3 recorded-estimate gate. Phase D Should extensions only on a named demand signal. Phase F (`RunScript` sandboxed multi-call admission, F7/V8/G6) is the next planned Phase E sub-increment but is demand-gated and design-first: its bounded prerequisite is a sandbox/code-execution boundary review extending ADR-4 plus a read-only-first script-classification gate, then an implementation lane proving V8 with mocked MCP transport before any live `RunScript` dispatch (operator connection authority, and spend authority for chargeable scripts); no implementation or dispatch is authorized by this revision. Any delivered-rung claim requires a separate operator-instructed delivery lane with remote receipts; none is authorized by this revision.