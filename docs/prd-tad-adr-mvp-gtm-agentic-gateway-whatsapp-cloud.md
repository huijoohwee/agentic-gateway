---
title: "Capability gateway — reference implementation: agentic-gateway WhatsApp Cloud"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "1.1.0"
revision: "1.1.0"
prd_revision: "1.1.0"
tad_revision: "1.1.0"
adr_revision: "1.1.0"
mvp_revision: "1.1.0"
gtm_revision: "1.1.0"
date: "2026-12-11"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-whatsapp-cloud"
local_rung: "runtime-ready"
delivered_rung: "undocumented"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--catalog-provider-alignment"
agent_id: "integration-engineer"
---

# Capability gateway — reference implementation: agentic-gateway WhatsApp Cloud

## Context and authority

**Join:** `portable-capability-gateway-whatsapp-cloud@1.1.0`. This document records one bounded reference implementation slice inside `agentic-gateway`: a host-bound WhatsApp Cloud API surface with shared MCP registry exposure, webhook verification, and a Cloudflare Worker release path. It does not claim a generic messaging abstraction, a universal webhook standard, or live provider authority.

**0:** An operator needs one reusable path to inspect, build, and optionally invoke WhatsApp Cloud API operations without leaking credentials into callers, browser bundles, or repository fixtures. The immediate pain is integration duplication and ambiguity between local runtime readiness and live production proof.

**1:** Produce one joined artifact that grounds the current WhatsApp Cloud implementation, documents the shared MCP and webhook surfaces, records the local runtime-ready proof, and makes the remaining remote-production blocker explicit.

**Authority:** Local implementation and bounded source inspection. No claim of current Meta production credentials, Cloudflare deployment receipt, Workers Free/$0 proof, or provider-owned production behavior is made unless independently cited in Evidence.

## PRD

### Purpose, scope, and user stories

Target operator: an integration owner who needs a reusable server-side messaging capability. Target developer: a host/runtime owner who must bind credentials and deployment authority. Beneficiary: downstream automation or MCP clients that need safe inspection and bounded invocation.

| Feature | User story | Acceptance intent |
|---|---|---|
| F1 host-bound request building | As an operator, I want a deterministic request builder so callers can inspect exact outbound WhatsApp requests without holding secrets | Local build path is inspectable and stable |
| F2 shared MCP registry exposure | As a developer, I want shared MCP tools for describe/build/call so the capability is reachable through existing Gateway discovery and invocation surfaces | Shared registry lists and executes the bounded tools |
| F3 webhook verification | As a host owner, I want signed webhook verification and challenge handling so inbound events are verified before reuse | Accept POST only with a configured app secret and a valid signature over unchanged raw bytes; reject missing secret or signature before payload projection |
| F4 guarded Cloudflare remote proof path | As a release owner, I want an exact-revision Cloudflare workflow to carry runtime WhatsApp secrets and verify remote `/mcp` plus `/webhooks/whatsapp-cloud` after deploy | Workflow is manual and fail-closed on missing authority, Free-plan/$0 proof, secrets, or rollback target |

Should: remote proof against actual Meta production credentials once deployment authority exists. Won't in this revision: generic messaging normalization across providers, template lifecycle management, phone-number onboarding, or message persistence.

### Success criteria

| VCC | Check | Current state |
|---|---|---|
| V1 | Offline request build for text/template/read operations is validated and projected without network dispatch | Proven locally |
| V2 | Shared MCP registry exposes `describe`, `build_request`, and Tier 2 `call` surfaces | Proven locally |
| V3 | Send-path guard requires explicit confirmation before live call | Proven locally |
| V4 | Runtime server verifies the challenge and requires an app secret plus valid raw-body signature before projecting a webhook payload | Recheck required after fail-closed reader change |
| V5 | Deployment workflow can inject WhatsApp runtime secrets and verify remote MCP plus webhook paths | Proven in workflow/test plumbing |
| V6 | Actual remote production run with GitHub/Cloudflare/Meta authority and real secrets completes | Not yet evidenced |

## TAD

### Architecture

The implementation is intentionally modular and non-duplicative:

| Component | File / owner | Role |
|---|---|---|
| Request/response contract | `connectors/whatsapp-cloud.mjs`, `connectors/whatsapp-interactive.mjs` | Validate arguments, pin host-bound identifiers, build text, button, list, location-request and template sends, project responses |
| Webhook verification | `connectors/whatsapp-webhook.mjs` | Verify `hub.challenge`, verify `x-hub-signature-256`, project inbound payloads, choose the HTTP answer |
| Shared MCP registry | `mcp/tools.mjs` | Expose `gateway.whatsapp_cloud.describe`, `gateway.whatsapp_cloud.build_request`, and Tier 2 `gateway.whatsapp_cloud.read` and `gateway.whatsapp_cloud.send` |
| Runtime HTTP surface | `tools/gateway-http.mjs` | Serve `/webhooks/whatsapp-cloud` alongside existing Reference Browser and `/mcp` |
| Deployment workflow | `.github/workflows/deploy-cloudflare-worker.yml` | Guard exact main SHA, require Cloudflare authority and Free-plan/$0/quota proof, optionally bind WhatsApp secrets, then verify remote MCP and webhook behavior |

### Boundaries

- Credentials remain host-owned.
- Webhook POST has no unsigned or secretless mode: missing secret, missing signature, or invalid HMAC returns no payload. Without a configured message channel, this endpoint does not persist, route, or send messages. With one, it follows F6 in the [gateway specification](prd-tad-adr-mvp-gtm-agentic-gateway.md#conversational-channel-turns--built-offline). Live use still needs a durable host store, conversation eligibility and hard-$0 authority evidence.
- Caller arguments never carry secret material.
- Tier 2 live reads and sends are separate tools. Both are bounded by server environment; sends also need explicit confirmation. Over HTTP, Tier 2 needs [caller authentication](MCP.md#caller-authentication-over-http).
- This authoring lane makes no live Meta calls or sends. `confirmSend` records caller intent; it is not a free-tier reservation or provider-backed $0 billing cap. Live sends and any chargeable operation remain outside the evidence here until the operator verifies cost, quota, and authority for the exact action.
- Deployment proof is separate from local runtime readiness.
- Provider-specific naming is limited to this reference-implementation scope; no claim is made that this surface is provider-neutral beyond the surrounding Gateway transport and registry contracts.

## ADR

### ADR-1: Reuse existing shared MCP registry instead of adding a new WhatsApp-specific registry

**Decision:** Integrate WhatsApp Cloud into the existing `mcp/tools.mjs` registry.

**Alternatives considered:**
- New standalone MCP registry or plugin surface
- Private non-shared invocation path only

**Why:** Reusing the existing registry preserves interoperability, minimizes caller friction, and keeps the capability discoverable through the same Gateway surfaces already used by other connectors.

**Consequence:** The WhatsApp slice inherits existing MCP transport semantics, profile filtering, and Tier 2 gating rather than inventing a parallel invocation model.

### ADR-2: Keep remote production proof as a workflow concern, not a source-only claim

**Decision:** Treat remote provider verification as a delivery-stage proof requiring GitHub, Cloudflare, and Meta authority.

**Why:** Local runtime readiness does not authenticate Cloudflare deploy rights, Free-plan quotas, zero billing, remote secret presence, or provider-owned production behavior.

**Consequence:** `local_rung` can reach `runtime-ready`, while `delivered_rung` remains `undocumented` until real remote receipts exist.

## MVP

### Smallest complete slice

The MVP is the smallest bounded loop that proves the capability is operational locally and deployment-ready structurally:

1. Build outbound WhatsApp requests without dispatch.
2. Expose the capability through the shared MCP registry.
3. Verify live local webhook challenge and signed POST behavior.
4. Wire a Cloudflare-only deployment path that remains closed until Free-plan hard rejection, $0 billing, exact authority, secrets, and rollback readiness are proven.

### Current rung

- **Local rung:** `runtime-ready`
- **Delivered rung:** `undocumented`

This rung split is evidence-based:
- local runtime-ready is supported by connector tests, MCP registry tests, live server/browser/MCP CLI verification, and deployment-workflow tests
- delivered remains undocumented because there is no Cloudflare Worker, current Free-plan/$0/quota evidence, GitHub deploy credential, rollback target, or actual Meta production secret injection

## GTM

### Immediate value path

This slice is not a market-validated product by itself. The nearest practical value is reduced integration effort for teams already using Gateway transports and wanting a host-safe WhatsApp Cloud capability without introducing a second runtime model.

### Buyer and offer hypothesis

| Dimension | Current state |
|---|---|
| Buyer | Hypothesized integration owner / technical operator |
| Pain frequency | Observed technically, not economically measured |
| WTP | Unverified |
| Delivery mode | Cloudflare Workers Free target; deployment awaits account proof and credentials |
| First-dollar path | Not evidenced in this revision |

## Evidence

| ID | Evidence | Result |
|---|---|---|
| E1 | `node --test test/whatsapp-cloud.test.mjs test/whatsapp-webhook.test.mjs test/server.test.mjs` in the local WhatsApp lane | Passed; connector and webhook runtime behave correctly |
| E2 | `AG_TEST_VALIDATION_FORBID_HARDCODE_IN_REPO=1 npm test`, including `test/whatsapp-mcp.test.mjs` | Passed 559/559 with no failures or skips; shared registry lists describe/build tools by default, exposes call under Tier 2, and enforces send confirmation in mocked calls |
| E3 | Combined scratch runtime rehearsal with live local server, browser, webhook, and MCP CLI verification | Passed; local server, `/mcp`, and `/webhooks/whatsapp-cloud` work together |
| E4 | `npm exec --yes --package=node@22.23.0 -- node tools/build-cloudflare-assets.mjs build` plus the existing local WhatsApp/MCP rehearsal | Cloudflare `cf build` passed locally with seven Worker JavaScript chunks, largest 419,021 bytes (<500,000-byte limit); it does not upload. The previous rehearsal covers local WhatsApp paths |
| E5 | GitHub MCP and Cloudflare MCP authority inspection | No `agentic-gateway` Worker; current scripts report Standard usage; billing-read scope is denied; GitHub deploy secrets and real Meta production credentials are absent |

## Readiness, gaps, and next action

### Readiness statement

This reference implementation is **locally runtime-ready** for the Node router and **locally build-verified** for Cloudflare: the exact `cf build` completed with all seven Worker JavaScript chunks below 500,000 bytes. It is **not production-verified**: no Worker is deployed, the current account is not proven to be Workers Free/$0 with hard quota rejection, and no remote deployment or Meta production proof exists.

### Open gaps

| Gap | Local rung | Delivered rung | Missing evidence |
|---|---|---|---|
| G1 remote deploy authority and cost | runtime-ready | undocumented | Cloudflare API token/account ID, billing-read scope, verified Workers Free plan with hard quota rejection, $0 billing proof, and rollback target |
| G2 Meta production authority | runtime-ready | undocumented | Real `WHATSAPP_CLOUD_*` and webhook secrets in deployment scope |
| G3 remote production receipt | runtime-ready | undocumented | Successful Cloudflare Worker release plus remote `/mcp` and webhook verification receipt |
| G4 economic validation | undocumented | undocumented | Time-to-value, support, and WTP evidence |

### Next bounded action

Run the guarded Cloudflare workflow from the exact `main` SHA only after:
- `verify_whatsapp_runtime=true`
- Workers Free plan, $0 billing, and hard quota rejection have current evidence. R2 may stay on the account as the one metered plan while its measured usage is at most half of each free limit (user decision, 2026-12-26)
- Cloudflare deploy credentials and a rollback target are configured in GitHub
- real GitHub Actions secrets for Meta/WhatsApp runtime binding

That step, and only that step, can advance delivered evidence toward `production-verified`.
