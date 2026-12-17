---
title: "Chargeable-gate design — agentic-gateway Alibaba Cloud Core (G3)"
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
worktree_id: "device-0232231d4a19--alibaba-cloud-core-g3-chargeable-gate-design"
agent_id: "integration-engineer"
---

# Chargeable-gate design — agentic-gateway Alibaba Cloud Core (G3)

## Context and authority

**Join:** consumes `portable-capability-gateway-alibaba-cloud-core@1.2.0` at agentic-gateway main
`2209ab226747427815a0238748078cdc6b3b9bd3`. This record specifies the G3 chargeable gate: a recorded
cost estimate plus an explicit confirmation contract that must exist before any write or chargeable
expansion of the Alibaba Cloud Core connector. It is a design record, not an implementation.

**Authority:** bounded authoring only; this lane writes one document. No live Alibaba Cloud call
(read-only or chargeable), no credential binding, no deployment, and no chargeable operation is
authorized by this artifact. The rungs in this record's frontmatter describe the **chargeable-gate
capability**, which is unimplemented (`undocumented`); the existing read-only connector keeps its
joined-record rungs (`local_rung: runtime-ready`, `delivered_rung: undocumented`) unchanged. This
record advances no rung.

**G3 as recorded in the joined record:** "Cost-estimate source and confirmation contract before any
write expansion." ADR-3 requires a future chargeable gate to pair a recorded cost estimate with
explicit confirmation, and warns that plugin cost-estimation *guidance* is authoring input, not a
provider-backed billing cap. This design closes that gap at the specification level.

## Problem and threat model

| Threat | Failure mode without the gate | Gate response |
|---|---|---|
| Silent spend | Agent executes a chargeable API with no price shown | Quote-before-chargeable is mandatory; no quote path → typed refusal |
| Quote treated as cap | Actual bill exceeds the quoted amount (usage-based billing) | Quotes are estimates, never caps; FUTURE amounts carry operator-confirmed assumptions |
| Invented assumptions | Agent fabricates usage numbers to produce a quote | Usage assumptions must be operator-supplied and recorded; missing assumption → refusal |
| Stale or drifted quote | Parameters, account state, or prices change between quote and exec | TTL + argv-digest binding; any drift → refusal before exec |
| Blanket approval | One confirmation reused for many dispatches | One confirmation authorizes exactly one dispatch of one exact argv |
| Mixed-nature totals | Immediate ¥130 summed with ¥80/month into one misleading number | Four natures kept separate in every plan and record |
| Unquotable step dropped | A refund or unquotable step silently omitted | NOT_QUOTABLE is an explicit recorded state, never silently dropped |

## Decision D1 — Estimate source hierarchy

Ranked sources for the recorded estimate; a lower rank never substitutes for a required higher rank.

| Rank | Source | Standing | Use |
|---|---|---|---|
| 1 | Provider quote: host `aliyun <product> <api> ... --estimate-cost` (CLI ≥ 3.4.2; host has 3.6.6) | Provider-backed pricing response; quote-only, never executes; for immediate orders the quote equals the order amount per plugin guidance, but it is still not a billing cap | Required whenever the API is quotable |
| 2 | Operator-recorded estimate: amount + currency + assumptions explicitly authored by the operator | Accountable human assertion, not provider-backed | Only for NOT_QUOTABLE steps, and only with the operator's explicit recorded override |
| 3 | Plugin prose guidance / public list prices | Authoring input only | Never sufficient for a dispatch; may inform an operator-recorded estimate, labeled unverified |

Discovery is live, not cached: `aliyun list-supported-pricing-apis` (filter by `popCode/popVersion/apiName`).
The CLI response "no pricing information for ..." is an answer, not an error: the step is FREE or
NOT_QUOTABLE and must be recorded as such. Quoting is always safe to attempt: `--estimate-cost` only
quotes and changes nothing in the account.

Quote reading rules (from the plugin's cost-estimation guidance, adopted verbatim as contract):

- `pricingMode: "delta"` → the amount is `calculatedAmount` (net after refund of old value); never
  present `components.baseline`/`components.target` as the price.
- `pricingMode: "single"` → `priceSummary.effectiveModuleSum`; with `pricingUnit` present the amount is
  per that unit; with `pricingUnit` missing the quote is usage-based (amount = supplied usage × unit
  price) and must be recorded as FUTURE with its assumption.
- `success: false` → record `errorCode`/`errorMessage`; never infer success from exit code alone.
- `--estimate-cost-context Key=Value` carries usage assumptions and state overrides; it requires
  `--estimate-cost`.

**Alternatives rejected:** trusting plugin prose as billing authority (ADR-3 `unproven-claim`); a
Gateway-side price table (duplicate owner, stale prices, new maintenance surface); SDK-based pricing
calls (ADR-2 credential boundary). **Consequence:** the gate depends on the host CLI's quoting
surface; if the CLI lacks it, chargeable dispatch stays refused. Revisit if the CLI quoting contract
changes.

## Decision D2 — CostEstimateRecord contract

One record per chargeable step, persisted host-side before any confirmation is accepted.

| Field | Type / rule |
|---|---|
| `schemaVersion` | `"1"` |
| `operation` | `{product, api, argvDigest}` — `argvDigest` is SHA-256 of the exact execution argv JSON (the quoted argv minus `--estimate-cost` and its context flags) |
| `region`, `profileName` | Binding context; profile **name only**, never credential material |
| `nature` | `PAY_NOW` \| `FUTURE` \| `REFUND` \| `FREE` \| `NOT_QUOTABLE` — exactly one per step |
| `amount` | `{value, currency, pricingUnit \| null}`; FUTURE requires `pricingUnit: null` plus assumptions; FREE/NOT_QUOTABLE carry no number |
| `assumptions` | Array of `{key, value, source: "operator"}`; every FUTURE amount needs ≥ 1; agent-invented values are a contract violation |
| `quoteSource` | `{kind: "provider-quote" \| "operator-recorded", requestId \| null, pricingMode \| null, rawDigest}` — `rawDigest` binds the full quote JSON (or the operator's recorded assertion) |
| `recordedAt`, `expiresAt` | UTC; TTL ≤ 15 minutes (prices and account state drift); expired records are refused, not refreshed silently |
| `connectorRevision` | Exact 40-char Git revision of the connector being gated |
| `estimateDigest` | SHA-256 of the canonical JSON of all fields above except itself |

Storage is host-owned (same boundary as the CLI profile store); the Gateway projects records by
digest and never stores credentials. FREE steps need a record too — the gate must prove the step was
classified, not assumed free.

## Decision D3 — Explicit confirmation contract

Two phases, never interleaved: **quote → confirm → execute**.

1. `confirmCall: true` alone remains insufficient for any chargeable tool (it is the read-only Tier 2
   gate). Chargeable dispatch additionally requires a `confirmation` object:
   `{estimateDigest, confirmedAt, expiresAt}`.
2. The gate recomputes the record's `estimateDigest` and the execution `argvDigest` at dispatch time.
   Mismatch on either, an expired record, or an expired confirmation → typed refusal before exec.
3. One confirmation authorizes **exactly one dispatch of one exact argv**. Re-execution, retry, or a
   parameter change requires a fresh quote and a fresh confirmation. No session-wide or blanket
   approval exists.
4. The confirmation must be presented to the operator with the amount, its nature, and every
   assumption inline (plugin cost-plan format). An unconfirmed assumption blocks the plan.
5. Execution argv must equal the quoted argv with only `--estimate-cost` / `--estimate-cost-context`
   removed; any other difference is `ARGV_DRIFT`.

**Multi-step plans (deferred, see D4):** quote all steps first, present one consolidated cost plan
with the four labels and separate totals (pay now / refund / future-with-assumption), obtain a single
confirmation binding the ordered list of `estimateDigest`s, execute in order, and stop-and-re-quote
remaining steps on any failure or account-state change. Never sum different natures.

## Decision D4 — MVP scope: single-step only

The first chargeable increment admits **one single-step chargeable tool at a time**, each with its
own named admission VCC. Multi-step consolidated plans, state-override quoting
(`--estimate-cost-context` state keys), and workflow orchestration are recorded as Won't for that
increment — they inherit D3's multi-step rules when a later record admits them. This keeps the first
dispatch surface at one quote, one confirmation, one dispatch, one reconciliation.

## Decision D5 — Gate ordering and reconciliation

Strict order; every miss is a typed refusal before exec:

1. Tier 2 explicitly enabled (existing `AGENTIC_GATEWAY_ENABLE_TIER2` / `enableTier2` contract).
2. Tool on a **separate chargeable allowlist** — the read-only allowlist never admits chargeable
   tools; each admission is a reviewed record change with its own VCCs.
3. Fresh CostEstimateRecord exists for the exact argv (D2), nature classified, assumptions operator-confirmed.
4. Confirmation digest + argv digest match and are unexpired (D3).
5. Exactly one dispatch via the existing injectable-`execFile` bridge; existing timeout/buffer bounds.
6. Cost log emitted (existing `costLog` shape) **plus** `OrderId` capture when the response carries one.
7. Reconciliation entry: actual-vs-quoted verification via read-only `bssopenapi GetOrderDetail
   --OrderId <id>` (upgrade orders: new-config line + refund line net to the quoted `calculatedAmount`);
   `QueryAccountBill` is the post-hoc complement. Reconciliation calls are read-only and ride the
   existing read-only gate; they are not auto-dispatched by the chargeable call.

New typed refusal codes (extending the existing `ALIBABA_CLOUD_CORE_*` family):

| Code | Trigger |
|---|---|
| `CHARGEABLE_TOOL_NOT_ALLOWLISTED` | Tool absent from the chargeable allowlist |
| `COST_ESTIMATE_REQUIRED` | No record for the exact argv |
| `COST_ESTIMATE_STALE` | Record expired or connector revision drifted |
| `COST_QUOTE_UNAVAILABLE` | API not quotable and no operator-recorded override |
| `ASSUMPTION_REQUIRED` | FUTURE amount without operator-confirmed assumptions |
| `CONFIRMATION_REQUIRED` | Missing confirmation object |
| `CONFIRMATION_ESTIMATE_MISMATCH` | Digest mismatch or expired confirmation |
| `ARGV_DRIFT` | Execution argv differs from quoted argv beyond flag removal |

All refusals precede exec and carry the existing costLog envelope; no partial silent success.

## Bounds and non-goals

- $0 FOSS bounds: <600 lines/file, <500 kB/chunk, no new paid dependency; quoting and reconciliation
  use the host CLI only (ADR-2 boundary unchanged).
- No billing cap is claimed at any point; a quote is an estimate. No budget ledger, spend limit, or
  cost alerting is designed here (future record if demanded).
- Won't (this design): multi-step execution, auto-retry, credential storage/rotation, Terraform/RunIaC,
  RunScript, new remote deployment surface. Recorded, not silently dropped.
- This lane implements nothing; the connector's read-only surface and rungs are untouched.

## Acceptance VCCs for the successor implementation lane

| VCC | Measurable end state | Check (named, unrun) | Current state |
|---|---|---|---|
| G3-V1 | Chargeable tool without a fresh record refuses before exec with `COST_ESTIMATE_REQUIRED` | Mocked-exec suite | Not yet evidenced |
| G3-V2 | Expired record / revision drift refuses with `COST_ESTIMATE_STALE` | Same | Not yet evidenced |
| G3-V3 | Missing or mismatched confirmation refuses; one confirmation permits exactly one dispatch | Same | Not yet evidenced |
| G3-V4 | Argv drift beyond flag removal refuses with `ARGV_DRIFT` | Same | Not yet evidenced |
| G3-V5 | FUTURE amount without operator assumptions refuses; agent-invented assumption is rejected | Same | Not yet evidenced |
| G3-V6 | One operator-authorized live chargeable rehearsal: quote equals order amount, costLog + OrderId + reconciliation entry recorded | Operator rehearsal receipt, exact revision, explicit spend authority | Not yet evidenced; requires separate operator spend authority |

## Evidence

| ID | Evidence | Result |
|---|---|---|
| E1 | Source inspection at agentic-gateway main `2209ab22`: `connectors/alibaba-cloud-core.mjs` (`confirmCall`, typed refusals, `costLog`, injectable `execFileImpl`), `mcp/tools.mjs` Tier 2 gate, read-only allowlist | Confirms the gate extends existing surfaces; no second invocation model needed |
| E2 | Plugin `alibabacloud-core@qoder-marketplace` 1.0.37, `alibabacloud-cli-cost-estimation` skill guidance: `--estimate-cost` quote-only flag, `list-supported-pricing-apis` discovery, quote JSON reading rules, four cost natures, `GetOrderDetail` reconciliation | Provider-backed quoting surface exists on the host CLI (≥3.4.2; host 3.6.6); guidance itself remains authoring input, not a cap |
| E3 | Joined record @1.2.0 (`docs/prd-tad-adr-mvp-gtm-alibaba-cloud-core-connector.md`): G3, ADR-3, chargeable boundary | This design satisfies G3's specification requirement; closure is recorded in a successor joined-record revision |

No implementation or runtime evidence exists for the chargeable gate; all G3-VCCs are unrun.

## Readiness and next action

This design is **specified, not implemented**: the chargeable-gate capability is `undocumented` on
both rungs. On baselining (reviewed merge), a successor joined-record revision may mark G3 closed at
the design level; an implementation lane then proves G3-V1–V5 with mocked exec, and G3-V6 requires
separate, explicit operator spend authority — never implied by this record. Until then, every write
or chargeable operation remains refused by the existing read-only allowlist.