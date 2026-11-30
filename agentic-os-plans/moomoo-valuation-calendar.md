---
doc_type: PRD-TAD-ADR-MVP-GTM
---
# Moomoo valuation and economic-calendar readers

## Product

Add deterministic, read-only Gateway REST and native MCP contracts for the valuation plate-stock list and the economic-calendar hot/search endpoints. Keep provider route ownership, request validation, response projection, pagination and synthetic transport behavior in Gateway.

## Contract and ownership

- Resolve the plate-stocks REST source drift explicitly before implementation, keeping the source catalog, MCP field inventory, descriptors and tests consistent.
- Bind only the documented query allowlists, enums, bounds and cursor semantics. Preserve provider decimal tokens losslessly and retain optional response columns only when present.
- Fail closed on malformed rows, incomplete pagination, non-progressing cursors, provider errors and MCP argument drift. Do not infer credentials, rights, quota, deployment or connected qualification.
- Reuse the existing market REST facade and native MCP dispatch; do not add a second client or live provider path.

## Decision

Extend the existing market REST connector and its native MCP descriptors. Keep the six-field pinned MCP plate-stock contract unless source evidence proves the MCP inventory changed; expose documented REST-only translation fields as optional columns when supported by the refreshed REST source.

## MVP and validation

Use local source records and signed synthetic fixtures only. Cover request encoding and allowlists, every response shape, optional columns, empty success, pagination completion and cursor progress, exact decimal preservation, provider refusals and MCP descriptor/argument agreement. Run focused and full Gateway checks with zero provider calls and USD 0 provider spend.

## Source records

Use `connectors/moomoo-catalog.json`, `connectors/moomoo-fields.json`, and the checked-in provider documentation evidence. Record the resolved plate-stocks source digest rather than silently mixing old and new references. Rehabilitation and SSOT PRD edits are out of scope.
