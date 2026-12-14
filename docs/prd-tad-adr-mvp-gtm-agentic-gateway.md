---
title: "Capability gateway — reference implementation: agentic-gateway"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "1.2.0"
revision: "1.2.0"
prd_revision: "1.2.0"
tad_revision: "1.2.0"
adr_revision: "1.2.0"
mvp_revision: "1.2.0"
gtm_revision: "1.2.0"
date: "2026-12-14"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway"
local_rung: "runtime-ready"
delivered_rung: "undocumented"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--catalog-provider-alignment"
agent_id: "integration-engineer"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "d3"
surfaces:
  - "2D Renderer: D3 Graph"
---

# Capability gateway — reference implementation: agentic-gateway

## Context and authority

**Join:** `portable-capability-gateway@1.0.0`; one accountable owner, Integration Engineering. All five roles consume this exact revision. This update refreshes the existing joined gateway specification and records a separately scoped WhatsApp Cloud companion artifact. It preserves the record-acquisition claims and does not replace narrower capability specifications.

**0:** An operator/integrator requests reusable, economical acquisition across local analytical consumers. Separate integrations risk repeated acquisition, inconsistent scalar handling and confusion between discovery and permission. The request is scoped problem evidence; frequency, time lost, willingness to pay and market demand remain unvalidated.

**1:** Deliver a locally runnable Cloudflare Worker target, two source-grounded specifications, a static Pages projection of the reference browser at `/agentic-gateway/`, and an exact deployment gate for Worker MCP, health, and WhatsApp webhook surfaces. Preserve existing Node local-server behavior and separate local runtime readiness from live Cloudflare/Meta proof. “Publish” means source integration through the repository workflow; it does not mean production deployment.

**Ranked next outcome:** Make the candidate's usable scope and limits independently reviewable. Riskiest uncertainty: confusing a passing synthetic adapter with a qualified live integration. Cheapest sufficient method: native source inspection, reuse exact unchanged implementation evidence, documentation/diagram checks and independent review. Threshold: four Must features traced to checks, 16 domain dispositions, no invented delivery or live-provider claims; window: this increment. Stop on unadmitted paths, changed evidence bytes, or two alignment cycles without blocker reduction; at most three cycles.

**Authority:** Two specifications, the shared WhatsApp MCP registry, a Cloudflare Worker adapter/build path, the static Pages exporter, a guarded Cloudflare workflow, and Graph-owned route/header/artifact integration. This scope allows source publication through the repository release workflow; it does not authorize live provider calls, credential setup, production deployment, account permission changes, or consumer dependency adoption. No GCP or Cloud Run path is in scope. The WhatsApp connector/webhook owners remain unchanged; no database or agent loop is added.

**Bounds:** Both documents, Worker/config/build helpers, workflow, and focused existing workflow contract stay below 600 lines and 500,000 bytes per file. Runtime behavior has no new package dependency; exact FOSS `cf`, Vite, and Cloudflare Vite plugin versions are development-only. Asset staging is allowlisted and each file is below 500,000 bytes. External service spend cap $0; no live calls or deploys are authorized here. Authoring tokens, labor and electricity are unmetered, not zero.

### Revision delta — 2026-12-11

This revision replaces the Cloud Run deployment path with a Cloudflare Worker adapter, bounded asset staging, local `cf` build/dev commands, and a fail-closed manual deployment workflow. It keeps the WhatsApp Cloud tools, webhook, and local Node server, while explicitly requiring Cloudflare Free-plan/$0/quota evidence and real Meta secrets before remote proof. The unrelated provider route changes stay with their owning lanes.

### Revision delta — 2026-12-14

Add an allowlisted static Pages export of the existing reference browser at `/agentic-gateway/`. Reuse the Gateway renderer, pinned reference catalogs, PWA helpers, and FOSS browser-view dependencies; keep links, manifest scope, service-worker precache, and offline fallback inside the subpath. Graph owns the public route, enforced response headers, and production mirror artifact allowlist. The projection is read-only: it does not expose MCP, health, webhook, provider calls, or writable operations, and it does not create or deploy a Worker. Record the exact Gateway commit and per-file hashes. Pages deployment and live verification remain separately gated by current $0/provider proof, an exact rollback target, and candidate-bound release authority.

## PRD

**Join:** `portable-capability-gateway@1.0.0`. Target user is an operator consuming owned records; developer binds capabilities; buyer is a prospective small-team budget owner, not a validated customer. Beneficiary receives a reusable local view; source owner retains authoritative remote data. Journey: discover capability → select occasional export or explicit refresh → inspect scope/freshness → reuse locally → retain evidence or clear cache.

### Pain, scope and stories

| Feature / priority | Pain · hook · break · fix · close | Reuse-or-build / measurable outcome |
|---|---|---|
| F1 export-first handoff / Must | PAIN1: occasional handoff setup is an unmeasured burden · “Use a file when a file is enough” · automatic integration adds unnecessary setup · default to local export/import · disclose identity/type losses | Reuse existing import/export owners; no new connector for occasional use; V1 |
| F2 explicit read/reuse / Must | PAIN2: repeated acquisition is a scoped operator concern · “Acquire once, refresh deliberately” · hidden calls and stale identity undermine trust · bound read/cache/refresh/clear · expose freshness and refusal | Reuse existing host authority and optional adapters; no scheduler or write path; V2–V3 |
| F3 neutral scalar projection / Must | PAIN3: consumer-specific transformations can drift · “Reuse the same accepted values” · format round-trips lose identity/types · share scalar projection, retain provenance · declare display losses | Extend existing projection owner, not three consumer connectors; V4–V5 |
| F4 capability/authority separation / Must | PAIN4: a discoverable route may look executable · “Inspect before granting effects” · stale pins or metadata mistaken for permission · preserve current resolver/catalog gates and packaging · refuse unknown or unauthorized dispatch | Reuse native discovery, verified selection and tool registry; V6–V7 |
| F5 static reference delivery / Must | P5: the local reference browser has no static production projection · “Browse pinned references at the public route” · root-absolute assets or unbound source bytes break delivery · export the existing read-only browser under `/agentic-gateway/` with exact source/file hashes · no server or provider effects | Reuse the Gateway renderer, pinned catalog and Graph mirror owner; V9 |

F1 story: As an occasional operator, I want an offline file handoff so that I can use records without configuring a service. F2: As a recurring integrator, I want deliberate bounded refresh so that accepted data is reusable without hidden requests. F3: As an analyst, I want stable scalar values and provenance so that local consumers agree. F4: As a host operator, I want discovery separate from invocation so that inspection grants no effect authority.

These scoped pains are request-grounded, not measured economic pain. This increment is bounded technical learning, not a validated product baseline. Should: timed clean-environment onboarding. Could: qualified richer types after measured need. Won't this increment: universal writable sync, whole-suite coverage, auto-pagination for unknown protocols, identity switching, live authentication, new UI/tool routes beyond the static F5 reference page, full-text conversion, continuous polling, payment execution or consumer repair.

### Acceptance criteria and success metrics

| VCC / feature | Given → when → then; stated check | Constraint / evidence |
|---|---|---|
| V1 / F1 | Given occasional use, when reading the entry policy, then export is explicitly default and presentation formats are not called canonical; check documentation audit | No provider export initiated; E1 |
| V2 / F2 | Given an injected bounded source, when read/cache/refresh/clear succeeds or fails, then lifecycle assertions pass; check provider and native-reader suites | Cached reads add zero calls; failed refresh retains accepted data; E2 |
| V3 / F2 | Given invalid grants, malformed/oversized input, timeout or cancellation, when acquisition runs, then refusal/budget tests pass | No arbitrary origin, mutation, retry or raw credential/error-body disclosure; E2 |
| V4 / F3 | Given nullable scalar records with stable keys, when projected, then shared/legacy projection tests and public type checks pass | No scalar coercion, fabricated provenance or public internal transport; E2, E3 |
| V5 / F3 | Given eight synthetic rows per protocol adapter, when reused in the selected local consumers, then relational/cell values match and documented presentation differences are reported | Zero external calls; not a byte-exact presentation round-trip or adopted pin claim; E4 |
| V6 / F4 | Given manifest pins, references and host facts, when discovered or selected, then native resolver/reference/preset tests pass | Discovery grants no invocation; metadata fallback is not verified body selection; E2 |
| V7 / F4 | Given the exact candidate and this document, when owner, scope and document checks run, then tests pass and prior implementation bytes remain unchanged | Canonical checkout read-only; one admitted new file; E1, E2, E5 |
| V8 / follow-on | Given a clean approved environment, when a new operator performs each journey, then steps and elapsed time meet the targets below | Unsatisfied; no Phase 3 sign-off; G1 |

| Metric | Baseline | Target / observation window | Actual |
|---|---|---|---|
| F1 TTV | Unmeasured | ≤4 operator steps, ≤5 min after prerequisites; next approved clean trial | Unmeasured / V8 |
| F2 TTV | Unmeasured | ≤5 steps, ≤10 min after approved host prerequisites; next clean trial | Unmeasured / V8; credential onboarding separate |
| F3 TTV | Unmeasured | ≤3 steps, ≤2 min from accepted window; next clean trial | Unmeasured / V8 |
| F4 TTV | Unmeasured | ≤3 steps, ≤2 min to inspect availability/refusal; next clean trial | Unmeasured / V8 |
| Local technical correctness | E0 candidate | All owner tests pass; zero external fixture calls | E2/E4; not user TTV |
| Remote acquisition count | Unmeasured user workflow | One explicit acquisition reused locally; cache hit adds 0 | Synthetic lifecycle checks only |
| Serving-model tokens | 0 in selected discovery/read/projection design | 0 per operation | No model invoked by selected paths |
| Monthly/12-month TCO | Unknown labor/device cost | $0 incremental provider spend or deny | No paid effects; no total-cost claim |
| V9 / F5 | Given a clean committed Gateway source revision, when the static exporter runs, then the read-only page, pinned catalogs, PWA assets and license notices are emitted under `/agentic-gateway/` with per-file SHA-256 and all files below 500,000 bytes | No root-origin app asset URL, network/provider call, Worker route, or deployment claim; verify with the source build and bounded local HTTP/browser readback |
| ROI, every Must / Should | Impact, reach and labor not measured | `(impact × reach) / (build + TCO + token cost)` after pilot | Not computable; G2, no invented score |

Reach: core inspection/projection can run locally/offline; acquiring new remote records cannot. The existing browser is a separate presentation of native capabilities, not a credential store. The static browser projection reuses the existing UI; mobile usability and accessibility for the public route remain unverified pending browser readback. Host-side credentials must never enter browser bundles.

## TAD — reference implementation

**Join:** `portable-capability-gateway@1.0.0`; implements F1–F5/V1–V7/V9 through T1–T8. From pinned capability metadata or a host-bound provider read to a bounded native result and explicit local projections. This is a headless gateway, not the owner of every consumer's storage or business permission.

### Component inventory and ecosystem

Exact source base `B0` and candidate `K0` resolve in Grounding; source paths are relative to the Gateway worktree. All local rungs here are bounded to named checks, not whole-repository production status. No delivered evidence was collected for this join, hence all delivered rungs are `undocumented`.

| ID / owner capability | Native source / inspected symbol | Decision / users and trust boundary | VCC / evidence / local rung |
|---|---|---|---|
| T1 capability resolver | `resolver.mjs`: `validateManifest`, `createResolver` | Reuse; developer/agent discovers, host authorizes native binding; no new owner registry | V6 / E2 / dev-proven |
| T2 pinned content | `references.mjs`: `openReferenceIndex`; `presets.mjs`: `openPresetCatalog` | Reuse; owner supplies exact bytes; digest-checked body selection distinct from metadata listing | V6 / E2 / dev-proven |
| T3 federation and server | `provider-profiles.mjs`; `mcp/tools.mjs`: `createGatewayToolRegistry`; `mcp/server.mjs`: `createGatewayMcpServer` | Retain discovery-first/native handlers; existing stdio, HTTP and WebMCP adapters consume registry; no new record tool | V6–V7 / E2 / dev-proven |
| T4 bounded record readers | `connectors/lark-base.mjs`: `createLarkBaseClient`; `connectors/notion.mjs`: `createNotionClient`; `connectors/airtable.mjs`: `createAirtableClient` | Optional host-bound clients; remote provider owns source records; operator owns identity, ACL and hard-$0 proof | V2–V3 / E2 / dev-proven |
| T5 neutral projection | `connectors/record-snapshot.mjs`: `RECORD_LIMITS`, `validateRecordSnapshot`, `projectRecordSnapshot`; private `projectScalarRows` | Extend owner; consumers share scalar mapping, not provider acquisition semantics | V4–V5 / E2–E4 / dev-proven |
| T6 local transfer | `transfer/record-export.mjs`: `serializeRecordView`, `downloadRecordView`; existing browser-file helpers | Reuse; operator accepts local files and controls retention; CSV/JSON/Markdown only, not an XLSX serializer | V1, V4 / E1–E3 / dev-proven |
| T7 consumer handoff | Existing Base relational, Sheets relational/typed-cell, Graph document contracts at SRC2–SRC4 | Reuse without pin changes; consumers own local persistence and presentation; assurance role checks fidelity | V5 / E4 / dev-proven for selected rehearsal only |

| T8 static Pages export | `tools/build-pages.mjs`: allowlisted export, source revision and per-file hashes; Graph route/header/artifact owner | Reuse one read-only projection at `/agentic-gateway/`; no API, provider call, Worker deployment, or consumer pin; Pages release requires separate authority and rollback evidence | V9 / local artifact and smoke readback only |

Prospective buyer pays for saved integration effort only under a future offer; no payer transaction exists. Support owner is Integration Engineering; source ACL/billing/retention decisions belong to the operator/provider, not the gateway. No legal certification follows from a grant or test. Product domain object: a pinned capability/result and, for this slice, a scoped record query window. Four experience-rubric ratings are unassessed; no numeric or contiguous maturity level is claimed. Blocking evidence is a clean observed user journey, not another module.

### Existing breadth is not a new readiness claim

Existing modules include open-data catalogs/HTTP/analytics, spatial and developer connectors, creative/audio connectors, market replay and commerce descriptors. Their source inventory is in [entry documentation](../README.md#provider-connectors--transfer-modules), [protocol guide](MCP.md), [open-data guide](open-data.md) and [commerce protocol boundary](protocol-interoperability.md). This increment adds shared MCP exposure for the existing WhatsApp Cloud contract; it does not requalify every provider or claim that discovery is live availability or settlement proof. The WhatsApp companion document records the send guard and remaining production authority gap.

At this revision's base, the hosted gateway binds `cloudflare`, `supabase` and `google-maps`. A separate owner lane is updating the hosted-Supabase route; that change is not part of this catalog lane. Generic public data remains on the bounded open-data HTTP client; provider-specific effect rules, allowlists and protocol contracts stay with their owners. Existing public server supports its documented `2026-07-28` and `2025-11-25` eras; the new private outbound client supports its separate explicit `2026-07-28` / `2025-06-18` branches. These version sets must not be conflated.

### Record contracts and provider differences

| Seam | Implemented contract | Deliberate difference / constraint |
|---|---|---|
| Native Lark Base | `record-snapshot/v1`; bound source/table/view/user/principal/selected field IDs; schema-before → record pages → schema-after | Raw selected values and rich-text losses retained; text/number/checkbox only; absent selected values become null; drift/duplicates/cursor loops/incomplete windows reject; not atomic |
| Lark Base Database | `createLarkDatabaseClient`; reviewed SQL read-function digest and explicit params; `projectLarkDatabaseResult` | Site token is not Base token; published function visibility remains host/application responsibility; no new cache semantics or SQL mutation |
| Notion | Only `notion-query-data-sources`; bound data source; rows mode and local maxRows ≤100; July protocol branch | No cursor auto-page; strings retain provider Markdown literally; stable key/content decoding requires host-reviewed mapping |
| Airtable | Only `list_records_for_table`; bound base/table/unique fields; local maxRows ≤100; reviewed explicit protocol version | No assumed REST records/offset or cursor envelope; no implicit interface-only fallback; public catalog does not establish result-schema compatibility |
| Neutral window | `record-query-window/v1`; `source: {provider, sourceId, collectionId, principalId}`, canonical `fetchedAt`, ordered columns and rows | `completeness: 'query-window'`, `transactionallyConsistent: false`, `hasMore: boolean or null`, `textFormat: 'plain' or 'provider-markdown'`; null means unknown, false is not workspace completeness |
| Neutral values | Nullable text/finite number/boolean; row ID `JSON.stringify([provider, sourceId, collectionId, providerKey])` | Stable nonempty string key mandatory; no index fallback/coercion/rich-object flattening; missing selected fields reject; unselected metadata discarded |
| Projection | `{table, cells, view, provenance}`; literal typed cells | Separate combined-input and total-output bounds; retain snapshot/provenance beside exports; CSV formula protection and Markdown escaping alter presentation |

Host-reviewed `resultMapping` supplies `encoding` (`structured` or `json-text`), `rowsPath`, nonempty `keyPath`, `valuesPath`, required nullable `hasMorePath` (`null` or a nonempty key path) and `{id,name,kind,source}` columns. Paths are literal object-key arrays (maximum eight segments), not expressions. JSON-text requires exactly one JSON text block; structured mode consumes structured content. Mapping is detached/frozen. A fixture mapping is not a claim about a provider's current response.

Neutral validation bounds: 2,000 rows, 64 columns, 1,024 UTF-8 bytes per scalar/identity and 480,000 serialized bytes. Native reader additionally caps discovered fields at 1,000 and each phase at 10 pages. The new protocol readers deliberately use narrower 1–100 row windows. Acquisition caps are 24 requests, 480,000 combined response bytes, 16,000 request bytes and a 30-second overall deadline. Projection has independent 480,000-byte input/output ceilings. These are local limits, not provider entitlements or all-server limits; existing public MCP transport uses its own ≤256 KiB wire cap.

### Authority, lifecycle and failure

A trusted host constructs the fixed endpoint/source/collection/principal binding and provides `reserve(effect)`. Each outbound protocol POST carries an immutable exact effect containing provider/source/principal/endpoint/method/protocolVersion/rpcMethod/tool/bodyJson. The grant must return the same effect object, `freeTier: true`, `providerHardCapUsd: 0`, `reservedCalls: 1`, a future expiry and safe bearer token. Host must verify actual identity, permissions, current read-only tool meaning, quota and provider-backed hard-$0 entitlement. Booleans supplied by an untrusted caller prove none of these.

Construction performs no I/O. First read acquires and publishes only a validated deeply frozen window; subsequent ordinary reads return the same per-client cache. Explicit refresh reacquires. Failed refresh preserves the prior value; concurrent refresh or clear during acquisition refuses; cache reads during refresh may return the accepted prior value. Clear affects local volatile state only. No TTL, timer, retry, polling, auth discovery/refresh, cross-principal cache or persistence. Discard bound client/cache on identity or permission change; expose `fetchedAt` to consumers.

Transport: fixed provider endpoint; POST only; redirects rejected; no credentials from ambient browser state; bounded JSON/SSE decoding, matching request IDs, no terminal-status ambiguity or resource-URL following. Legacy initialization, initialized notification and tool call each require a fresh reservation; session ID is scoped to one run. No fallback negotiation, GET listener, reconnection or DELETE cleanup. Deadline/abort/expiry covers reservation, fetch and body; late bodies are canceled. Provider failures expose redacted `READONLY_MCP_*`; record validation uses `RECORD_*`; native path retains `LARK_DATABASE_*` and deliberate legacy error mapping. These families are intentionally not forced into one compatibility fiction.

Threat scenarios covered by E2/E3: malformed or oversized JSON, accessor/prototype/sparse structures, shared-subtree expansion, invalid grants, wrong identity binding, expired reservation, redirects, cancellation, concurrent acquisition, inconsistent selected fields/keys, hidden transport imports, scalar coercion and credential/error leakage. Residual risks: external contract changes, remote non-atomicity, stale cache after revocation, host dishonesty, provider retention/jurisdiction and consumer import limits. Unknown authority/cost blocks the dependent live call; local accepted snapshot remains the zero-spend fallback.

### Invocation register and developer path

| Capability identity / owner | Existing surface and mode | Input/output / authority / unsupported reason |
|---|---|---|
| T1 / resolver | Headless `discover` / `invoke` | Native manifests and exact revision/schema pins; grant passed to native owner, not created by discovery |
| T2 / content owners | `openReferenceIndex`, `openPresetCatalog`; existing `/`, `#`, `@` metadata | Verified selection from exact owner bytes; route metadata marked `metadata-only` is not executable dispatch |
| T3 / existing tool registry | MCP stdio / HTTP `/mcp` / browser WebMCP; CLI and reference-browser surfaces | Reuse existing schemas and profile filtering in `mcp/tools.mjs`, not a second catalog; no new record-tool identity |
| T4 / optional readers | Public package subpath factories, `read`, `clear`; read-only | Host binding → accepted window; new HTTP/UI/MCP/WebMCP/slash/hash/at wrappers unsupported because not implemented |
| T5–T6 / projection and transfer | Pure package functions; optional host-directed local download | Window → table/cells/view, view → CSV/JSON/Markdown; no source acquisition or mutation |

Developer path: inspect native inventory → import optional public subpath → rehearse with synthetic injected host → separately qualify current principal/schema/protocol/$0 evidence → invoke only with fresh authority → inspect timestamp/continuation/errors → explicitly refresh or clear → triage owner contract drift → retire binding and reviewed pins if incompatible. Events/webhooks/reconciliation scheduling are unsupported; reconciliation means an operator compares saved identity/provenance, not automatic write-back. Existing skills orchestrate native handlers; they confer no permission and add no record route here.

### Shared utility and dependency order

T5 extraction has concrete consumers: native/SQL scalar projection in `lark-base-database-projection.mjs`, plus Notion and Airtable normalization/projection. Public neutral exports are exactly `RECORD_LIMITS`, `validateRecordSnapshot`, `projectRecordSnapshot`; helpers live in private `record-snapshot-internal.mjs`; `readonly-mcp.mjs` is private. Package-export negative tests reject external imports of both internals. Lark-specific validation, selected rich values, provenance and descriptive errors stay in their owner; no generalized lossless record promise.

Portable value contracts → shared pure validation/projection → provider-specific domain reader and bounded transport → public optional export → consumer adapter/view. Source implementation modules do not import sibling repositories. E4 explicitly injects sibling roots for an offline rehearsal, not a production dependency. Release order remains owner checks/export → separately authorized source release → exact consumer pin/lock adoption → consumer checks → separately authorized deployment. Runtime fan-out is not a build cycle. Existing sanitized Graph ingestion retains its distinct loss/privacy/refresh semantics.

## Flows — reference implementation

**Join:** `portable-capability-gateway@1.0.0`; all diagrams version 1, 2026-12-07, source-only architecture of F1–F4. Primary target is the registered Graph `d3` surface; local SVG and source text are proof/fallback views, not additional registered renderers or new application features. Reuse native frontmatter resolution and parse-only projection checks; E6 records counts and static rendering, not integrated Graph UI or mobile usability. Flowchart substitution for workflow sequence notation provides a single graph-projectable branch view; no concurrency timing is claimed.

| Feature | Journey | Workflow | Data flow | Orchestration/harness | Topology |
|---|---|---|---|---|---|
| F1 | J1 choose export/reuse | W1 local branch | D1 saved input | N/A: no AI pipeline; reviewer Integration Engineering | TOP1 local/remote boundary |
| F2 | J1 choose refresh/reuse | W1 explicit acquisition/refusal | D1 accepted window | N/A: no AI pipeline; same reviewer | TOP1 host/provider boundary |
| F3 | J1 inspect/reuse | W1 accepted projection | D1 typed fan-out | N/A: pure functions; same reviewer | TOP1 consumer ownership |
| F4 | J1 discovery | W1 check-before-action | D1 bound/verified input | N/A: registry is not model orchestration; same reviewer | TOP1 gateway/host separation |

**Diagram J1** · Class: Journey stage map · Notation: Mermaid flowchart LR · Version: 1 — 2026-12-07
**Caption:** An operator chooses the least setup and inspects freshness/losses before local reuse.
```mermaid
flowchart LR
  JDiscover["Discover capability"]
  JChoose["Choose file or refresh"]
  JInspect["Inspect scope and freshness"]
  JReuse["Reuse accepted local data"]
  JClose["Retain evidence or clear"]
  JDiscover -->|compare need| JChoose
  JChoose -->|obtain bounded input| JInspect
  JInspect -->|accept declared losses| JReuse
  JReuse -->|finish| JClose
```
| Node | Journey stage / owner |
|---|---|
| JDiscover | F4 discovery / operator |
| JChoose | F1 or F2 mode / operator |
| JInspect | F2–F3 acceptance / operator |
| JReuse | F3 fan-out / consumer |
| JClose | F1–F3 retention / operator |

**Diagram W1** · Class: User workflow · Notation: Mermaid flowchart LR, substitution explained above · Version: 1 — 2026-12-07
**Caption:** File/cache paths avoid acquisition; refused refresh cannot replace accepted local data.
```mermaid
flowchart LR
  WRequest["Explicit request"]
  WLocal["Selected file or accepted cache"]
  WGate["Host reservation and bounded read"]
  WAccept["Validate and publish accepted value"]
  WRefuse["Refuse and retain prior value"]
  WRequest -->|local branch| WLocal
  WRequest -->|first read or refresh| WGate
  WGate -->|valid result| WAccept
  WGate -->|error or timeout| WRefuse
  WAccept -->|project| WLocal
```
| Node | Trigger / postcondition / owner |
|---|---|
| WRequest | Explicit action, no timer / caller |
| WLocal | File/cache chosen, no remote refresh / T6 or T4 |
| WGate | Fresh authorized acquisition only / host + T4 |
| WAccept | Full selected contract accepted before cache publication / T4–T5 |
| WRefuse | Invalid acquisition leaves cache unchanged / T4 |

**Diagram D1** · Class: Data flow · Notation: Mermaid flowchart LR · Version: 1 — 2026-12-07
**Caption:** Typed values fan out locally while provenance remains beside presentation exports.
```mermaid
flowchart LR
  DInput["Saved or acquired scoped input"]
  DWindow["Validated values and provenance"]
  DProject["Pure scalar projection"]
  DConsumer["Relational table and literal cells"]
  DExport["Export view and sidecar provenance"]
  DInput -->|validate selected contract| DWindow
  DWindow -->|typed values| DProject
  DProject -->|table and cells| DConsumer
  DProject -->|view and provenance| DExport
```
| Node | Shape / persistence / owner |
|---|---|
| DInput | Provider-specific response or accepted local input; transient / T4, operator |
| DWindow | Versioned window, identity, freshness; volatile until explicit save / T4–T5 |
| DProject | Scalar mapping; pure, no storage / T5 |
| DConsumer | Table or typed matrix; persistence requires consumer authority / T7 |
| DExport | CSV/JSON/Markdown is derived, provenance kept separately / T6 |

**Diagram TOP1** · Class: Runtime topology · Notation: Mermaid flowchart TB · Version: 1 — 2026-12-07
**Caption:** Only the trusted host may cross the provider boundary; local consumers do not acquire credentials.
```mermaid
flowchart TB
  subgraph Local["Authoring lane / trusted local or server host"]
    Registry["Capability discovery / catalog functions T1-T3"]
    Host["Identity and reservation / authority function"]
    Reader["Bounded read and cache / adapter T4"]
    Projection["Projection and export / pure functions T5-T6"]
    Consumer["Accepted local data / stores and views T7"]
  end
  subgraph Remote["Remote provider / outside authorized test scope"]
    Provider["Authoritative records / source store"]
  end
  Registry -->|sync metadata only| Host
  Host -->|sync binding and async reservation| Reader
  Reader -->|async bounded request and reply| Provider
  Reader -->|sync accepted window| Projection
  Projection -->|sync typed handoff| Consumer
```
| Node / cluster | Role / type / lane / residency |
|---|---|
| Local | Trust boundary; authoring; local device or trusted server, not a browser credential bundle |
| Remote | Provider boundary; external to lane; region/retention unknown until qualification |
| Registry | Router/catalog functions T1–T3; authoring; local metadata |
| Host | Authority service/function; authoring fixture now; credentials memory-only in future approved host |
| Reader | Adapter/cache T4; authoring; volatile per bound principal |
| Projection | Functions T5–T6; authoring; no durable storage |
| Consumer | Consumer-owned stores/views T7; authoring; local accepted data |
| Provider | Source store; remote, not contacted in this increment |

| Diagram | Class | Primary surface | Projects | Ordinary nodes (check) | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|
| J1 | Journey stage map | d3 | yes | 5 | 4 | 0 | 1 |
| W1 | User workflow | d3 | yes | 5 | 5 | 0 | 1 |
| D1 | Data flow | d3 | yes | 5 | 4 | 0 | 1 |
| TOP1 | Runtime topology | d3 | yes | 6 | 5 | 2 | 1 |

The existing parse check reports ordinary nodes separately from clusters: 21 nodes, 18 edges, two clusters; counting the cluster objects as nodes yields 23 total node-like elements. Static SVG output is checked separately; neither result proves an integrated consumer UI.

No model/harness pipeline or autonomous runtime loop is introduced; the existing ADLC is the authoring executor. Mirror/delivery lanes and closed promotion gates are recorded next, not implied by the runtime topology.

## Boundaries and recovery

**Join:** `portable-capability-gateway@1.0.0`. Authoring holds the local uncommitted candidate; mirror is the protected source/distribution lane; delivery is a selected deployed consumer/runtime. Every effect boundary below remains closed. A document, grant-shaped fixture or past authorization cannot open it.

| Boundary | From → to / trigger | Required evidence and operator instruction | Recovery statement | State |
|---|---|---|---|---|
| Source promotion | Authoring → mirror | Exact candidate review/checks plus new commit/push/release authorization; none supplied | Retain lane and prior protected source; no reset/land | closed |
| Consumer adoption/deploy | Mirror → delivery | Released exact revision, pin/lock and affected checks, deployment instruction; none supplied | Retain current consumer pins/runtime; no deployment claimed | closed |
| Provider acquisition | Offline fixture → live source | Same-principal current schema/tool/ACL/protocol and provider hard-$0 proof plus live access authorization | Keep accepted local snapshot or export; discard failed binding | closed |
| Remote mutation/value movement | Read-only slice → remote write/payment | Separate requirements, confirmation, idempotency and settlement/reconciliation evidence | No mutation endpoint in selected readers; no cleanup write needed | closed |

Human gates are exactly the operator's external-effect authority and the independent evaluator. They do not impede authorized local edits/checks. No UI action, collaboration post, install or release is hidden inside this document task. For actual future rollback, require an owner-approved exact recovery target and fresh receipt; retaining an old pin here is not runtime rollback proof.

## ADR — reference implementation

**Join:** `portable-capability-gateway@1.0.0`; ADR-1–ADR-3 accepted for local documentation of the existing candidate, dated 2026-12-07. No platform choice creates live authority. Constraints: bounded exact contracts, $0 external effects now, FOSS local implementation, no new runtime dependency, retained source ownership and intentional loss semantics.

### ADR-1: Export first; optional read-only windows

| Candidate | Constraint disposition | Non-compensatory comparison |
|---|---|---|
| Manual export + existing local importer | pass | Best for occasional use: least setup; weaker recurring freshness, unmeasured labor |
| Local typed JSON handoff / FOSS alternative | pass | Preserves agreed machine contract; source acquisition still separate |
| Optional on-demand native/protocol adapters | pass for synthetic local candidate | Best for explicit recurring reuse; live auth/schema/cost uncertainty blocks live use |
| Markdown as canonical record store | fail-fidelity | Presentation escaping, whitespace, type and identity loss |
| Per-consumer provider connectors | fail-minimum-delta | Duplicates acquisition and authority without evidenced need |
| Continuous writable universal synchronization | fail-authority | New state, conflict handling, spend and mutation scope absent |

Occasional export and recurring refresh remain incomparable across different jobs; no weighted global winner. Revisit after a timed pilot demonstrates a freshness or fidelity requirement the chosen mode cannot satisfy. Recovery: retain old consumer pins and accepted saved window; remove the optional binding to stop future reads.

### ADR-2: Shared scalar owner; retain provider semantics

Compare direct reuse (chosen for existing serializer and consumers), contract-only adapter (chosen for provider acquisition), retain-local (chosen for raw native values/error contracts/sanitized Graph ingestion), and extraction (chosen only for pure scalar projection used by at least two concrete consumers). T5 owns the extraction; no new package. The former duplicated scalar fan-out in `lark-base-database-projection.mjs` is replaced by `projectScalarRows`; provider validation/error mapping is retained, not a second generic implementation.

Evidence: E2 preserves legacy/native accepted/rejected inputs, bytes/bounds and receiver semantics; E3 checks public type/export boundaries; E4 checks cross-consumer values. Neutral windows and native snapshots are versioned separately: they do not share rich metadata, missing-value policy or pagination guarantees. Existing hosted gateway is deliberately not replaced by the private new transport. Rollback requires the prior owner revision and compatible pins; no schema migration or shim was added. Revisit only when two measured consumers need the same additional semantics.

### ADR-3: Discovery-first federation, not a universal proxy

Discovery-first/native handlers pass cost, ownership and effect-separation constraints; direct local calls remain a valid FOSS alternative for one consumer. A unified arbitrary-endpoint/tool proxy fails authority and minimum-scope constraints: it would broaden credential routing, tool semantics and policy beyond inspected contracts. Existing stdio/HTTP/WebMCP server adapters retain one tool registry; optional record clients remain public package subpaths, not secretly federated tools. Discovery-first outranks the proxy for current multi-transport reuse; direct calls and federation remain incomparable for one versus many consumers. No contested choice requires a new argumentation controller. Revisit when measured route duplication justifies a separately scoped adapter using the same handlers.

| TCO dimension | Local export/typed files | Device/self-managed on-demand host | Managed continuous service |
|---|---|---|---|
| Infra/egress | Existing device; incremental cost unknown | Not provisioned; provider hard-$0 proof required before live calls | Not selected; cost unknown |
| Serving model tokens | 0 in selected path | 0 in selected path | Not assessed |
| Operations | Manual time unmeasured | Identity/schema/quota support time unmeasured | New ongoing scope; not costed |
| License/exit | Gateway MIT; retain provenance and local files | Optional code remains local/FOSS; external provider terms not FOSS or qualified by this doc | Deferred |
| 12-month total/ROI | Incomplete, not a savings claim | Incomplete, no live spend approval | No forecast/commitment |

## MVP

**Join:** `portable-capability-gateway@1.0.0`; projects F1–F4, V1–V7, T1–T7 and ADR-1–ADR-3. Smallest evidenced slice: existing discovery preserved, occasional export policy, optional bounded read clients, neutral scalar projection and synthetic local consumer rehearsal. V8 is a tracked clean-environment prerequisite for Phase 3 sign-off, not silently satisfied by unit-test duration.

| Feature | Criteria / design / decision | Evidence / local rung | Delivered rung |
|---|---|---|---|
| F1 | V1 / T6 / ADR-1 | E1 entry policy / dev-proven | undocumented |
| F2 | V2–V3 / T4 / ADR-1, ADR-2 | E2 bounded lifecycle/security / dev-proven | undocumented |
| F3 | V4–V5 / T5–T7 / ADR-2 | E2–E4 values/types with disclosed losses / dev-proven | undocumented |
| F4 | V6–V7 / T1–T3 / ADR-3 | E1–E2, E5 preservation/scope / dev-proven | undocumented |

### Demo skeleton

Planned beats, not a claim of a performed timed user demo. Each feature has a 120-second budget; Reveal points to its own criterion.

| Must | Hook 10s | Probe 15s | Reveal 30s | Domain action 45s | Close 20s |
|---|---|---|---|---|---|
| F1 | Occasional reuse | Inspect file-first policy | V1/E1 default explicit | Choose local handoff without provider action | State type/identity caveats |
| F2 | Stop hidden acquisition | Bind synthetic source | V2/E2 cache adds zero calls | Read, refresh, fail refresh, retain cache | State live gate closed |
| F3 | Preserve agreed values | Include formula-looking text | V4–V5/E2–E4 literal cells | Project and inspect presentation differences | Retain window/provenance |
| F4 | Discovery is not permission | Inspect missing host facts | V6/E2 refusal proof | Discover then attempt stale/unauthorized fixture dispatch | No effect grant inferred |

### Single product-owned roadmap

Ranked by request-grounded pain first; WTP unvalidated for every phase. Reuse favors completing this evidence handoff rather than building another connector. No later phase has a completion ETA while external authority/evidence is absent.

| Phase / rank / outcome | Reuse and smallest delta / owner | Prerequisite / exit | Bounds / stop / recovery / trigger |
|---|---|---|---|
| P1 / 1 / reviewable local capability | Existing source/tests + one document / Integration Engineering | E0 exact candidate → V1–V7 and document review | Current 90-min/80-KB/0-runtime-module/40k-token/$0 ceilings; stop on drift; preserve prior bytes; handoff E5 |
| P2 / 2 / clean-user proof | Existing local fixture journey / Integration Engineering | P1 → V8 timed clean trial | Won't this increment; draft 60-min/20-KB/0-runtime-module/10k-token/$0 cap to re-admit; stop at target miss; return to export; trigger authorized trial |
| P3 / 3 / exact consumer adoption | Released owner + existing consumer contracts / Release Engineering | P2/V8, applicable alignment exit and separate release authority → exact pins and affected checks | Won't this increment; active scope/caps set at admission, no deadline while authority absent; stop on any mismatch; retain prior pins |
| P4 / 4 / live read-only pilot | Existing host/readers, no sync engine / Integration Engineering | P2–P3 and live identity/schema/protocol/$0 approval → pre-registered pilot verdict | Won't this increment; proposed 3 operators / 2 weeks, ≤2h active support / $0 provider cap; token/module/byte caps set before admission; stop on missing proof or unsafe read; export fallback |
| P5 / hypothesis / paid assistance | Same buyer journey / Product function | Pilot pain/value evidence → priced offer and separate payment/fulfillment evidence | Won't this increment; no outreach or payment authority; re-admit budget after buyer evidence; stop if no payer interest; no subscription build |

Milestones remain separate: this document, local code proof, protected source release, consumer deployment, first collected payment and repeat demand each need their own receipt. Rich types, cursor pagination, broader suite services, write-back and background sync remain Won't; revisit only after measured need and separate authority.

## GTM

**Join:** `portable-capability-gateway@1.0.0`; consumes roadmap P1–P5, PRD pain IDs PAIN1–PAIN4, and ADR constraints. Segment hypothesis: small teams repeatedly moving their own operational tables into local analysis. Geography, market size, buyer budget, sales cycle, price and retention are unknown. Why now is the operator request plus a near-built local mechanism, not market timing evidence.

| Stream / rank | Existing reachable segment | Mechanism / demand | Price / channel / revenue evidence |
|---|---|---|---|
| S1 integration assistance / 1 | Current operator exists; paying team unverified | Technical rehearsal exists; commercial mechanism not proven; demand not validated | Price unset; direct opt-in pilot hypothesis; no recognized revenue or collected-payment evidence |
| S2 hosted recurring service / 2 | Unverified | Neither commercial mechanism nor demand proven | Deferred subscription/channel; no payment or repeat-use evidence |

Constraints → arguments → outranking: a zero-spend local assistance experiment passes existing-scope/reuse constraints; an operating hosted service fails current infrastructure/cost/authority constraints. Thus S1 is nearer a credible first dollar, not a proven offer. Do-nothing/manual export remains a valid alternative when repeat pain is absent. Monetization is explicitly deferred; no audience deck, business plan or financial model is requested.

Discovery assumptions: A1 repeated handoff effort is meaningful (source: operator request, 2026-12-07, unvalidated economically); A2 local reuse reduces effort (source: synthetic request-count evidence, not labor measurement); A3 a buyer might pay for setup (source: hypothesis, unverified); A4 runtime serving-model cost is zero in selected paths (source: native source/tests); A5 provider/ops total cost remains unknown (live qualification absent). Financial sketch is incomplete: no TAM/SAM/SOM, two-method sizing, unit economics, statements, cash runway or scenario outputs are fabricated.

Before an authorized pilot, Product must pre-register the learning record in the existing venture owner: hypothesis, same-journey baseline, operator steps/time, failed/repeated actions, support minutes and acceptance threshold. Proposed threshold: ≥2/3 operators finish the agreed journey unaided, and recurring participants show a measured reduction in transfer effort over two weeks. Continue only on that evidence; otherwise improve file handoff or stop advanced scope. Offer response, collected payment, fulfillment and repeat demand are separate future observations. This paragraph is a proposed experiment, not a completed or retroactively registered one.

Operations: Integration Engineering supports schema/protocol drift and local recovery; operator controls source permissions and saved-file retention. Capacity beyond this local slice is unmeasured. No hiring, legal entity, funding or capital transaction is required now; distribution, provider terms, IP/data jurisdiction and contractual obligations need owner review before an actual offer/deployment. Cache ends at clear/client disposal/process end; saved files obey operator policy. No compliance certification, outreach or sales promise is authorized.

Venture snapshot, 2026-12-07: stage validate-technical; customer current operator/payer unknown; last outcome E0 local candidate, not paid delivery; next business outcome is permission to measure real handoff pain; riskiest assumption A3; cash cap $0 external effects, labor/runway unknown. Decision: retain the bounded local candidate; wait for an authorized clean trial before advancing dependent adoption or commercial claims.

## Coverage and continuity

**Join:** `portable-capability-gateway@1.0.0`; the following source sections all resolve at this revision. Coverage dispositions are not readiness. Accountable owner/reviewer for every row: Integration Engineering, with Product/Release functions involved at the named successor boundary.

| Domain ID | Decision | Source section | Evidence / gap | Next check / trigger |
|---|---|---|---|---|
| C01 | covered | PRD | Request-grounded job, personas, workaround and exclusions; economic pain unvalidated | Timed operator trial |
| C02 | deferred | GTM | Geography/timing/market size absent; needs buyer/distribution decision and two cited sizing methods | Before market claim |
| C03 | covered | ADR / GTM | Manual/local/adapter alternatives and explicit offer hypothesis, not price validation | Buyer evidence before offer |
| C04 | covered | PRD / Flows | Stories, VCCs, reach and limits; V8 timing remains open | Clean environment |
| C05 | covered | TAD / Flows | Native owners, contracts, five flow dispositions and dependency order | Source drift or new adapter |
| C06 | covered | TAD / Boundaries | E2 threat/budget checks, no model path, host authority/privacy/exit; no live certification | Live gate or dependency change |
| C07 | covered | ADR | Constraint dispositions, use-case incomparability, consequences and recovery | Measured unmet requirement |
| C08 | covered | MVP / Evidence | V1–V7 local slice and gaps; no delivery proof | E1–E6 handoff, V8 next |
| C09 | deferred | GTM | No channel/conversion/retention data; requires pre-registered authorized pilot | Before demand claim |
| C10 | covered | TAD / GTM | Local support/capacity/retention ownership, no hosted operations claim | Actual service operation |
| C11 | deferred | GTM | Provider/license/jurisdiction/contract obligations not qualified for distribution | Before distribution or contract |
| C12 | deferred | ADR / GTM | Incomplete financial sketch; labor/ROI/TCO unknown | Before economic or funding decision |
| C13 | not-applicable | GTM | No funding/capital action in local document scope; reviewed by Integration Engineering | Funding request changes applicability |
| C14 | covered | Context / Boundaries / Evidence | Native admission/checks; external boundaries closed; costs disclosed | Exact candidate handoff |
| C15 | not-applicable | GTM | No audience projection requested; reviewed by Integration Engineering | Audience/operating decision requests projection |
| C16 | covered | MVP / GTM / Findings | Thresholds, gaps, preservation and next owner action | Authorized successor outcome |

Coverage: **16/16 dispositioned; 10/14 applicable domains covered; 4 deferred; 2 not applicable**. “Covered” means bounded record supplied, not every criterion passed. Domain coverage does not replace guideline rule coverage or Phase 3 sign-off.

## Grounding — reference implementation

**Join:** `portable-capability-gateway@1.0.0`. Exact native source and non-native inputs were inspected before this record; paths locate content, never create capability. B0 is `agentic-gateway` base `8178cc1469e05d2150a3bd8379b89a9ee71a0ca9`. K0 is its 23-path uncommitted candidate, aggregate SHA-256 `dab1a22b12d1651ce1c75e30e414a22bacccfea002e36bbb94678b6748418831`; per-file hashes are in E0. This document is additional to K0 and has a separate hash in E5; it does not retroactively change K0's identity.

| Grounding ID / input | Native owner / exact revision and contract | Disposition / evidence boundary |
|---|---|---|
| SRC0 authoring rules | `huijoohwee.github.io` @ `f924c1f9a6cfb371f9a34fa89bafdd25e8f1bde7`; guideline v3.5.2, templates v1.6.1, verification v1.3.4 | Governs this join; bounded checks do not imply full conformance |
| SRC1 Gateway capability | B0 + K0; T1–T6 symbols and E0 per-file digests; `package.json` public exports | Implemented local candidate; no commit/release/public-tool qualification |
| SRC2 relational consumer | `agentic-base` @ `f362849e62e70c2853743d86b094badd632562d5`; `src/relational-table.mjs`: `defineRelationalTable` | Public contract reuse; synthetic E4 |
| SRC3 spreadsheet consumer | Current `agentic-sheets` @ `8938f0f17c90b77ebff617c016248f170926b286`; `sheets/facade.mjs` typed cells and relational tables | HEAD advanced since older handoff; E4 rechecks selected current bytes, not all UI behavior |
| SRC4 graph consumer | Canonical `agentic-graph` @ `083c6cd5c564cc476d5b9ba997d0f4d42978cf1e`; selected parser lane base `eceba8c6ce196972a20b21ec1637af26bf0f5589` plus existing patch | E4 uses the parser candidate, not canonical runtime; exact selected file and working-diff hashes in private receipt |
| SRC5 native execution owner | The [locked `agentic-os` revision](../package-lock.json) supplies the runtime rules and START readmission | Reuse existing controller; admission does not authorize external effects |
| SRC6 preceding native handoff | `portable-table-handoff@1.0.1`, [specialized specification](prd-tad-adr-mvp-gtm-lark-suites.md), SHA-256 `0de65eecff6cea780b477618adbe84488bcdf8c9bf6943d3fd2d0e376d470b35` | Retained unchanged; owns narrower native-reader rationale and historical evidence; this join owns the cross-provider gateway slice, not a supersession |
| SRC7 external protocol references | Notion/Airtable public docs retrieved 2026-12-07; explicit tool/protocol/output limitations below | Conceptual/wire grounding only; no tenant read, current ACL or live compatibility proof |

Current consumer pins inspected: Sheets → Gateway `cdb000925729a729732206a32de36e6bc7db011c`; Graph → Gateway `8a6c280a80c4afaa0ee13c8bcc6e27759d3d7b48`, Graph → Base views `3fbde9cd40ada9f6bca9b0b3c12136a3f3b0ced5`. None names K0, which is uncommitted and cannot be an immutable downstream dependency. No pin/lock was changed. Worksheet cells have an independent 512-row limit including header; relational `addTable` does not populate worksheet cells. The historical preformed-workbook validation gap has not been requalified as closed here.

SRC7 sources: [Notion overview](https://developers.notion.com/guides/mcp/overview.md), [Notion client protocol](https://developers.notion.com/guides/mcp/build-mcp-client.md), [Notion database tools](https://developers.notion.com/guides/mcp/tools-databases-reference.md), [Airtable MCP getting started](https://airtable.com/developers/agents/mcp/getting-started), [Airtable tool catalog](https://airtable.com/developers/agents/mcp/tools.json). Inspected source implements fixed tool names/arguments; output decoding and Airtable protocol remain mandatory host-reviewed seams. No external SDK, source prose/assets, tenant record or credential was copied into the implementation.

## Execution planning record — reference implementation

**Join:** `portable-capability-gateway@1.0.0`; updated_date 2026-12-14. This increment adds the static Pages projection while retaining the Worker, WhatsApp and source-release boundaries. Historical K0 evidence remains input only and does not grant current implementation or release authority.

### 2026-12-07

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway@1.0.0` | C: K0/E0 and SRC0 source rules are inspected · I: Make local capabilities and gaps reviewable · D: Reconcile one admitted specification against exact source and offline evidence without changing implementation or external state | R: Integration Engineering · A: Integration Engineering reconciles the Gateway specification · O: One bounded joined document with criterion/evidence links · check: E1 and E5 | 2026-12-11 |
| `portable-capability-gateway@1.2.0` | C: the existing browser has pinned reference data and no production static route · I: serve the same read-only browser from `/agentic-gateway/` · D: export committed Gateway assets with an exact source and file manifest, then register the route in Graph's existing mirror owner | R: Integration Engineering · A: Gateway owns static bytes, Graph owns routes and headers, Pages owner controls deployment · O: source candidate and bounded artifact readback · check: V9 and exact protected CI | 2026-12-14 |

Historical DOC1 evidence maps to F1–F4/V1,V7/T1–T7/ADR-1–ADR-3. Independent review and owner checks evaluate the surfaced outcome; the writer does not create release authority. The cited native readmission digests and unchanged HEAD B0 belong to the historical 23-path K0 audit. This increment's scope is the static Pages projection and its Graph-owned route, header, and mirror allowlist integration.

## Evidence — reference implementation

**Join:** `portable-capability-gateway@1.0.0`. All evidence is authoring-surface only. Private roots are supplied at runtime and linked by the handoff, not hardcoded in repository content. `IMPLEMENTATION_EVIDENCE_ROOT` resolves the earlier provider receipt; `EVIDENCE_ROOT` resolves this documentation receipt; `GATEWAY_ROOT`, `GATEWAY_CANONICAL_ROOT`, `GUIDELINE_ROOT`, `BASE_ROOT`, `SHEETS_ROOT`, `GRAPH_ROOT` and `GRAPH_CANONICAL_ROOT` resolve inspected native checkouts; `STATIC_RENDER_SCRIPT` and `MERMAID_ROOT` resolve the retained local renderer and installed notation package. Temporary evidence is local and not guaranteed to survive cleanup; loss requires rerun before dependent claims.

| ID / VCC | Named invocable check | Recorded result and limits |
|---|---|---|
| E0 / V2–V7 input | Prior `audit-candidate.mjs` in IMPLEMENTATION_EVIDENCE_ROOT | `candidate-audit.json`: K0 23 files, 538/538 tests, strict public types, two injected calls/zero external calls. Historical exact-scope audit expects 23 paths; do not rerun it as a 24-path audit |
| E1 / V1,V7 historical input | Earlier `node "$EVIDENCE_ROOT/check-spec.mjs"` receipt | Historical check of the prior DOC1 revision; its content hash and findings do not certify the current two-document scope |
| E2 / V2–V4,V6–V7 historical input | Prior `npm --prefix "$GATEWAY_ROOT" test` with `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1` | Historical pre-registry run: 538/538 passed with reference/preset prechecks; current full-suite result is E7; neither test run proves live provider compatibility |
| E3 / V4 historical input | Prior strict/no-emit package-export consumer and negative-contract check | Historical check exited 0 with empty diagnostics; this lane adds no type sources, but does add shared MCP runtime registry code |
| E4 / V5 historical input | Prior cross-repository consumer rehearsal with injected roots | Eight rows/provider; Base/Sheets values exact and zero worksheet formulas; Graph display escapes underscore and normalizes non-breaking space; two injected calls, zero external/live calls |
| E5 / V7 historical input | Earlier spec check, diff check and independent read-only review | Historical receipt binds the prior DOC1 hash and B0/K0; it does not certify this revision or the WhatsApp companion |
| E6 / V7 and diagrams | `DIAGRAM_REGISTER=1 node "$GUIDELINE_ROOT/scripts/check-diagram-canvas-render.mjs" "$GATEWAY_ROOT/docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"`; existing local `render-diagrams.mjs` | Four diagrams: 21 ordinary nodes/18 edges/two clusters, zero parse findings; native projection agrees and `d3` resolves; all four SVGs rendered and visually inspected in the local browser with zero console errors/warnings; separate receipts below |
| E7 / V3–V7 local runtime | Prior `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1 npm test` and scratch server/webhook/MCP rehearsal | Historical full suite passed 559/559, 0 failed/skipped; rehearsal covers `/mcp`, `/healthz`, `/readyz`, Reference Browser, signed webhook challenge/POST, invalid-signature rejection and guarded call behavior. It does not verify Cloudflare production |
| E8 / Cloudflare local build | `npm exec --yes --package=node@22.23.0 -- node tools/build-cloudflare-assets.mjs build` | Passed locally with `cf 1.1.0`: seven Worker JavaScript chunks, largest 419,021 bytes (<500,000-byte limit); the build does not upload. Account plan, production Worker, billing, GitHub Actions secrets, and Meta authority remain independently unverified |

E6 native check: `node "$GRAPH_CANONICAL_ROOT/node_modules/tsx/dist/cli.mjs" --tsconfig "$GRAPH_ROOT/canvas/tsconfig.json" "$EVIDENCE_ROOT/projection-check.mts"`, with roots and validation guard injected, records `projection-result.json`. Static preparation: `node "$STATIC_RENDER_SCRIPT" "$GATEWAY_ROOT/docs/prd-tad-adr-mvp-gtm-agentic-gateway.md" "$MERMAID_ROOT" "$EVIDENCE_ROOT/preview"`; a loopback-only preview and in-app browser inspection produced `render-proof.json` and `diagrams.png`. Source-diagram hashes bind both proofs without relying on screenshot text extraction. This is not integrated Graph UI acceptance.

E2's named suites include resolver, references, presets, provider connectors, MCP transport/security/packaging, transfer, native reader/legacy projection, provider-records, record-snapshot and readonly-mcp. They establish bounded contract behavior, not current live provider tools. E7 records the earlier local runtime rehearsal and current-lane registry test separately; neither substitutes for a remote deployment receipt. E0 records independent code review corrections: native reservation receiver preservation and bounded shared-subtree traversal, each followed by regression tests.

## Findings, readiness and cost

**Join:** `portable-capability-gateway@1.1.0`. The shared Node runtime and WhatsApp paths remain locally runtime-ready; the Cloudflare target's exact local `cf build` passed with all seven JavaScript chunks below 500,000 bytes. Delivered evidence remains `undocumented`: there is no `agentic-gateway` Worker, billing-read authority, verified Workers Free account/quota state, GitHub deploy secret, real Meta production secret injection, or provider-owned receipt. The aggregate claim is locally runtime-ready, not production-verified or market-proven. No GCP or Cloud Run deployment is allowed.

| Gap | Dimension / local rung / delivered rung | Missing evidence / recovery owner / trigger |
|---|---|---|
| G1 | Clean-user experience / undocumented / undocumented | V8 steps/time; Integration Engineering; next authorized clean trial |
| G2 | Economics / undocumented / undocumented | ROI, labor and total 12-month cost; Product; measured same-journey pilot |
| G3 | Provider compatibility and authority / runtime-ready local workflow / undocumented | Current production Meta principal, business scope, read-only/live-call semantics, provider quota/headroom and remote network egress receipt; Integration Engineering; separate live authorization with real secrets |
| G4 | Consumer adoption and deployment / runtime-ready local workflow / undocumented | Released exact pins, GitHub Actions Cloudflare credentials, billing-read evidence, Free-plan hard-quota/$0 proof, rollback target, Worker deployment and post-deploy receipt; Release Engineering; separate release/adoption scope |
| G5 | Presentation fidelity / dev-proven with losses / undocumented | Escaped underscore/non-breaking-space differences; consumer owner; only if canonical round-trip is requested |
| G6 | Full conformance and integrated UI acceptance / undocumented / undocumented | Exhaustive guideline/companion audit and integrated graph/mobile/accessibility acceptance remain unverified; static layout review alone is insufficient; Technical Writer; before broader alignment claims |

Open typed findings tracked for the bounded authoring review (rule text retained beside Rule ID; owner/trigger above):

| Finding Type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| unimplemented-guideline | major | time-to-value#2 — "Validate TTV on a clean environment before Phase 3 sign-off" | PRD V8 / G1 | "Unmeasured / V8" | Locally reproducible check: record clean operator steps and elapsed time against each target |
| missing-economics-metric | major | shared-utilities-and-invocation-reuse#7 — "GTM measures integration time, failed/repeated actions and support cost for the same buyer journey before/after reuse" | GTM / G2 | "support minutes and acceptance threshold" | Locally reproducible check: measure the same approved journey before/after reuse and record labor/TCO inputs |

Observed bounded rule coverage: parent artifact-bearing 9/11 linked with proof, diagram identity/inventory 2/2, canvas projection/render 2/2, union 13/15; advisory sample 0. Sampled parent anchors: frontmatter#1 and #4 (full anchor `markdown-yaml-frontmatter-enforcement`), artifact-continuity-authoring-seam#1, #3 and #5; pain-point-to-feature-mapping#1; demo-skeleton#1; shared-utilities-and-invocation-reuse#2 and #7; lane-topology--deploy-boundary#2; time-to-value#2. Diagram anchors: diagram-identity-contract#1 and #3. Canvas anchors: render-target-contract#3 and dual-target-portability#6. The two open obligations are G1/G2. These are a declared bounded sample, not total guideline counts; E5 retains exact rule text, artifact links, the observed ratio and findings. No full conformance verdict is made.

Final bounded open counts: blocker 0, major 2, minor 0. Independent initial review found four additional majors and one minor; all five were corrected, followed by deterministic correction checks. Native renderer resolution and ordinary-node/cluster counts were also corrected during checking. The independent reviewer did not perform a second full semantic audit. E5 records deterministic six-field findings, counts (including zero for types with no observed finding), scope and unsampled domains; zero observed is not proof that an unsampled rule was checked. There is no prior version of this document to compare; compare review iterations and preserve K0 rather than rewriting historical receipts.

Cost receipt: new provider requests/writes 0, paid external service effects 0, new runtime dependencies/modules 0, always-load delta 0. Local diagram ingest/render uses zero serving-model calls/tokens. New evidence lives outside the repository; test fixtures remain synthetic under `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1`, supplemented by targeted locator/credential-pattern checks, shared MCP CLI invocation, and local signed webhook proofs, not treated as a magic scanner. Check durations and document bytes are recorded in E5/E7. Total authoring model tokens, guideline-load tokens, wall time, labor/electricity and compliance with advisory caps are unmetered; do not infer a $0 total-TCO claim.

Successor Context: Integration Engineering retains a locally runtime-ready candidate, two specifications, a Cloudflare Worker adapter, and a guarded manual workflow. Source publication, deployment, live WhatsApp calls, and write-back are separate effects. Cloudflare MCP is connected, but the account has no `agentic-gateway` Worker, current script usage is Standard, billing-read is denied, and repository/Meta production secrets are absent. Recheck only after verified Workers Free/$0/quota evidence, exact GitHub and Cloudflare deploy credentials, rollback target, and Meta secrets are present; clean-user value and economics also remain unmeasured.
