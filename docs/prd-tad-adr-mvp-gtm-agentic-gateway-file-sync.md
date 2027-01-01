---
title: "Shared file sync — reference implementation: agentic-gateway"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.1.0"
revision: "0.1.0"
prd_revision: "0.1.0"
tad_revision: "0.1.0"
adr_revision: "0.1.0"
mvp_revision: "0.1.0"
gtm_revision: "0.1.0"
date: "2027-01-02"
updated_date: "2027-01-02"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-file-sync"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
runtime_readiness_policy: "fail-closed"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--shared-file-sync"
agent_id: "integration-engineer"
load_policy: "on-demand"
guideline_revision: "3.6.0"
source_docs:
  - "huijoohwee.github.io@e487282a10066d70a33c319d4487c49764ba525a:guidelines/prd-tad-adr-mvp-gtm-guidelines.md"
  - "agentic-gateway@c6782da1d007a848a30c2e9c3a54c8404ffd3baa:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
  - "agentic-graph@ca26523e3a9009caf38441543174d1de8d748e72:docs/documents/agentic-graph-storage-sync-prd-tad-adr-mvp-gtm.md"
  - "agentic-database@e9a9d8fa903ba8685855b7e9a4705923cf49300b:prd-tad-adr-mvp-gtm-agentic-database.md"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Shared file sync — reference implementation: agentic-gateway

`portable-capability-gateway-file-sync@0.1.0` joins PRD, TAD, ADR, MVP and GTM for one outcome: a person's files reach their other devices and chosen storage without either copy being lost. It extends `portable-capability-gateway@1.4.3`. Integration Engineering owns it. The [guide](file-sync.md) tells developers how to use it.

## Context and authority

**0:** An operator asked for source file management, storage sync and autosave to be audited, improved and shared across products, devices and users. The audit found one capable sync engine locked inside a single product, two faults that could lose a file, and a switch whose label named a different feature. This is scoped problem evidence from source inspection and two reproduced faults (E8). How often people hit it, and whether anyone would pay, is unknown.

**1:** A person can preview a sync, run it both ways between a local folder or workspace and a storage service they chose, and keep both versions when both sides changed. Another product can adopt the same behavior without rebuilding it. Acceptance is V1–V19 below. The observation period is this increment.

**Ranked next outcome:** prove one round trip with a real storage account. Riskiest uncertainty: simulated services may differ from the real ones. Cheapest sufficient method: one test account, one folder, two devices, recorded results. Stop and revise if any file is overwritten or deleted unexpectedly.

**Authority:** the operator asked for the audit, the implementation, the two hosted drives as supported services and this record. That covers source work in registered lanes. It does not cover a merge, a deployment, a live account connection, a production write or a paid plan.

**Bounds:** every file below 600 lines and 500,000 bytes, no new runtime dependency, no always-loaded prompt text, $0 provider spend, at most three alignment cycles.

## PRD

### Users and pain

| Role | Job | Current workaround |
|---|---|---|
| Person with several devices | Carry on with the same documents anywhere | Copies files by hand and compares them by eye |
| Collaborator in a shared folder | Edit without erasing someone else's change | Messages the others first, or hopes |
| Product developer | Offer safe sync without becoming a sync expert | Copies another product's code, with its faults |
| Operator | Know what a sync will do, where data goes and what it costs | Reads source code |

All pains below are `unvalidated` as market demand. Their problem evidence is the audit, listed under [Evidence](#evidence--reference-implementation).

| Pain → hook | Break → fix → close | Priority | Reuse or build |
|---|---|---|---|
| P1 A first sync or a repeated sync silently replaces a file → "Which copy will survive?" | Trust ends at the first loss → F1 replace only what this device last synced → both versions are still there | Must | Extend the existing engine |
| P2 Nobody can see what a sync will do → "Show me first" | Results appear only afterwards → F2 preview with the same plan the sync uses → counts match | Must | Extend the existing engine |
| P3 Each product needs its own sync → "Can I reuse yours?" | Local folders, services and history were private to one product → F3 shared parts → a second host runs with short setup | Must | Move, then add four small parts |
| P4 Connected drives work only through agent tools, and files land in a hidden cache → "Where did my file go?" | The user never sees the result → F4 sync the visible documents from Settings → files appear where expected | Must | Reuse the relay, add one local side |
| P5 One label, two switches → "Is sync on?" | The toolbar changed something else → F5 one setting for each account and workspace → both places agree | Must | Remove the wrong binding |

### Stories and acceptance criteria

Each row states its Verifiable Completion Condition: end state, check and what must not change. `Met` names the evidence. `Open` has none yet.

| ID · feature | Given / when / then | Check and constraint | State |
|---|---|---|---|
| V1 · F2 | Given changes on both sides, when a person previews and then syncs, then the actions match | Shared plan test passes. Preview writes no file and no history | Met, E1 |
| V2 · F1 | Given a second device that never synced a file, when both copies differ, then both stay | Two-device test passes. Neither copy changes | Met, E1 |
| V3 · F1 | Given a reported conflict, when sync runs again, then it is still a conflict until someone picks a side | Repeated-run test passes with three attempts | Met, E1 |
| V4 · F1, F3 | Given two computers and any supported service, when each edits a different file, then both edits reach both | One scenario passes on all four simulated services | Met, E2 |
| V5 · F1 | Given a file changed after it was listed, when sync writes, then the service refuses it | Stale-write test passes on all four simulated services | Met, E2 |
| V6 · F1 | Given files missing on one side, when two-way sync runs, then nothing is deleted. One-way deletion is opt-in, covers only unchanged synced copies and stops above 25 files | Deletion tests pass. Incomplete listings delete nothing | Met, E1, E2 |
| V7 · F3 | Given a restart or a second process, when sync runs, then history is kept and no queued transfer is taken twice | History store tests pass over 3,000 random calls and three processes | Met, E3 |
| V8 · F3 | Given links or parent paths in a folder, when sync reads or writes, then it stays inside that folder | Folder boundary tests pass. Outside files are unchanged | Met, E2 |
| V9 · F3 | Given an unsupported service, or production without host approval, when sync starts, then it is refused before any request | Registry and policy tests pass with zero calls | Met, E1 |
| V10 · F3 | Given a provider error containing secrets, when it is shown or stored, then the secrets are absent | Redaction test passes for results and history | Met, E1 |
| V11 · F5 | Given the toolbar and Settings, when either changes storage sync, then both show it and the local document refresh is unchanged. A new account starts off | Interface test and a local browser check pass | Met, E4, E5 |
| V12 · F4 | Given a connected drive, when a person syncs from Settings, then visible documents are copied both ways and double edits are kept | Workspace sync test passes against a simulated drive | Met, E4 |
| V13 · F3 | Given the engine's eight earlier property tests, when they run on the shared version, then all pass | Equivalence run before the duplicate was removed | Met, E6 |
| V14 · F3 | Given no connection, when transfers are queued, then they replay in order with at most three attempts for each run and failures are kept | Queue tests pass | Met, E1, E3 |
| V15 · F5 | Given an edited document, when typing settles, then autosave runs once for the loaded document only | Autosave rule tests pass | Met, E1, E4 |
| V16 · F4 | Given a real account on each hosted drive, when V4 and V5 run, then results match the simulation | Recorded run with a test folder. No other folder changes | Open |
| V17 · F3 | Given a real code host branch and a deployed object store with a cost cap, when one file is written and read back, then bytes match and spend stays $0 | Recorded run plus a meter reading | Open |
| V18 · F3 | Given the merged shared version, when each consumer pins it, then that consumer's required checks pass | Protected check on each exact head | Open |
| V19 · F2, F3, F4 | Given someone new, when they follow the guide or Settings, then they preview and sync unaided within ten minutes | Two of three timed trials on a clean machine | Open |

### Success metrics and limits

| Metric | Baseline | Target |
|---|---|---|
| Files lost in the two fault cases | 1 in each, reproduced on the former engine (E8) | 0, held by V2 and V3 |
| Products able to run the engine | 1 | 3, measured by merged pins (V18) |
| Time to value, steps | Unmeasured estimate: 5 | ≤5 |
| Time to value, elapsed | Unmeasured estimate: 10 minutes | ≤10 minutes (V19) |
| Token cost | $0, no model is called | $0 |
| Monthly cost | Unknown for live services | $0, enforced by the host |
| Local / delivered readiness | `dev-proven` / `undocumented` | `runtime-ready` / separate decision |

**Limits people will notice:** 10 MiB and 30 seconds for each file, 30 seconds to list one side, 10,000 files or queued transfers. Oversized files are named and the rest continue. Whole files are compared, so two edits to one file are kept as a conflict and not merged.

**Won't (this increment):** merging text inside a file, background scheduling, resumable large files, syncing native online documents, other storage services, deletion in two-way sync and sharing permissions between people. **Should, later:** choosing a conflict winner from Settings. **Could, later:** version history across services.

## TAD — reference implementation

### Component inventory and traceability

"Candidate" means the uncommitted lane content identified in [Grounding](#grounding--reference-implementation).

| ID | Component and owner | Origin | Serves | Decision | Local / delivered |
|---|---|---|---|---|---|
| T1 | Engine, plan, conflict rule, filters, queue, registry · Gateway `transfer/file-sync/` | Moved from Graph, then extended | V1–V3, V6, V9, V10, V13, V14 | ADR-1, ADR-2, ADR-3 | `runtime-ready` / `undocumented` |
| T2 | Google Drive and OneDrive adapters, token refresh, request limits · Gateway `connectors/file-storage/` | Moved from Graph's storage Worker | V4, V5, V16 | ADR-1, ADR-4 | `dev-proven` / `undocumented` |
| T3 | Drive bridge, GitHub and Cloudflare R2 providers · Gateway `connectors/file-storage/` | New | V4, V5, V16, V17 | ADR-4 | `dev-proven` / `undocumented` |
| T4 | Local folder provider for Node · Gateway `transfer/file-sync-folder.mjs` | New | V4, V8 | ADR-1 | `runtime-ready` / `undocumented` |
| T5 | History and queue in SQLite · Agentic Database `src/file-sync-store.mjs` | New, follows the existing message store | V7, V14 | ADR-5 | `runtime-ready` / `undocumented` |
| T6 | Account-scoped settings and the autosave rule · Gateway `transfer/sync-settings.mjs` | Moved from Graph | V11, V15 | ADR-6 | `runtime-ready` / `undocumented` |
| T7 | Source Files provider, connected storage row, one toolbar switch · Graph patch | New local side, corrected switch | V11, V12, V16 | ADR-6, ADR-7 | `dev-proven` / `undocumented` |

V18 and V19 judge the assembled product, so they cap the record at `dev-proven` and not the single component. Graph keeps its browser history store and its loopback relay. The patch removes Graph's former engine, adapters and eight duplicate property tests.

### Interfaces

| Interface | Contract | Errors |
|---|---|---|
| `FileSyncProvider` | `list`, `stat`, `read`, `write`, `delete`. Writes name the version they replace. `directories: false` for stores without folders | `conflict`, `timeout`, `limit-exceeded`, `unsupported-entry`, `runtime-forbidden`, `failed` |
| `FileSyncEngine` | `preview`, `push`, `pull`, `previewReconcile`, `reconcile`, `drainOutbox` | One result for each file. One failure does not stop the rest |
| `FileSyncLedgerStore`, `FileSyncOutboxStore` | Last agreed version of each side. Ordered queue with leased claims | The store refuses foreign, newer or damaged files unchanged |
| `createSyncSettings`, `shouldAutosave` | Setting keys joined to user and workspace. Pure rule, no timer | Unavailable storage falls back to the signed-out default |
| `allowRemote` | Host decision for each remote and runtime. Default: outside production, external storage only | Refused before any request |

### Supported services

| Service | Compared by | Protects a concurrent change with | Deletion | Limit |
|---|---|---|---|---|
| Google Drive | SHA-256 | Entity tag on update | Trash | Native documents and shortcuts are reported, not copied |
| OneDrive | QuickXor | Entity tag on update | Recycle bin | Remote items and packages are reported, not copied |
| GitHub | Git blob ID | Blob ID in each write | One commit | One commit for each file. Branch protection still applies |
| Cloudflare R2 | SHA-256 stored with the object | Conditional write | Permanent | No conditional delete, so a small gap remains between check and delete |

### Flows

No feature calls a model, so harness flows do not apply. No external agent route is added. The engine is a library, and its existing agent entry stays with Graph.

| Feature | Journey | Workflow | Data flow | Topology | Harness |
|---|---|---|---|---|---|
| F1, F2 | JRN-1 | WFL-1 | DAT-1 | TOP-1 | Not applicable, no model |
| F3 | Developer setup, covered by the guide | WFL-1 | DAT-1 | TOP-1 | Not applicable, no model |
| F4, F5 | JRN-1 | WFL-1 | DAT-1 | TOP-1 | Not applicable, no model |

**JRN-1 · User journey.** A person sees the effect before anything changes.

```mermaid
flowchart LR
  choose["Choose storage and folder"]
  choose -->|Preview| see["See copies and conflicts"]
  see -->|Agree| sync["Sync both ways"]
  see -->|Disagree| stop["Nothing changed"]
  sync -->|Finished| result["Counts and kept files"]
```

**WFL-1 · Decision for each file.** Preview and sync use this same rule.

```mermaid
flowchart TB
  file["One file"]
  file -->|Same content| same["Nothing to do"]
  file -->|On one side only| seen{"Synced before?"}
  file -->|Different content| base{"Who changed it since the last sync?"}
  seen -->|No| copy["Copy it across"]
  seen -->|Yes| keep["Keep it and report"]
  base -->|One side| copy
  base -->|Both, or unknown| keep
```

**DAT-1 · Data flow.** File contents pass through memory. History holds names, sizes and hashes only.

```mermaid
flowchart LR
  local["Local files"]
  local -->|Hashes| engine["Sync engine"]
  remote["Chosen storage"]
  remote -->|Listing| engine
  engine -->|Checked bytes| local
  engine -->|Versioned write| remote
  engine -->|Agreed versions| history["History and queue"]
```

**TOP-1 · Topology.** Credentials stay on the host side.

```mermaid
flowchart TB
  subgraph device["Device"]
    browser["Graph in a browser"]
    node["Node host"]
    store["SQLite or IndexedDB history"]
  end
  subgraph host["Credential holder"]
    worker["Graph storage Worker"]
  end
  subgraph services["Chosen services"]
    drives["Google Drive and OneDrive"]
    forge["GitHub"]
    bucket["Cloudflare R2"]
  end
  browser -->|Signed-in relay| worker
  worker -->|Bounded request| drives
  node -->|Host token| drives
  node -->|Host token| forge
  worker -->|Capped binding| bucket
  browser -->|Read and write| store
  node -->|Read and write| store
```

The Worker-to-R2 edge is available to hosts. No current host uses it, and the GitHub provider has no adopted consumer either.

| ID | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | yes | 5 | 4 | 0 | 1 |
| WFL-1 | User workflow | flowchart TB | local SVG | yes | 6 | 7 | 0 | 1 |
| DAT-1 | Data flow | flowchart LR | local SVG | yes | 4 | 5 | 0 | 1 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | yes | 7 | 7 | 3 | 1 |

### Quality attributes

| Attribute | Scenario → design | Validation |
|---|---|---|
| Safety | A stale or unknown version → refuse, keep both | V2, V3, V5 |
| Security | A link, traversal, secret or foreign host → refuse or redact | V8–V10, adapter tests in E1 |
| Privacy | Someone reads the history file → names and hashes are visible, contents and credentials are absent. The file is readable only by its user | V7, V10 |
| Several users | Two accounts share a browser → separate settings. Membership and folder access stay with the host and the service | V11. Cross-account service access is unproven (V16) |
| Offline | No connection → local work continues and transfers queue | V14 |
| Recovery | A crash during a local write → the old file remains, because replacement is one step | V8. A crash was not injected |
| Cost | A billable call → the host passes a capped binding | V17 open |
| Reach | Phone or browser → works through the host's interface. No native app needed | Desktop width checked only |

### Deploy Boundary Register

| Boundary | From → to lane | Evidence required | Instruction | Recovery | State |
|---|---|---|---|---|---|
| Gateway source | Authoring → mirror | Review and green required checks on the exact head | none | Protected revert | `closed` |
| Database and Graph adoption | Mirror → mirror | Merged Gateway revision, moved pin, consumer checks (V18) | none | Restore the previous pin | `closed` |
| Graph delivery | Mirror → delivery | V16, release approval and a recovery target | none | Previous verified release | `closed` |
| Service accounts | Authoring → delivery | Owner consent, test folder, cost evidence | none | Revoke access. Local files stay | `closed` |

## ADR — reference implementation

The operator accepted all seven decisions on 2027-01-02. Status: `Accepted`. Acceptance settles the design choices; it does not approve a merge, deployment or account connection, and raises no readiness rung.

| ID | Context → decision | Alternatives and why not | Consequences and recovery |
|---|---|---|---|
| ADR-1 | One product owned a reusable engine → Gateway owns it and products keep only their local side | Leave it in Graph: others copy its faults. Adopt an outside open-source sync tool: the operator excluded external sync dependencies, and it would not run in a browser or Worker without a new host. New package: another owner and release to maintain | One fix reaches every pin. Consumers must move pins in order. Recovery: restore the previous pin |
| ADR-2 | History was missing or advanced on conflict → overwrite only a copy that matches the last agreed version | Newest wins: clocks differ and work is lost. Always ask: blocks unattended runs | More conflicts on a first sync. Explicit `take-source` resolves them |
| ADR-3 | Absence can mean deletion, a failed listing or a new device → two-way sync never deletes, one-way deletion is opt-in and capped | Propagate deletions: one bad listing could empty a folder | Deleted files reappear as reports. A person removes the other copy |
| ADR-4 | The operator named the allowed services → exactly four backends, others refused | Open plugin list: unreviewed data paths and costs | A fifth service needs a new decision, adapter and tests |
| ADR-5 | History must outlive a process → Agentic Database stores it, because it already owns local private records | Put SQLite in Gateway: a second persistence owner. Plain JSON: weak with several processes | Node hosts use two packages. Browsers keep their own store |
| ADR-6 | The toolbar changed the local document refresh → it now changes the same account setting as Settings | Rename the toolbar label only: still two controls for one idea | The refresh is controlled in Settings alone. People used to the old effect will notice |
| ADR-7 | Browsers must not hold drive credentials → keep Graph's signed relay | Call services directly from the browser: exposes tokens | The relay remains local and development only until a release decision |

### Cost comparison, next 12 months

| Dimension | Chosen: library in existing hosts | Open-source tool, self-hosted | Open-source tool, managed host |
|---|---|---|---|
| Infrastructure | $0 added | Unknown, one host to run | Unknown, needs a quote |
| Transfer and service meters | Unknown for live accounts, capped at $0 by the host | Same services, same unknown | Same services, same unknown |
| Tokens | $0 | $0 | $0 |
| Operating effort | Low: pins and tests | Medium: updates, secrets, uptime | Low to medium |
| Supplier risk | Low: owned source | Low to medium | Medium |

No quote was collected, so this table supports the choice on dependency and effort, not on a measured saving.

## MVP — reference implementation

**Projects:** F1–F5 · T1–T7 · ADR-1–ADR-7 at `portable-capability-gateway-file-sync@0.1.0`.

| Feature | Criteria met / total | Evidence | Local rung | Delivered rung |
|---|---|---|---|---|
| F1 Nothing unseen is overwritten | 5 / 5 | E1, E2 | `runtime-ready` | `undocumented` |
| F2 Preview | 1 / 2, V19 open | E1 | `dev-proven` | `undocumented` |
| F3 Shared parts | 7 / 10, V17, V18 and V19 open | E1–E3, E6 | `dev-proven` | `undocumented` |
| F4 Connected drives in Settings | 1 / 3, V16 and V19 open | E4 | `dev-proven` | `undocumented` |
| F5 One clear switch | 2 / 2 | E1, E4, E5 | `runtime-ready` | `undocumented` |

### Demo skeleton

Five beats, 90 seconds each. Planned, not yet timed.

| Feature | Hook 10 s | Probe 15 s | Reveal 25 s | Sync action 30 s | Close 10 s |
|---|---|---|---|---|---|
| F1 | Two devices, one file name | Edit both copies | Both versions survive (V2) | Sync three more times | Still both |
| F2 | "What will happen?" | Press Preview | Counts, no changes (V1) | Press Sync | Counts match |
| F3 | A second product needs sync | Open the guide | A folder syncs (V4) | Restart, then edit | The edit crosses (V7) |
| F4 | A file sits in a drive | Open Settings | It appears in Source Files (V12) | Edit and sync back | The drive has the edit |
| F5 | "Is sync on?" | Use the toolbar | Settings agrees (V11) | Switch account | It starts off |

**Domain object:** one file with its last agreed version. No independent maturity assessment has run, so no level is claimed. Blocking component: T2 and T3 against live services.

### Roadmap

No buyer demand is proven, so order follows risk of loss first, then reuse of finished work. This is the only roadmap for this record. It has no entry in the shared feature register yet. Each phase has a $0 ceiling and a cap of 40,000 authoring tokens. Times are active minutes and a maximum. Waiting for review has no estimate.

| Phase and outcome | Pain | Reuse / new work · owner | Prerequisite → exit | Bounds | Stop, recovery, next |
|---|---|---|---|---|---|
| R1 Gateway source merged | P1–P3 | Finished candidate · Integration Engineering | Review → green required checks | 30 / 60 min, 0 new modules | Fix at the source. Revert the merge |
| R2 Database history merged | P3 | Finished candidate · Database owner | R1 pin → V18 for Database | 20 / 40 min | Keep the old pin |
| R3 Graph adopts and drops its copies | P4, P5 | Tested patch · Graph owner | R1 pin and a free Graph write scope → V18 for Graph | 60 / 120 min | Keep the old pin. Recheck when the blocking pull request closes |
| R4 Real drive round trip | P1, P4 | Same scenario, test folder · Integration Engineering | R3 and owner consent → V16 | 45 / 90 min | Stop on any unexpected loss. Revoke access |
| R5 Live code host and object store | P3 | Existing providers and cost gate · Integration Engineering | R1, a cap and authority → V17. Keep the local object-store probe as a repeatable test | 45 / 90 min | Stop at unknown cost |
| R6 Timed first use | P2 | Guide and Settings · Product owner | R3 → V19 | 60 / 120 min | Fewer than two of three: fix the wording once and repeat |
| R7 Replace the remaining outside service in live co-editing | P3 | Graph's existing Durable Object room · Graph owner | Operator decision → its own record | Not estimated | Out of scope here |

## GTM

**Segment:** people already using the workspace on two or more devices. **Entry:** Settings, inside a product they have. No new channel is needed.

| Rank | Path to a first dollar | Segment exists now | Mechanism | Demand | Collected |
|---|---|---|---|---|---|
| 1 | Assisted setup for a small team's shared folder | Unknown | Not proven | Not validated | None |
| 2 | Sync included in a paid workspace plan | Unknown | Not proven | Not validated | None |

Rank 1 comes first because it needs no billing feature. Price, market size and willingness to pay are unknown, and pricing is deferred until H1 has a result.

**H1, to register before any trial:** people with two devices will finish a preview and sync unaided and use it again within seven days. Pass: at least two of three finish in ten minutes, and at least one returns. Otherwise change the wording once and repeat. If that also fails, stop expanding and keep the library for internal use. Ask separately what they would pay. The result feeds revision `0.2.0`.

## Coverage and continuity

**Join:** `portable-capability-gateway-file-sync@0.1.0` · **As of:** 2027-01-02 · **Owner:** Integration Engineering

| ID | Decision | Source section | Evidence or gap | Owner | Next check or trigger |
|---|---|---|---|---|---|
| C01 | covered | PRD, users and pain | Problem evidence from the audit. Demand unknown | Product | H1 |
| C02 | deferred | GTM | No market research. Depends on H1 | Product | H1 passes |
| C03 | covered | ADR-1, cost comparison | Alternatives compared. No quote | Integration Engineering | A new service request |
| C04 | covered | PRD, V1–V19 | Mobile use and accessibility not tested | Product | R6 |
| C05 | covered | TAD | Owners and flows mapped | Integration Engineering | Pin drift |
| C06 | covered | Quality attributes | Live services and crash recovery unproven. AI does not apply | Integration Engineering | V16, V17 |
| C07 | covered | ADR-1–ADR-7 | Accepted by the operator, 2027-01-02 | Integration Engineering | A new service request or a failed live trial |
| C08 | covered | MVP | 15 of 19 criteria met | Integration Engineering | V16–V19 |
| C09 | deferred | GTM | No trial yet. Depends on R3 | Product | R6 |
| C10 | deferred | Roadmap | No support process. Depends on a release | Operations | Before delivery |
| C11 | deferred | GTM | Service terms and data duties not reviewed | Legal reviewer | Before real user data |
| C12 | deferred | Cost comparison | No price, volume or meter data | Finance | H1 and V17 |
| C13 | not-applicable | Context | No funding decision. Reviewer: Integration Engineering | Finance | A funding request |
| C14 | covered | Deploy Boundary Register | All boundaries closed | Release Engineering | R1 |
| C15 | not-applicable | Context | No audience projection requested. Reviewer: Integration Engineering | Product | An audience request |
| C16 | covered | H1, roadmap | Threshold set, no observation | Product | H1 result |

**Coverage:** 16/16 dispositioned. 9/14 applicable covered, 5 deferred, 2 not applicable. Coverage describes this document and raises no readiness rung.

## Grounding — reference implementation

| Input | Revision or observation | Use and limit |
|---|---|---|
| Gateway | Base `c6782da1d007a848a30c2e9c3a54c8404ffd3baa`, lane `shared-file-sync`. Module digest `e68b789ec6aad29756bdfb62d69bb77d559f4a8839ea08ea38e150aac4117d6c` | SHA-256 over the sorted SHA-256 list of `transfer/file-sync*`, `transfer/sync-settings.*` and `connectors/file-storage/`. Replace with the merged revision |
| Agentic Database | Base `e9a9d8fa903ba8685855b7e9a4705923cf49300b`, lane `file-sync-store`, uncommitted. `src/file-sync-store.mjs` SHA-256 `79e6347939dfcd8ae1b5483aca47fe82e03b0c41b405e27d24119c044d3805bd` | Tested with a linked Gateway candidate. Its package pin has not moved |
| Graph | Base `ca26523e3a9009caf38441543174d1de8d748e72`. Patch SHA-256 `53f007284a9fad77e29e99bc681a31846c1218fa958e830c54f453d9f6b3734b` | Built in a scratch copy because another lane holds `canvas/src` ([pull request 2618](https://github.com/huijoohwee/agentic-graph/pull/2618)). Not in a registered lane yet |
| Graph storage record | `PLAN-AGENTIC-GRAPH-STORAGE-SYNC-PRD-TAD-ADR-MVP-GTM@5.1.0` | Keeps ownership of Graph's stores and Git authority. This record owns only the shared parts |
| Agentic Data | `ea40a4c`, table export of 2027-01-01 | No adoption. Git and checksums already deliver exact files. One table of 26,967,083 bytes exceeds the limit |
| Other repositories | Agentic Base, Sheets, Commerce, GameXR and Trading, source read on 2027-01-01 | Each keeps records with its own conflict check. Adopt only for cloud backup of files |

**Dependency order:** Gateway → Agentic Database → Graph. At run time a host joins Gateway's engine to a store, so there is no package cycle: Database uses Gateway only in tests.

## Evidence — reference implementation

All checks ran on the authoring surface with Node 22.23.0 on 2027-01-01 and 2027-01-02. The judge is the named test process. No independent reviewer, protected run or deployment is claimed.

| ID | Named check | Result and limitation |
|---|---|---|
| E1 | Gateway `npm test`, including `test/file-sync.test.mjs` and `test/file-storage.test.mjs` | 811 of 811 pass |
| E2 | `node --test test/file-sync-providers.test.mjs` | 12 of 12 pass, within E1. All four services are simulated |
| E3 | Agentic Database `node --test` over its integration files, including `test/file-sync-store.test.mjs` | 53 of 53 pass. `npm run check` refuses the linked Gateway copy until the pin moves |
| E4 | Graph `npm run storage:relay:test`, `tsc -b --noEmit`, and the `sourceFiles.connectedStorage` unit cases, run on the patch | 123 of 123 pass, no type errors, both cases pass. The wider unit run fails 89 tests with or without the patch in that scratch copy. `npm run ci:affected` has not run |
| E5 | Local browser, Graph Settings and toolbar | The row appears and both switches agree in both directions. Signed-in use was not checked |
| E6 | Graph property tests 49–56 on the shared engine | 8 of 8 pass before removal. Not repeatable from the patch, because the duplicate tests are removed |
| E7 | One-off probe: the Agentic Data export through the local R2 runtime with SQLite history, and a read-only pull from GitHub's public API | Six files crossed to a second folder, one oversized file was named, stale and create-only writes were refused, and the GitHub copy matched byte for byte. The script was not kept, so this supports no rung |
| E8 | One-off reproduction on Graph `ca26523e3` with its own test harness | First sync: `transferred`, and the other copy was replaced. After a conflict, the second run: `transferred`, and the other copy was replaced. The same cases are now V2 and V3 |

## Execution planning record — reference implementation

### 2027-01-02

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-file-sync@0.1.0` | C: Gateway lane `file-sync`, E1, E2 · I: make the safe engine available to consumers · D: integrate the reviewed Gateway candidate | R: Integration Engineering · A: owner merges the Gateway candidate · O: one protected revision exports the shared parts · check: Gateway required checks on the exact head | 2027-01-02 |
| `portable-capability-gateway-file-sync@0.1.0` | C: Database lane `file-sync-store`, E3 · I: keep history between runs · D: pin the merged Gateway revision and integrate the store | R: Database owner · A: owner merges the history store · O: Database exports the store at a protected revision · check: V18 for Database | 2027-01-02 |
| `portable-capability-gateway-file-sync@0.1.0` | C: Graph patch, E4, E5 · I: remove duplicate sync code and fix the switch · D: apply the patch in a registered lane and move both package pins | R: Graph owner · A: owner adopts the shared parts · O: Graph runs without its former copies · check: V18 for Graph | 2027-01-02 |
| `portable-capability-gateway-file-sync@0.1.0` | C: V16 open, services simulated · I: learn whether real drives behave the same · D: run the two-device scenario in one consented test folder | R: Integration Engineering · A: engineer records a real round trip · O: a dated result for each drive · check: V16 | 2027-01-02 |

## Findings, readiness and cost

| Finding type | Severity | Rule anchor | Artifact | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| `unimplemented-guideline` | major | PAG-037 | V19 | "Unmeasured estimate" | Run R6 on a clean machine |
| `unimplemented-guideline` | major | PAG-094 | V16, V17 | "Open" | Run R4 and R5 with owner consent |
| `unimplemented-guideline` | major | PAG-095 | E1–E6 | "No independent reviewer" | Review the exact candidate at R1–R3 |
| `unimplemented-guideline` | major | PAG-027 | T1–T7 | "uncommitted" | Merge in the stated order and replace digests with revisions |
| `stale-evidence` | major | PAG-094 | E6, E7 | "Not repeatable", "was not kept" | Keep the object-store probe as a test at R5. V13 is closed history |
| `monetization-demand-unvalidated` | major | PAG-066 | GTM | "Not validated" | Register and run H1 |

Every other finding type has a count of zero by author review. That review is not an independent verdict. There are no blockers: no rung above `dev-proven` is claimed for the record.

**Readiness:** local `dev-proven`, because 15 of 19 criteria have evidence. Delivered `undocumented`. **Cost:** $0 provider spend for the checks above. Authoring tokens, labor and electricity were not metered. **Successor:** revision `0.2.0` opens when R1 merges or V16 has a result.
