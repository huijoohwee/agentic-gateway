---
title: "Capability gateway and portable skills — reference implementation: GitHub MCP interoperability"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.1.0"
revision: "0.1.0"
prd_revision: "0.1.0"
tad_revision: "0.1.0"
adr_revision: "0.1.0"
mvp_revision: "0.1.0"
gtm_revision: "0.1.0"
date: "2027-01-01"
updated_date: "2027-01-01"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-github-mcp"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "implemented-verified"
demand_status: "unvalidated"
runtime_readiness_policy: "fail-closed"
lane: "github-prd-update"
universal_scope: false
worktree_id: "device-0232231d4a19--github-prd-update"
agent_id: "integration-engineer"
load_policy: "on-demand"
guideline_revision: "3.6.0"
source_docs:
  - "gateway://references/entry/guideline%2Fprd-tad-adr-mvp-gtm"
  - "agentic-gateway@4c0987acd7e43f7dd8bc5d37dd83fde927aa9372:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
  - "agentic-gateway@4c0987acd7e43f7dd8bc5d37dd83fde927aa9372:docs/github-mcp.md"
  - "agentic-gateway@4c0987acd7e43f7dd8bc5d37dd83fde927aa9372:connectors/github-mcp.mjs"
  - "agentic-gateway@4c0987acd7e43f7dd8bc5d37dd83fde927aa9372:connectors/profiles/github-mcp.json"
  - "agentic-gateway@4c0987acd7e43f7dd8bc5d37dd83fde927aa9372:mcp/tools.mjs"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Capability gateway and portable skills — reference implementation: GitHub MCP interoperability

`portable-capability-gateway-github-mcp@0.1.0` joins PRD, TAD, ADR, MVP and GTM. It
extends `portable-capability-gateway@1.4.3` under its discovery and channel
boundaries. Integration Engineering owns this record.

## Implementation status

An operator requested an audit, recommendations and this document update
(2027-01-01). The audit found a mature device-local GitHub MCP connector whose
only gap was the **live call surface** and the **profile story**. The operator then
requested the recommendations be implemented and end-to-end tested.

**Implemented in PR #290 (merged `4c0987ac`).** All five recommendations landed:

- **R1 — live read-only call.** `gateway.github_mcp.call_readonly` (Tier 2) invokes
  one read-only GitHub MCP tool through `createGitHubMcpClient` under a host `$0`
  reservation. Unconfigured hosts get `GITHUB_MCP_NOT_CONFIGURED`; `execute` and
  Copilot toolsets stay blocked; an upstream `isError` maps to
  `GITHUB_MCP_UPSTREAM_ERROR`.
- **R2 — hosted route.** GitHub's remote MCP server was confirmed at
  `https://api.githubcopilot.com/mcp/`; `vcs/github-mcp` now declares a
  `hosted-mcp` route alongside `stdio` and `gh-token` in both
  `connectors/profiles.json` and `connectors/profiles/github-mcp.json` with a
  recomputed `schemaDigest`.
- **R3 — guide.** `docs/github-mcp.md` now states the route inventory, the
  CLI-vs-MCP-tool decision and the GitHub Enterprise quick start.
- **R4 — neutrality.** `agentic-skills` stayed unchanged; the catalog diff is empty
  and the suite remains green.
- **R5 — protocol pin.** `2025-11-25` was verified against the installed
  `github-mcp-server` v2.3.0, and the e2e `get_me` probe became toolset-aware
  (skipped, not failed, when `context` is not selected).

**Verified 2027-01-01.** Full suite 777/777; live e2e green (27 tools, 0 write,
login `huijoohwee`, 2 file chunks); Integration Gate + protected push green before
merge. The hosted remote surface remains **undocumented for delivery**: a live read
against `api.githubcopilot.com/mcp/` requires an OAuth/PAT credential wired to the
`gh-token`/`hosted` route and is the recommended next step.

## Context and authority

**0:** An operator asked how the capability gateway and portable skills integrate
with GitHub's official MCP server. The audit (2027-01-01) found a nearly complete
device-local connector and two concrete gaps: no live MCP read on the Gateway
surface and no hosted-route option in the profile. Demand, frequency and
willingness to pay are `unvalidated`.

**1:** An agent in a Gateway MCP session can inspect GitHub offline
(`gateway.github_mcp.describe`), invoke one read-only GitHub read under a `$0`
reservation (`gateway.github_mcp.call_readonly`), and discover the device or hosted
route from the `vcs/github-mcp` profile. Writes and Copilot toolsets stay refused.
Acceptance is V1–V8 below with zero provider spend.

**Ranked next outcome:** Close the live-call parity gap (R1) — done. Riskiest
remaining uncertainty: whether a live read against GitHub's hosted MCP server can
be proven `$0`. Cheapest sufficient method: wire a read-only PAT/OAuth flow to the
hosted route and record one attributed result in the next lane.

**Authority:** This record authorises the described implementation lanes and the
source publication already completed. It does not authorise a credential change, a
live hosted-server call, an account write, a deployment or consumer adoption.

**Bounds for the build lane:** one document update; every file below 600 lines and
every chunk below 500,000 bytes; zero new runtime dependencies; `$0` provider
spend; on-demand loading.

## PRD

### Users and pain

The agent or host integrate wants a sourced GitHub read (file, issue, PR, user)
from an admitted session. An operator wants to know which GitHub reads are
available on device, via `gh` token or via a trusted hosted route, and that no
write or Copilot-costing toolset is reachable. Today they can only call GitHub
from the standalone CLI.

| Pain | Feature | Hook → break → fix → close | Priority and owner |
|---|---|---|---|
| PAIN1 The MCP surface can describe but not read GitHub | F1 Live read-only call | Agent asks a GitHub question → only `describe` answers → add `gateway.github_mcp.call_readonly` under the existing `$0` client → one attributed read or a typed refusal | Must, Gateway |
| PAIN2 Operators cannot tell which host path GitHub reads use | F2 Route inventory | Inspect the profile → only stdio/gh-token declared → confirm the hosted server and add a `hosted-mcp` route → discovery shows all three routes with prerequisites | Must, Gateway discovery |
| PAIN3 Guidance omits live paths | F3 Guide | Read the guide → config/CLI only → add route inventory, CLI-vs-MCP-tool and Enterprise quick start → a reader picks the right path | Must, Gateway docs |
| PAIN4 Portable skills could drift into host specifics | F4 Neutrality | Refresh skills → GitHub-specific text appears → keep the catalog neutral and verify no-change → zero catalog edits stay green | Must (no-change), Skills |
| PAIN5 Protocol drift breaks reads silently | F5 Protocol pin | Upgrade the server → tools/list errors → verify the pin against the installed binary and make e2e toolset-aware → a focused check passes | Should, Gateway runtime |

### Roles and journey

| Role | Needs | Record covers |
|---|---|---|
| Agent / host integrator | One read-only GitHub read from an MCP session with a reason on refusal | F1, V3, V4 |
| Operator | Route inventory and no-write guarantees | F2, V1, V7 |
| Docs reader | Pick CLI vs MCP surface and configure Enterprise | F3, V2 |
| Skills maintainer | A stable, neutral catalog | F4, V5 |

### Stories and acceptance criteria

| VCC | Given / when / then | Verification and gate |
|---|---|---|
| V1 | Given the merged profile, when discovery runs under loaded host facts, then `vcs/github-mcp` lists `stdio`, `gh-token` and `hosted-mcp` routes with correct availability | `test/provider-connectors.test.mjs`, `test/mcp-server.test.mjs` |
| V2 | Given the guide, when a reader needs a live GitHub read, then the route table and CLI-vs-MCP-tool section pick the correct path | `docs/github-mcp.md` review |
| V3 | Given a configured host grant, when `gateway.github_mcp.call_readonly` runs, then one read-only `tools/call` returns attributed content with no token in output | `test/github-mcp.test.mjs` (fixture client) |
| V4 | Given no binding or a write/Copilot tool, when the tool is invoked, then `GITHUB_MCP_NOT_CONFIGURED`, `TIER3_TOOL_BLOCKED` or Copilot `MCP_COPILOT_TOOLSET_UNAPPROVED` is returned | `test/github-mcp.test.mjs`, tool registry |
| V5 | Given the installed server, when e2e runs with `--use-gh-token`, then it lists tools, performs zero writes and reports identity; with a narrowed toolset it skips (not fails) `get_me` | `tools/github-mcp-run.mjs` live e2e |
| V6 | Given an upstream error result, when it crosses the surface, then it is typed `GITHUB_MCP_UPSTREAM_ERROR` without echoing the raw body | `test/github-mcp.test.mjs` |
| V7 | Given the repo suite, when it runs at the merged head, then it passes with no new runtime dependency or profile drift | `npm test` at `4c0987ac` |
| V8 | Given the Skills catalog, when `npm run check` and `npm test` run, then they stay green with a zero catalog diff | Skills neutral no-change |

### Success metrics and limits

| Measure | Baseline | Target and observation |
|---|---|---|
| MCP surface GitHub reads | `describe` only | `describe` + `call_readonly` live, `$0` |
| Profile routes | 2 (`stdio`, `gh-token`) | 3 (`stdio`, `gh-token`, `hosted-mcp`) |
| Writes | blocked | remain blocked (`readOnly` default) |
| Copilot toolsets | blocked | remain blocked |
| Provider spend | $0 | $0, no paid plans or overages |
| Protocol drift | unverified | pin `2025-11-25` verified against installed v2.3.0 |
| Time to value | CLI-only | ≤2 actions to call a read from an MCP session |

Won't (this increment): write tools on the public surface, Copilot toolset
enablement, a second GitHub client, live PR creation through Gateway MCP,
GitHub-hosted actions integration and any paid/enterprise plan.

## TAD — reference implementation

### Component inventory and traceability

| ID and existing owner | Feature | Criteria | Decision | Evidence |
|---|---|---|---|---|
| T1 `connectors/github-mcp.mjs` (544 lines) | F1, F5 | V3, V5, V6 | ADR-1 | E1, E5 |
| T2 `connectors/profiles/github-mcp.json`, `connectors/profiles.json` | F2 | V1 | ADR-2 | E1 |
| T3 `mcp/tools.mjs` (`gateway.github_mcp.describe` Tier 1, `gateway.github_mcp.call_readonly` Tier 2), `mcp/profiles.mjs` | F1 | V3, V4, V6 | ADR-3 | E2, E3 |
| T4 `tools/github-mcp-run.mjs` | F1, F5 | V5 | ADR-1 | E4, E5 |
| T5 `docs/github-mcp.md` | F3 | V2 | ADR-4 | E6 |
| T6 `agentic-skills` catalog | F4 | V8 | ADR-5 | E7 |

### T1 · Guarded local stdio connector

The connector pins protocol `2025-11-25`, the Homebrew binary
`github-mcp-server` (MIT), token env `GITHUB_PERSONAL_ACCESS_TOKEN`, and a
`480,000` byte payload cap. It declares 23 toolsets, a 5-toolset safe default
(`context, issues, pull_requests, repos, users`) and refuses the three paid-risk
Copilot toolsets unless explicitly opted in under a host-verified `$0` cap.

`createGitHubMcpClient(binding, options)` requires a host `reserve()` grant with
`freeTier: true`, `providerHardCapUsd: 0`, `reservedCalls: 1`, `expiresAt` and a
token; `writeApproved: true` only when `readOnly: false`. The child process
receives only `PATH`, the token variable and optional `GITHUB_HOST`; spawn uses
`shell: false`; payloads are bounded; deadlines are `min(timeoutMs,
grantRemainingMs)`; the child is always terminated. Allowed methods:
`initialize`, `tools/list`, `tools/call`. No retries, no shell interpolation, no
arbitrary environment forwarding.

### T2 · Profile and routes

`vcs/github-mcp` is one of 15 profiles in `connectors/profiles.json` (also shipped
standalone as `connectors/profiles/github-mcp.json`). `operation: read`, `mode:
read`, with `features` `stdio-launcher`, `read-only-default`, `toolset-scoping`,
`zero-cost-reservation`, `homebrew-binary`, `hosted-read`. Routes and requirements:

| Route | Requirements | Availability under matching facts |
|---|---|---|
| `stdio` | `github-mcp-server-binary`, `github-pat-env`, `zero-cost-cap` | device binary + PAT |
| `gh-token` | `github-mcp-server-binary`, `gh-auth-session`, `zero-cost-cap` | device binary + `gh auth token` |
| `hosted-mcp` | `github-pat-env`, `zero-cost-cap` | GitHub PAT; hosted remote server confirmed |

Losses declare that the connector holds no credentials, writes stay blocked
unless `readOnly` is disabled with host `writeApproved`, and Copilot toolsets stay
blocked. `schemaDigest` is the SHA-256 of the manifest minus digest/revision;
`revision` is the blob SHA-1 of `connectors/github-mcp.mjs` (`77ae6239`).

### T3 · Gateway MCP surface

- `gateway.github_mcp.describe` (Tier 1): builds an offline read-only client
  descriptor with Copilot toolsets blocked (`MCP_COPILOT_TOOLSET_UNAPPROVED`).
- `gateway.github_mcp.call_readonly` (Tier 2, `TIER2_READ_ANNOTATIONS`): accepts
  `tool` (snake-case `^[a-z][a-z0-9_]{0,63}$`) and a dynamic argument bag; blocks
  `execute` with `TIER3_TOOL_BLOCKED`; resolves the gateway client from
  `getGitHubMcpGateway()` (unconfigured → `GITHUB_MCP_NOT_CONFIGURED`); maps an
  upstream `isError` to `GITHUB_MCP_UPSTREAM_ERROR` (first 1,024 bytes of text);
  returns `{ provider: 'github-mcp', tool, reply }`.
- Tool-count parity is pinned in `test/mcp-server.test.mjs` (58 tools; WebMCP
  stays 37 as Tier-2 tools are excluded).

### T4 · CLI vs MCP surface

`tools/github-mcp-run.mjs` provides `config`, `serve`, `list-tools`, `call` and
`e2e`. `--read-only` is the default; `--allow-write` and
`--allow-copilot-toolsets` require explicit opt-in; `--use-gh-token` resolves the
token via `gh auth token`. The e2e probe lists toolsets and identity; when a
caller narrows `--toolsets` below `context` (which serves `get_me`), the identity
probe is skipped with a note instead of failing.

### T5 · Documented live paths

`docs/github-mcp.md` states the two-surface table (device stdio vs hosted remote),
install, offline client config, the guarded client contract, the CLI-vs-MCP
decision, the exports and the Enterprise `--gh-host` quick start.

### T6 · Portable skills boundary

`agentic-skills` ships no GitHub-branded skill or `gh` command text; its only
GitHub touchpoint is the CI workflow that opens Gateway-refresh PRs via the `gh`
CLI and `curl` REST. Verified no-change.

### Invocation Register

| Route or identity | Owner and inputs | Boundary and result |
|---|---|---|
| `gateway.github_mcp.describe` | T3, optional `serverName`/`toolsets`/`lockdownMode` | Tier 1, offline descriptor, Copilot blocked |
| `gateway.github_mcp.call_readonly` | T3, `tool` + arguments, host `$0` grant | Tier 2, one read-only `tools/call`, no execute/writes |
| `vcs/github-mcp` profile | T2, host facts | Discovery only; stdio/gh-token/hosted-mcp availability |
| `tools/github-mcp-run.mjs` CLI | T4, terminal operator | config/serve/list-tools/call/e2e, `$0` |

## ADR — reference implementation

| ID | Decision and reason | Alternative and trade-off | Recovery |
|---|---|---|---|
| ADR-1 | Keep the device-local read-only default and the exact `$0` reservation; writes require explicit `readOnly: false` + `writeApproved` | A write-capable public surface would need Copilot/paid-risk approval and credential authority without a demonstrated requirement | Disable affected tools and restore the reservation test |
| ADR-2 | Confirm the hosted server before advertising `hosted-mcp`; the route exists, execution is not wired | Adding an unverified route would create a false parity claim | Revert the route and record the loss |
| ADR-3 | Surface GitHub reads through one Tier-2 tool reusing the existing client rather than a new connector | A second client duplicates the credential and reservation contract | Keep one client; remove the tool on drift |
| ADR-4 | Keep provider instructions with the owning runtime (`agentic-gateway`), not the portable catalog | Copying GitHub/`gh` text into `agentic-skills` breaks provider neutrality | Revert catalog edits; verify no-change |
| ADR-5 | Verify the protocol pin against the installed binary and make e2e toolset-aware | An unverified pin silently breaks `tools/list` on server upgrade | Bump the pin in one change with a focused test |

## MVP

**Scope.** The smallest useful slice: an agent can discover GitHub offline, call
one read-only GitHub read under `$0`, and see all three host routes; the guide and
the neutral catalog agree. All features are implemented at HEAD `4c0987ac`.

| Workstream | Criteria | Evidence | Local rung | Delivered rung |
|---|---|---|---|---|
| Live read-only call surface | V3, V4, V6 | E1–E3 | dev-proven | undocumented |
| Route inventory and guide | V1, V2 | E1, E6 | dev-proven | undocumented |
| Protocol pin and e2e | V5 | E4, E5 | dev-proven | undocumented |
| Skills neutrality | V8 | E7 | dev-proven | undocumented |

### Roadmap

| Order | Outcome and owner | Reuse and prerequisite | Exit and failure action |
|---|---|---|---|
| R1 | Live read-only call · Gateway | Existing `createGitHubMcpClient` + registry | **Done** (PR #290) |
| R2 | Hosted route · Gateway discovery | Confirmed remote server | **Done** (PR #290) |
| R3 | Guide · Gateway docs | Existing guide | **Done** (PR #290) |
| R4 | Skills neutrality · Skills | No-change verification | **Done** (verified) |
| R5 | Protocol pin · Gateway runtime | Installed v2.3.0 | **Done** (verified) |
| Next | Live hosted read · Gateway runtime | Wire OAuth/PAT to `gh-token`/hosted route, record one attributed result | Blocked until a credential is admitted |

## GTM

**Pilot.** Existing GitHub-using agents and hosts are the entry points; the
connector and CLI already run locally. No paid plan, add-on or overage is
proposed; the ceiling remains `$0`. Demand and willingness to pay are unvalidated;
no pricing decision is made.

## Coverage and continuity

| ID | Disposition | Source and gap | Next evidence |
|---|---|---|---|
| C01 | covered | PRD, audit and operator request | H1 validation |
| C02 | covered | TAD, component and invocation register | Live hosted read |
| C03 | covered | ADR-1–ADR-5 | Review on protocol upgrade |
| C04 | covered | MVP, E1–E7 | Independent evaluation |
| C05 | deferred | GTM, demand unvalidated | Buyer interviews |
| C06 | deferred | Hosted live read (needs credential) | Next lane after R5 |

## Grounding — reference implementation

| Input | Pinned source or observation | Use and limits |
|---|---|---|
| Parent | `portable-capability-gateway@1.4.3` (`docs/prd-tad-adr-mvp-gtm-agentic-gateway.md`) | Discovery and channel boundaries |
| Gateway | `4c0987acd7e43f7dd8bc5d37dd83fde927aa9372` (PR #290) | `connectors/github-mcp.mjs`, `connectors/profiles/github-mcp.json`, `connectors/profiles.json`, `mcp/tools.mjs`, `mcp/profiles.mjs`, `tools/github-mcp-run.mjs`, `docs/github-mcp.md` |
| Provider | `github/github-mcp-server` v2.3.0 (MIT, Homebrew), protocol `2025-11-25` | Installed binary observed locally; hosted server confirmed at `https://api.githubcopilot.com/mcp/` |
| Skills | `agentic-skills` catalog at HEAD | No-change verification; `validate.yml` uses `gh`/`curl` only |
| Audit | `parity-audit-gateway-skills-github-mcp-2027-01-01.md` | Findings A1–A3, B; R1–R5 table |

## Execution planning record — reference implementation

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-github-mcp@0.1.0` | C · describe-only surface. I · close the live read gap. D · R1–R5 | R · Gateway and Skills. A · implement and E2E-test. O · V1–V8 | 2027-01-01 |
| `portable-capability-gateway-github-mcp@0.1.0` | C · hosted route unverified. I · confirm and advertise. D · R2 | R · Gateway discovery. A · add the route with digest proof. O · V1 | 2027-01-01 |
| `portable-capability-gateway-github-mcp@0.1.0` | C · guide connector-only. I · state live paths. D · R3 | R · Gateway docs. A · rewrite guide. O · V2 | 2027-01-01 |
| `portable-capability-gateway-github-mcp@0.1.0` | C · protocol drift silent. I · pin and toolset-aware e2e. D · R5 | R · Gateway runtime. A · verify pin against v2.3.0. O · V5 | 2027-01-01 |

## Evidence — reference implementation

| ID | Named check or observed input | Result and limitation |
|---|---|---|
| E1 | `test/provider-connectors.test.mjs`, `test/mcp-stdio.test.mjs` | Profile discovery lists all three routes; stdio route contract intact |
| E2 | `test/github-mcp.test.mjs` | Guarded client, refusals, `call_readonly` `$0` surface, `GITHUB_MCP_UPSTREAM_ERROR` mapping pass |
| E3 | `test/mcp-server.test.mjs` | 58 tools parity; WebMCP stays 37 |
| E4 | `node tools/github-mcp-run.mjs e2e --use-gh-token` (live) | 27 tools, 0 write, login `huijoohwee`, 2 file chunks; narrowed toolset skips `get_me` |
| E5 | `github-mcp-run.test.mjs` | `resolveGitHubMcpToken` via `gh auth token` |
| E6 | `docs/github-mcp.md` | Route table, CLI-vs-MCP, Enterprise quick start |
| E7 | Skills `npm run check` + `npm test`, catalog diff | Green with zero catalog edits |
| E8 | Full `npm test` at `4c0987ac` | 777/777; Integration Gate + protected push green |

## Findings, readiness and cost

| Finding type | Severity | Rule anchor | Evidence excerpt | Remediation and owner |
|---|---|---|---|---|
| unimplemented-guideline | major | Live hosted read | No credentialed hosted-server call yet | Wire OAuth/PAT to the hosted route and record one attributed result |
| unimplemented-guideline | major | GTM demand | Demand unvalidated | H1 buyer interviews |

The local implementation surface is `dev-proven`; delivery of the hosted read is
`undocumented`. The operating ceiling remains `$0`; no paid plan, add-on or
overage is proposed.

**Successor.** The next lane wires a read-only GitHub PAT/OAuth flow to the
`gh-token`/`hosted` route, records one attributed hosted read, and re-verifies the
profile route availability against the live remote server.