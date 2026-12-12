---
title: "Portable table handoff — reference implementation: Lark Suite"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "1.0.1"
revision: "1.0.1"
prd_revision: "1.0.1"
tad_revision: "1.0.1"
adr_revision: "1.0.1"
mvp_revision: "1.0.1"
gtm_revision: "1.0.1"
date: "2026-12-07"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-table-handoff"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--lark-base-on-demand"
agent_id: "integration-engineer"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Portable table handoff — reference implementation: Lark Suite

## Context and authority

All five roles consume `portable-table-handoff@1.0.1`. This authoring amendment follows the START-admitted 1.0.0 draft, adding observed evidence, review corrections and explicit V9 timing deferral without expanding admitted code paths or external authority. The user requested an export-first design and a local, read-only, on-demand API implementation with registered worktrees, no live provider access, commits, pushes or deployment. That instruction closes every external effect boundary; it supersedes generic release automation. Authentication setup, provider export, record access and write-back are not authorized by this artifact.

**0:** An operator needs the same records in several local tools; repeated acquisition and presentation-format round-trips increase effort and fidelity risk. Problem evidence is this request and prior local interoperability checks, not market demand.
**1:** Produce one bounded native-reader candidate and demonstrate its shared projections using synthetic offline responses during this increment. Production adoption, customer payment and repeat demand require separate evidence.

**Ranked next outcome:** Prove that one explicitly refreshed, selected-field snapshot can serve three existing consumers without further provider requests. Uncertainty: schema/identity preservation under paging and failure. Cheapest sufficient test: injected transport plus existing consumer contracts; threshold: every Must VCC passes, zero external provider requests; observation window: this authoring increment. Stop on scope admission failure or two alignment cycles without reducing blockers; at most three cycles.

Bounds: initial active-time estimate 90 minutes, review/rework ceiling 150 minutes, no paid runtime effects, no model in the product read path, at most one new authoring lane and one concurrent reviewer, no new dependency, under 600 lines/file and 500,000 bytes/chunk, under 100 KB authored runtime/type/test delta, at most six changed/new runtime modules. Authoring model tokens/cost are not metered here and must not be reported as zero; advisory token ceiling 50,000 for this increment. Always-load runtime delta: zero; optional connector imports only.

## PRD

### Users, pain and scope

The user/operator exports occasional snapshots; the integrator maintains recurring acquisition; the reviewer verifies source-to-result identity. Buyer is a hypothesis: a small team already reconciling table exports. Beneficiary is the analyst; willingness to pay remains unvalidated.

| Feature | Pain → hook → break → fix → close | Priority / reuse economics |
|---|---|---|
| F1 Offline handoff default | Occasional transfer → usable file → setup outweighs benefit → export a selected table as CSV/XLSX → local analysis without ongoing credentials | Must document; reuse existing serializers/importers, no new export UI |
| F2 On-demand acquisition advanced | Repeated manual copies → explicit refresh → per-app reads diverge → acquire once and reuse a bounded snapshot → deterministic local fan-out | Must implement; extend existing transport owner, no scheduler |
| F3 Safe projection | Text changes and formula inference → typed cells → lossy document round-trip → preserve neutral typed records and original selected rich-text values → deliberate derived views | Must implement; reuse projection and serializer owners |
| F4 Continuous sync/write-back | Stale data → freshness → conflicts and authority cost → defer until evidenced need → no implied mutation | Won't this increment |

### Stories and acceptance criteria

As an operator I want an export-first route so that occasional use needs no connector credentials. As an integrator I want explicit read refresh and cached reuse so that repeated local views do not repeatedly call the provider. As a reviewer I want scope, budgets and source identities retained so that a partial/error result never replaces the last accepted snapshot.

| VCC | Given / when / measurable end state | Named check / constraint |
|---|---|---|
| V1 | Given no recurring need, when reading the entry documentation, export is the default and API is advanced | Document review; no export is actually initiated |
| V2 | Given a host binding, when constructing a client, zero calls occur; a read issues only schema GET and record-search POST | Native reader tests; exact per-call authorization, user identity, no arbitrary route |
| V3 | Given selected field IDs, when pages finish, selected schema and unique namespaced record IDs accompany typed values | Native reader tests; unknown types, duplicate IDs, cursor loops and schema drift reject |
| V4 | Given an accepted snapshot, cached read makes zero calls; failed explicit refresh retains that snapshot | Native reader tests; no timer/polling/retry, no cross-principal cache |
| V5 | Given external text/null/number/boolean cells, projection preserves scalar values and explicit text cells | Projection and existing serializer tests; raw rich text retained separately, display loss disclosed |
| V6 | Given hostile or excessive input, acquisition fails with redacted error and no partial cache publication | Byte/row/page/deadline/abort/grant tests; no redirects or provider error echo |
| V7 | Given injected synthetic targets, offline cross-repository checks exercise native public consumers | External runtime-root-injected check; no tenant fixture/path embedded in source |
| V8 | Given a local candidate, unchanged owner regressions and independent code review pass | Existing repository test command plus reviewer; no release/runtime claim |
| V9 | Given an authorized clean operator environment, handoff/refresh/projection finish within their estimated TTV bounds | Timed clean-user journey with step count; not substituted by automated test duration; deferred, prevents full alignment/runtime-ready sign-off |

### Success metrics and exclusions

| Metric | Baseline | Target / observation |
|---|---|---|
| TTV export | Unmeasured | Estimate ≤3 operator steps / ≤5 minutes after access; clean-user timing deferred until approved |
| TTV advanced | Unmeasured | Estimate ≤4 integration steps / ≤30 minutes after authorized host exists; clean-user timing unverified |
| TTV projection | Unmeasured | Estimate ≤2 steps / ≤1 minute from accepted snapshot to local projections; clean-user timing unverified |
| Repeated acquisition | One independent read per consumer is the avoided design, not a measured production baseline | Zero extra provider requests for cached fan-out, test-measured |
| Runtime serving tokens | No model required | 0 per invocation by architecture |
| Runtime spend | External quota/cost unverified | $0 authoring fixture effects; live access denied without current host proof |
| Local / delivered readiness | undocumented / undocumented | Evidence-derived local rung; delivered remains undocumented |
| ROI score | Unmeasured | No numerical savings claim; compare operator minutes before/after a later pilot |

No new UI, OAuth workflow, arbitrary SQL, upload/download of attachments, scheduling, webhooks, retries, writable synchronization, automatic consumer pin updates or whole-suite integration. Other suite resources require separately scoped adapters. Exported files are point-in-time handoffs, not synchronization contracts; do not assume export includes stable IDs, formulas, relationships or rich metadata. Preserve a separate schema/identity manifest when reconciliation matters. CSV is flat interchange; XLSX is spreadsheet handoff; Markdown is derived reading, not the authoritative round-trip format.

## TAD

### Component and reuse boundaries

Provider-specific transport remains optional; consumers see a portable snapshot and existing relational/matrix/view projections. Remote source remains authoritative. Local stores own only accepted local copies; cache is volatile, per bound client, explicitly clearable and never a shared durable authority.

| Component | Owns / decision | Interface / deliberate limit |
|---|---|---|
| Transport owner | Extend existing bounded authenticated request path | Fixed endpoint family, frozen effect reservation, combined byte budget, deadline and redaction |
| Native reader | New optional adapter | Host fixes source/base/table/view/principal/field IDs; caller can only read cached or explicitly refresh |
| Snapshot projection | Extend existing scalar projector rather than copying it | Typed scalar table, literal matrix, export view; never fabricate SQL-function provenance |
| Record serializer | Reuse unchanged | CSV/JSON/Markdown; formula-safe CSV is a display artifact, not byte-identical text |
| Relational / spreadsheet / graph consumers | Reuse public contracts, retain existing storage ownership | Offline contract rehearsal now; immutable dependency adoption remains pending |
| Orchestration and shared design | Retain existing owners | No new controller, model, theme or UI |

### Criterion / design / decision joins

Directive IDs: D1 = document export as default without initiating it; D2 = implement fixed-scope explicit read/refresh with fail-closed bounds; D3 = project accepted snapshots through existing consumer contracts; D4 = evaluate offline and retain closed external boundaries. Design IDs: T1 = Transport owner; T2 = Native reader and lifecycle; T3 = Snapshot projection plus unchanged record serializer; T4 = existing consumer contracts; T5 = this document and entry documentation. These IDs resolve the component table bidirectionally; all implement ADR-1 at this revision.

| Feature / criterion | Directive | Design | Decision | Evidence join |
|---|---|---|---|---|
| F1 / V1 | D1 | T5, policy-only | ADR-1 default mode | E1 |
| F2 / V2–V4 | D2 | T1, T2 | ADR-1 advanced mode | E2 |
| F2 / V6 | D2, D4 | T1, T2 | ADR-1 authority/bounds | E2 |
| F3 / V5 | D3 | T3 | ADR-1 fidelity | E2 |
| F3 / V7 | D3 | T3, T4 | ADR-1 reuse | E3 |
| F2–F3 / V8 | D4 | T1–T5 | ADR-1 preservation | E2, E4–E7 |
| F1–F3 / V9 | D4 | T4, T5 | ADR-1 later pilot | Unsatisfied; named gap G1 |

Per-feature authoring ceilings: F1 30 minutes / 10,000 tokens; F2 75 minutes / 25,000 tokens; F3 45 minutes / 15,000 tokens. Each allows at most three alignment cycles, stopping after two without blocker reduction; these narrow the 150-minute/50,000-token aggregate ceiling. Product invocations use zero model tokens and the TAD deadline; authoring consumption is unmetered, not a claimed zero.

### Native snapshot contract

`record-snapshot/v1`: source provenance (provider, source ID, table ID, optional view ID, identity and principal), acquisition timestamp, query-window completeness, `transactionallyConsistent: false`, selected columns with stable IDs/names/scalar kinds, namespaced record IDs and scalar rows. Original selected provider field values remain in `rawRecords` to retain rich text/link metadata; projection losses are explicit. No credentials, base token or HTTP error body in returned snapshots. IDs are scoped by configured source and table to avoid cross-source collisions.

Only native text, finite number and checkbox fields are accepted initially. Missing selected record values become null; unexpected returned fields fail closed. Text segments of known text/URL types produce display text without evaluating links or formulas; unknown segment or field types reject. Schema is read before and after record pages and compared for selected fields; this catches observed drift but does not establish a transactional snapshot. Duplicate names, duplicate IDs, changed totals where supplied, repeated cursors and incomplete windows reject.

Enforced hard bounds (V6): 64 selected columns, 1,000 discovered fields, 2,000 rows, 10 pages per phase, 24 total requests, 480,000 combined response bytes, 480,000 serialized snapshot/projection bytes, 16,000 request bytes, 1,024 UTF-8 bytes per scalar string/selected column name, 30-second overall deadline. Consumer limits remain independent: a 512-row worksheet needs room for a header; larger valid relational snapshots are not silently truncated into it.

A host-owned reservation binds the exact endpoint/method/body, principal, source and read operation to one expiring credential and one proven hard-$0 call. No reservation means no request. The connector cannot prove provider billing or ACL claims by itself. Fixed origin and redirect rejection prevent credential routing to arbitrary hosts; provider messages are not exposed. Cache publication occurs only after all checks pass. Explicit cache clearing never changes remote data. No live host is created during this task.

### Invocation and lifecycle

One optional headless capability: construct → read → cached read or explicit refresh → project → clear. Concurrent acquisitions and clearing during acquisition reject `BUSY`; a cached read during refresh may return the previously accepted snapshot. Failed refresh never replaces it (V4/V6). There is no TTL or automatic revocation check on cached reads: the host must discard the client/cache on permission or principal change, and keep `fetchedAt` visible. Browser credential routes, HTTP server endpoints, tool routes and `/`, `#`, `@` dispatch are unsupported in this increment; later adapters must consume this capability rather than introduce another registry. Offline consumers need only saved typed snapshots; stale age is visible through acquisition time. No new browser/device accessibility behavior is claimed.

Build/release DAG: shared contracts/transport → optional connector/projection → owner tests/export → exact immutable consumer pins → consumer integration → affected checks. Runtime fan-out is not a build dependency cycle. Existing graph knowledge ingestion intentionally sanitizes identities and has different refresh/retry semantics; retain it rather than silently replace it with this fidelity-oriented reader. Consolidation requires separate compatibility evidence.

### Flow classification and diagram register

| Feature / journey | User journey | Workflow | Data | Harness | Topology |
|---|---|---|---|---|---|
| F1 select/export/open | Applicable: operator handoff | Applicable: file transfer | Applicable: file → local consumers | N/A: no AI pipeline; reviewer Integration Engineering | Applicable: remote/local boundary |
| F2 refresh/reuse | Applicable: integrator refresh | Applicable: authorize/read/validate/cache | Applicable: schema + records → snapshot | N/A: no AI pipeline; reviewer Integration Engineering | Applicable: host/provider boundary |
| F3 inspect/project | Applicable: local analysis | Applicable: project/export | Applicable: snapshot → three projections | N/A: no AI pipeline; reviewer Integration Engineering | Reuses local boundary of F2 |

All four diagrams target a local static SVG preview with source-text fallback; projecting counts are independently checked by the existing diagram-contract evaluator. They describe intended interactions, not deployed capabilities. Version 1 introduces the two-mode handoff; no previous diagram exists. Workflow uses the documented portable projecting variant to share a node-link representation.

**Diagram JRN-1** · Class: Journey stage map · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-07
**Caption:** The operator reaches local value through default export or advanced explicit refresh; F1–F3.

```mermaid
flowchart LR
  need["Select scope<br/>Stage · Entry"]
  file["Export file<br/>Stage · Default"]
  refresh["Explicit refresh<br/>Stage · Advanced"]
  inspect["Inspect local views<br/>Stage · Outcome"]
  need -->|"occasional"| file
  need -->|"recurring and authorized"| refresh
  file -->|"local handoff"| inspect
  refresh -->|"accepted snapshot"| inspect
```

**Component Inventory — JRN-1** (Integration Engineering; no clusters). Caption and table are the offline/accessibility fallback; clean-user timing remains unmeasured.

| Node key | Role · Type | Action / touchpoint / friction → opportunity | Local rung | Delivered rung |
|---|---|---|---|---|
| `need` | Stage · Entry | Choose scope / source selection / excess scope → minimal fields | spec-complete | undocumented |
| `file` | Stage · Default | Export / file menu / manual steps → no recurring credentials | spec-complete | undocumented |
| `refresh` | Stage · Advanced | Refresh / host call / setup cost → cached reuse | spec-complete | undocumented |
| `inspect` | Stage · Outcome | Analyze / local views / fidelity risk → typed source retained | spec-complete | undocumented |

**Diagram WFL-1** · Class: User workflow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-07
**Caption:** One operator action chooses file use, cached reuse or an authorized refresh; all failure exits retain accepted state.

```mermaid
flowchart LR
  operator["Operator<br/>Actor · External"]
  local["Local file importer<br/>Consumer · Service"]
  host["Bound host<br/>Router · Service"]
  source["Provider or fixture<br/>Producer · Service"]
  cache[("Accepted snapshot<br/>Store · Volatile")]
  operator -->|"1 · export and open file"| local
  operator -->|"1 · read or refresh"| host
  cache -->|"2 · cached read"| host
  host -->|"2 · reserved refresh only"| source
  source -->|"3 · schema and records"| host
  host -->|"4 · validated atomic publication"| cache
  host -->|"5 · result or redacted failure"| operator
```

**Component Inventory — WFL-1** (Integration Engineering; no clusters). Header substitution: portable flowchart rather than sequence notation, to preserve graph projection; numbered edges carry order. Happy path is steps 1–5; alternate is cached step 2; error at any acquisition step returns a redacted failure at step 5 without publishing. Postcondition: local file opened, or one complete bounded snapshot accepted, or previous accepted state retained; no remote mutation.

| Node key | Role · Type | Responsibility | Local rung | Delivered rung |
|---|---|---|---|---|
| `operator` | Actor · External | Select export or read/refresh | spec-complete | undocumented |
| `local` | Consumer · Service | Existing file importer, separate from reader cache | spec-complete | undocumented |
| `host` | Router · Service | Authorize and validate advanced read | spec-complete | undocumented |
| `source` | Producer · Service | Synthetic replies now; live boundary closed | spec-complete | undocumented |
| `cache` | Store · Volatile | Publish atomically after checks | spec-complete | undocumented |

**Diagram DAT-1** · Class: Data flow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-07
**Caption:** A typed snapshot preserves identity/raw values; derived artifacts have explicit fidelity limits.

```mermaid
flowchart LR
  exported["CSV or XLSX<br/>Producer · File"]
  native["Schema and selected records<br/>Producer · API"]
  snapshot[("Typed snapshot<br/>Store · Record")]
  local["Existing local importer<br/>Consumer · Service"]
  table["Relational table<br/>Consumer · Projection"]
  matrix["Literal matrix<br/>Consumer · Projection"]
  document["Readable document<br/>Consumer · Projection"]
  exported -->|"operator-selected handoff"| local
  native -->|"validate and normalize"| snapshot
  snapshot -->|"stable IDs and scalar types"| table
  snapshot -->|"explicit cells"| matrix
  snapshot -->|"escaped presentation"| document
```

**Component Inventory / Data Flow — DAT-1** (Integration Engineering; no clusters). File-to-snapshot identity reconstruction is not implemented or implied; no silent truncation or partial accepted snapshot.

| Node key | Role · Type | Input → output / persistence / error | Local rung | Delivered rung |
|---|---|---|---|---|
| `exported` | Producer · File | Selected file → importer / operator-owned / import errors | spec-complete | undocumented |
| `native` | Producer · API | Selected schema + pages → validation / none / reject | spec-complete | undocumented |
| `snapshot` | Store · Record | Validated pages → record-snapshot/v1 / volatile / retain prior | spec-complete | undocumented |
| `local` | Consumer · Service | CSV/XLSX → local format / consumer-owned / reject | spec-complete | undocumented |
| `table` | Consumer · Projection | Snapshot → relational table / none / bounds reject | spec-complete | undocumented |
| `matrix` | Consumer · Projection | Snapshot → typed cells / none / bounds reject | spec-complete | undocumented |
| `document` | Consumer · Projection | Snapshot → escaped view / none / loss disclosed | spec-complete | undocumented |

**Diagram TOP-1** · Class: Runtime topology · Notation: flowchart TB · Surface: local SVG · Version: 1 — 2026-12-07
**Caption:** Proposed advanced runtime has one credential boundary; only its offline fixture is exercised now.

```mermaid
flowchart TB
  subgraph remote["External provider boundary · live access closed"]
    provider["Source records<br/>Producer · Service"]
  end
  subgraph device["Authoring lane · local host boundary · operator-controlled residency"]
    adapter["Optional reader<br/>Gateway · Service"]
    store[("Accepted snapshot<br/>Store · Volatile · Local")]
    views["Existing consumers<br/>Consumer · Service"]
    adapter -->|"sync in-process publish after validation"| store
    store -->|"sync in-process read-only fan-out"| views
  end
  provider -->|"bounded HTTPS replies; fixture in rehearsal"| adapter
```

**Component Inventory / Topology — TOP-1** (Integration Engineering). `remote` and `device` are named trust clusters, not extra service nodes. Provider residency is unverified and live access closed; local copies reside on the operator-controlled host. No deployed topology is claimed.

| Node key | Role · Type | Lane / residency / connects to | Local rung | Delivered rung |
|---|---|---|---|---|
| `provider` | Producer · Service | External / unverified / adapter via bounded HTTPS reply | spec-complete | undocumented |
| `adapter` | Gateway · Service | Authoring / local / store via in-process call | spec-complete | undocumented |
| `store` | Store · Volatile | Authoring / local / views via in-process read | spec-complete | undocumented |
| `views` | Consumer · Service | Authoring / local / no provider calls | spec-complete | undocumented |

Diagram inventory rungs describe specified roles only; VCC-derived feature implementation rungs are recorded in MVP, never inferred from a drawing. No lifecycle diagram is required because no persisted workflow state is introduced; no lane-promotion flow is implemented, and the closed Deploy Boundary Register is the authority fallback.

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | yes | 4 | 4 | 0 | 1 |
| WFL-1 | User workflow | flowchart LR | local SVG | yes | 5 | 7 | 0 | 1 |
| DAT-1 | Data flow | flowchart LR | local SVG | yes | 7 | 5 | 0 | 1 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | yes | 4 | 3 | 2 | 1 |

### Deploy Boundary Register

| Boundary | From → to | Evidence / instruction | Recovery | State |
|---|---|---|---|---|
| Source promotion | Authoring → mirror | No commits/push authorized | Retain candidate; no canonical rewrite | closed |
| Consumer deployment | Mirror → delivery | No deployment authorized | Keep existing pins/runtime | closed |
| Provider acquisition | Authoring fixture → live source | Explicitly prohibited this increment | Offline fixtures; last accepted local snapshot | closed |
| Provider mutation | Any → remote write | Not implemented or authorized | No write endpoint exists | closed |

## ADR-1: Export first, optional native reader

**Status:** Accepted for local implementation only. **Date:** 2026-12-07. **Join:** portable-table-handoff@1.0.1.

Constraints: $0 external effects in this task, no remote access, no default credentials, interoperable data, bounded resource use, existing component ownership. Every candidate must satisfy these constraints before comparison.

| Candidate | Constraint disposition | Argument / outranking |
|---|---|---|
| Local CSV/XLSX handoff | pass for occasional transfer | Outranks API for least setup; recurring freshness remains manual |
| Optional native API reader using injected fixtures | pass for this increment | Outranks repeated export for the advanced repeated-read use case; not globally superior |
| Open-format local JSON snapshot | pass, FOSS local alternative | Canonical machine exchange; complements both acquisition paths |
| Markdown as canonical data | fail-fidelity | Presentation escaping/whitespace and missing type/identity semantics |
| Browser scraping / URL as data feed | fail-stability | Locator is not the record contract |
| New SQL application / per-consumer connectors | fail-minimum-scope | Deployment or duplicated acquisition not justified |
| Continuous sync / write-back | fail-authority | Conflict, cost and effect gates outside this increment |

The export/API alternatives remain incomparable across occasional versus recurring use, hence separate modes rather than a weighted universal winner. No contested choice needs a new decision controller. Revisit when a measured pilot shows manual refresh cannot meet freshness or existing rich types are required.

Reuse choice: share existing transport and projection internals; retain the SQL adapter's accepted input/error/limit contract; retain intentionally sanitized graph ingestion. No new package or provider SDK. Consequence: scalar MVP is deliberately narrower than the provider schema. Recovery: keep existing consumer pins and accepted local snapshot; remove the optional binding to stop future calls; no remote state to roll back.

| TCO dimension | Local export / local typed snapshot | Optional on-demand host | Managed continuous service |
|---|---|---|---|
| Infra / egress | Existing device; incremental spend unmeasured | Not provisioned; provider pricing unverified | Deferred; unknown |
| Runtime model tokens | 0 | 0 | Not selected |
| Operations | Manual transfer time unmeasured | Host identity/quota maintenance unmeasured | Higher scope, not costed |
| 12-month financial forecast | Incomplete; no savings/revenue claim | Incomplete; no live approval | No commitment |

## MVP

Consumes F1–F3, V1–V9 (V9 deferred) and ADR-1 at `portable-table-handoff@1.0.1`. Slice: documentation + optional native reader + shared projections + offline tests. Source release, default UI integration and production operation are not delivered by a local candidate.

| Feature | VCC join | Evidence / local rung | Delivered rung |
|---|---|---|---|
| F1 export-first instructions | V1 | E1: entry choice checked / dev-proven | undocumented |
| F2 bounded cached reader | V2–V4, V6 | E2: native reader checks pass / dev-proven | undocumented |
| F3 projection interoperability | V5, V7–V8 | E2–E4: typed projection/consumer/owner checks pass with disclosed presentation losses / dev-proven | undocumented |

### Demo beat tables

| Must feature (120 seconds each) | Hook 10s | Probe 15s | Reveal 30s | Domain action 45s | Close 20s |
|---|---|---|---|---|---|---|
| F1 | Occasional handoff | Read export-default instructions | V1 / E1: default choice explicit | Explain export → local import without initiating provider export | State manifest/fidelity limits |
| F2 | Avoid repeated acquisition | Inject synthetic host | V4 / E2: cached read adds zero calls | Read, refresh, induce failure, retain prior snapshot | State live boundary closed |
| F3 | Preserve literal data | Synthetic formula-looking text | V5 / E2: no formula inference | Project into three existing consumer contracts, inspect E3 differences | Retain canonical snapshot; state display losses |

These are planned demonstration beats, not a claim that a timed user demo occurred. Clean-user timing is not measured by test execution. Domain-object maturity is unassessed; functional tests alone do not prove an agent experience level.

### Roadmap / pivot-or-persevere record

| Phase | Named prerequisite / exit VCC | Evidence owner / stop threshold | Recovery / successor trigger |
|---|---|---|---|
| P1 local candidate | START admission / V1–V8 offline checks | Integration Engineering / stop on unsafe or incomplete read | Keep prior consumer pins / exact candidate review |
| P2 adoption, deferred | P1 plus separate release authority / VP2: every selected consumer resolves the exact released owner revision and affected checks pass | Release owner / stop on any pin or affected-check failure | Retain prior pins; do not deploy / approved integration receipt |
| P3 read-only pilot, deferred | VP2 plus separate live authority and current ACL/cost proof / VP3: ≥2/3 operators finish and recurring users reduce measured transfer time over two weeks | Integration Engineering / pivot if threshold fails | Discard bound client, return to export / recorded pilot verdict |
| P4 sync assessment, deferred | VP3 shows manual freshness misses a pre-registered target / VP4: reviewed successor ADR accepts or rejects incremental sync against measured need | Product owner / stop if no measured need or mutation authority | Retain read-only design / separately approved successor scope |

Later phases wait on evidence/authority, not promised dates. No later phase is authorized by its presence here. Current decision is persevere only with the local read-only candidate; no market or runtime success is inferred.

## GTM

The operator request grounds a problem, not a market. Segment hypothesis: small teams reusing operational tables in local analytical tools. Geography, market sizing and willingness to pay are unknown. Monetization is deferred; first-dollar ranking is hypothesis only: existing-team integration assistance before a hosted subscription because the first reuses the implemented local mechanism. Both lack offer/payment/repeat-demand evidence; neither is demand-validated or mechanism-proven commercially.

A later approved pilot should register hypotheses before observation: three operators complete the export journey without assistance, then compare manual transfer minutes and failed/repeated actions with explicit refresh over two weeks. Continue only if ≥2/3 succeed and recurring users show a measured time reduction; otherwise improve the export path or stop advanced scope. Price/channel decisions require buyer evidence before an offer. No messages, sales outreach, legal or compliance certification in this task.

Operations: Integration Engineering owns support, schema-drift triage and source-adapter retirement; operator owns source permission and local data retention. Cache retention lasts until clear/process end; externally saved files follow the operator's policy. Legal/IP/data-jurisdiction review is deferred until a real distribution or provider-hosted deployment. No new entity, hiring, funding or capitalization is required for this local authoring slice. A full financial model, deck and business plan are not needed for this implementation decision and are not claimed complete.

## Coverage and continuity

Source sections below are joined at `portable-table-handoff@1.0.1`; dispositions describe coverage, not readiness. One owner: Integration Engineering.

| ID | Disposition | Source | Evidence / gap and next check |
|---|---|---|---|
| C01 | covered | PRD | Operator request; buyer pain/WTP still unvalidated; revisit pilot |
| C02 | deferred | GTM | Market sizing/timing unknown; requires distribution decision |
| C03 | covered | ADR-1 / GTM | Alternatives explicit; offer remains hypothesis; revisit buyer evidence |
| C04 | covered | PRD / TAD | Stories, VCCs and offline reach; timing unverified |
| C05 | covered | TAD | Owner/contract/flow boundaries; verify candidate |
| C06 | covered | TAD | Failure/privacy/budgets; E2 offline security checks, no live ACL claim |
| C07 | covered | ADR-1 | Constraints and use-case-specific comparison; review |
| C08 | covered | MVP | E1–E7 local evidence; V9 deferral caps readiness at dev-proven |
| C09 | deferred | GTM | Acquisition/retention data absent; depends on authorized pilot |
| C10 | covered | GTM / TAD | Local support/retention roles; no service operation claim |
| C11 | deferred | GTM | Jurisdiction/contracts unknown; revisit distribution/hosting |
| C12 | deferred | ADR-1 / GTM | Incomplete economics sketch; no paid offer until grounded |
| C13 | not-applicable | GTM | No capital transaction in local slice; reviewer Integration Engineering; revisit funding |
| C14 | covered | Context / Evidence | START/check only; release/deploy closed |
| C15 | not-applicable | GTM | No audience projection requested; reviewer Integration Engineering; revisit audience decision |
| C16 | covered | MVP / GTM | Stop/revisit thresholds and successor outcome recorded |

Coverage: 16/16 dispositioned; 10/14 applicable domains covered, 4 deferred, 2 not applicable. Deferred items do not block local fixture implementation but block dependent commercial claims.

## Grounding — reference implementation

Authoring rules: `huijoohwee.github.io` at `f924c1f9a6cfb371f9a34fa89bafdd25e8f1bde7`, guidelines index v3.5.2, templates v1.6.1 and planning record v1.1.5. Paths are locators, not proof of capability.

| Owner / exact native revision | Inspected capability | Decision / evidence |
|---|---|---|
| agentic-gateway @ 8178cc1469e05d2150a3bd8379b89a9ee71a0ca9 | connectors/lark-base-database-wire.mjs: bounded request; connectors/lark-base-database-projection.mjs: scalar projection; transfer/record-export.mjs: serialization | Extend existing owners; keep SQL compatibility tests |
| agentic-base @ f362849e62e70c2853743d86b094badd632562d5 | src/relational-table.mjs: defineRelationalTable | Reuse public contract; E3 fresh synthetic consumer check |
| agentic-sheets @ 57d7baf9bd0b7fd08833c19dedbf9aeaca7f683b | sheets/facade.mjs: typed cells/relational tables | Reuse; snapshot row-limit bypass is previously observed and not closed here |
| agentic-graph @ 083c6cd5c564cc476d5b9ba997d0f4d42978cf1e | knowledge-source/larkKnowledgeSourceProvider.ts: sanitized ingestion; markdown table parser | Retain intentionally different path; escaped-pipe fix remains a separate candidate |
| [`agentic-os` revision in the lockfile](../package-lock.json) | START workflow and scoped lane admission | Reuse, never bypass admission |

Lark reference API contracts are the native Bitable field-list and records/search endpoints, not published Base Database SQL Functions. Ordinary Base tokens never stand in for a Function site token. Earlier observed Export menu offers Excel/CSV and native Base file; exact export options/fidelity have not been inspected. No native Markdown export was observed. URLs/IDs from the tenant and captured records are deliberately absent from this repository artifact.

Reference docs: https://open.feishu.cn/document/server-docs/docs/bitable-v1/app-table-field/list and https://open.feishu.cn/document/docs/bitable-v1/app-table-record/search; retrieved 2026-12-07. Existing approved host endpoint is the global Lark API origin; region changes need an explicit adapter review.

## Execution planning record — 2026-12-07

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| portable-table-handoff@1.0.1 | C: Grounding table fixes owner revisions · I: Avoid repeated acquisition · D1: Document export default, no provider action | S1 · R: Integration Engineering · A: Author F1/T5 · O: Joined default-mode instructions · joins: D1/F1/V1/T5/ADR-1 · check: E1 | 2026-12-07 |
| portable-table-handoff@1.0.1 | C: Existing bounded transport/projection owners · I: Reuse selected records · D2–D3: Implement explicit read/cache and typed projections | S2 · R: Integration Engineering · A: Implement F2–F3/T1–T4 in admitted paths · O: Optional candidate · joins: D2–D3/F2–F3/V2–V7/T1–T4/ADR-1 · checks: E2–E3 | 2026-12-07 |
| portable-table-handoff@1.0.1 | C: User closes live/release boundaries · I: Prove only local capabilities · D4: Evaluate offline and record limits | S3 · R: Integration Engineering · A: Run independent checks and reconcile T5 · O: Evidence and bounded successor · joins: D4/F1–F3/V1–V8/T1–T5/ADR-1 · checks: E1–E7 | 2026-12-07 |

## Evidence, findings and cost ledger

### Local evidence — reference implementation

`EVIDENCE_ROOT` is the private runtime directory linked in the handoff, never a repository fixture. `GATEWAY_ROOT`, `BASE_ROOT`, `SHEETS_ROOT`, `GRAPH_ROOT` and `GUIDELINE_ROOT` are operator-injected checkout roots. All checks below ran on the authoring surface with `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1`; no mirror/delivery result is implied. Scripts and receipts named below reside under EVIDENCE_ROOT unless they name an owner path.

| ID / VCC | Named invocable check | Recorded result / receipt |
|---|---|---|
| E1 / V1 | `node "$EVIDENCE_ROOT/audit-candidate.mjs" "$GATEWAY_ROOT" "$EVIDENCE_ROOT"` plus bounded independent document review | Default/advanced documentation and all five roles present; 16 unique domain dispositions; candidate-audit.json; semantic review gaps reconciled below |
| E2 / V2–V6, V8 | `node --test "$GATEWAY_ROOT/test/lark-base.test.mjs" "$GATEWAY_ROOT/test/lark-base-projection.test.mjs" "$GATEWAY_ROOT/test/lark-base-database.test.mjs" "$GATEWAY_ROOT/test/lark-base-database-projection.test.mjs"` | Exit 0, 91/91 pass: 46 native + 45 existing SQL tests, 408 ms; all-lark-tests.log; new tests assert zero global-fetch attempts |
| E3 / V7 | `node "$GRAPH_ROOT/node_modules/tsx/dist/cli.mjs" --tsconfig "$GRAPH_ROOT/canvas/tsconfig.json" "$EVIDENCE_ROOT/crossrepo.mts"` with all five injected roots | Exit 0; eight synthetic rows; Base/Sheets exact scalar values and IDs, zero worksheet formulas; Graph eight rows with two disclosed presentation differences; three injected replies, zero external calls; crossrepo-result.json |
| E4 / V8 | `npm --prefix "$GATEWAY_ROOT" test` | Exit 0, 483/483 pass, 3,391 ms; preset/reference checks included; gateway-tests-final.log |
| E5 / V8, diagrams | `node "$GUIDELINE_ROOT/scripts/check-diagram-canvas-render.mjs" "$GATEWAY_ROOT/docs/prd-tad-adr-mvp-gtm-lark-suites.md"` with `DIAGRAM_REGISTER=1`; local `render-diagrams.mjs` preview; declaration compiler check | Projection check: exit 0, four diagrams, 20 nodes/19 edges/two clusters, zero findings; diagrams.log. Actual local renderer: 4/4 SVG, no console errors; render-proof.json. Type declarations: strict/no-emit exit 0; types.log; exact command in handoff receipt |
| E6 / V6, V8 | `node "$EVIDENCE_ROOT/audit-candidate.mjs" "$GATEWAY_ROOT" "$EVIDENCE_ROOT"`; `git -C "$GATEWAY_ROOT" diff --check` | Exit 0; exactly ten admitted paths, no targeted tenant/absolute-host locator matches, every file <600 lines/<500,000 bytes; runtime/type/test files total 78,418 bytes; candidate-audit.json; targeted scan, not a general secret audit |
| E7 / V8 | Independent read-only source review, followed by E2/E4 deterministic regression evaluation | Review found SQL reservation-method receiver regression; fixed and explicit regression test passes. Full selected schema metadata comparison and hostile nested raw snapshot tests pass. Independent document review found six gaps; dispositions below; review-receipt.json |

Source candidate identity (all admitted non-document files, sorted path + NUL + bytes + NUL, SHA-256): `95c22ce6510218efb35d533ff87cf8571eab6932f58c0d8afa586a22bf613c48` on base `8178cc1469e05d2150a3bd8379b89a9ee71a0ca9`. Final document bytes have a separate hash in candidate-audit.json; this avoids self-referential hashing. No commit or immutable release candidate exists.

Fresh E3 consumer bytes: Base at `f362849e62e70c2853743d86b094badd632562d5`; existing Sheets candidate at `57d7baf9bd0b7fd08833c19dedbf9aeaca7f683b` plus its pre-existing row-bound patch; existing Graph parser candidate at `eceba8c6ce196972a20b21ec1637af26bf0f5589` plus its pre-existing escaped-pipe patch. Those worktrees were read, not modified here. Exact paths, patch/file hashes and commands are in the private handoff receipt. These are local compatibility observations, not adopted consumer pins.

E3 specifically observes `under_score` becoming escaped underscore text and a non-breaking space becoming an ordinary space in the Graph Markdown presentation. Canonical scalar snapshot and Base/Sheets values remain exact. Graph is not a canonical round-trip store. The separate Sheets already-formed-snapshot row-limit bypass is not repaired or claimed closed here; the new reader independently enforces its own row bound.

The renderer completed all four SVGs; screenshot/visual layout inspection was unavailable because the in-app Browser viewport was not visible. No application UI was changed. Static rendering is not a new application flow or full mobile/accessibility certification.

### Readiness Gap Matrix

| Workstream | Local rung | Delivered rung | Gap | Priority | Exit criteria (VCC) |
|---|---|---|---|---|---|
| F1 default instructions | dev-proven | undocumented | Clean-user timing unmeasured | major | V9 export timing |
| F2 optional bounded reader | dev-proven | undocumented | Host/runtime adoption deliberately absent; clean-user timing unmeasured | major | V9 advanced timing; separately authorized VP2/VP3 |
| F3 typed local projections | dev-proven | undocumented | Clean-user timing; known derived-text losses; independent consumer import gap | major | V9 projection timing; successor fidelity/import criteria if requested |
| Diagram presentation | dev-proven | undocumented | SVG render checked, visual screenshot unavailable | none | Visible-surface review before a visual-quality claim |
| Release / live pilot | spec-complete | undocumented | No authority, integration receipt or provider proof | none | VP2 then VP3 with fresh authority |

V1–V8 have local check evidence; V9 remains unsatisfied, so the combined artifact and feature rungs are dev-proven, not runtime-ready. Delivery has no receipt and remains undocumented. A local test result cannot authorize release or live acquisition.

### Findings and bounded rule coverage

Initial independent document review: five major findings and one minor, zero blockers. Changes resolve: `duplicate-owner` (cache concurrency/disposal/string bound now in TAD), two `unimplemented-guideline` instances (explicit design joins and roadmap exits), `ungrounded-rao-step` (S1–S3 joins), `missing-demo-beat` (F1–F3 beat table), and `diagram-spec-drift` (Authoring lane now named in TOP-1). The source review's callback regression is independently covered by E2/E4. These dispositions do not assert exhaustive guideline conformance.

For the six artifact-bearing rule anchors sampled by independent document review, linked coverage is 6/6 (parent/continuity 5/5; diagram 1/1; union 6/6), advisory rules in this sample 0. Adding the explicit clean-environment TTV requirement yields 6/7 linked evidence coverage for this bounded scope. Full parent/companion artifact-bearing and advisory totals were not enumerated; no overall alignment certification or Phase 3 sign-off is claimed. C01–C16 domain dispositions are a separate ratio, not a substitute for rule coverage.

Open finding G1 (Integration Engineering owns recovery; only within a newly authorized clean operator environment):

| Finding Type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| unimplemented-guideline | major | time-to-value#2 — "Validate TTV on a clean environment before Phase 3 sign-off" | PRD success metrics / V9 | "clean-user timing unverified" | Locally reproducible check: record operator step counts and elapsed time for export, advanced refresh and projection in a clean approved environment |

Bounded current open counts: blocker 0, major 1, minor 0; `duplicate-owner`, `ungrounded-rao-step`, `missing-demo-beat`, `diagram-spec-drift` now 0; every other finding type in the sampled rule set 0. Unsampled types are not silently asserted zero. Earlier pending placeholders are superseded by this checkpoint, not retained as a second status source.

### Cost and successor ledger

Provider requests 0, provider writes 0, paid service effects 0, serving-model calls/tokens 0 by runtime design. E3 uses three injected replies rather than provider calls. No exports, credential setup, commits, pushes or deployment occurred. One new registered authoring lane; no dependency installation; existing same-lock dependencies reused locally, never treated as pin adoption. START receipt is identified by the exact workflow manifest reference in handoff-receipt.json.

Measured check time: E2 408 ms and E4 3,391 ms, excluding shell overhead; these are machine-check durations, not user TTV or total labor. Total authoring wall time, authoring model tokens, labor/electricity cost and compliance with authoring ceilings are unmetered; no zero-cost or within-ceiling authoring claim. Full cost/TCO and commercial validation remain explicitly incomplete. No release/deploy receipt exists; downstream immutable pin adoption remains pending.

Successor owner: Integration Engineering. Trigger: user reviews the exact local candidate and authorizes the next boundary. Smallest next action is clean-environment V9 validation or separately scoped consumer fidelity/import repair; do not bundle release, provider access or write-back into that decision. Stop on missing authority or unsafe/incomplete input.
