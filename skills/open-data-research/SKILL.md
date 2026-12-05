---
name: open-data-research
description: Execute source-attributed, $0 public open-data research, time-series alignment, spatial transit lookup, and deterministic financing scenarios with agentic-gateway; not financial, legal, credit, or solvency advice.
---

# Public Open-Data Research & Deterministic Analysis

Use this skill when answering civic, environmental, macroeconomic, housing, mobility, or public
registry questions through `agentic-gateway` open-data tools (`authority: false`, `$0` cost).

Load [Singapore public catalog](references/sg-public-catalog.md) for dataset keys, SingStat table
IDs, real-time feed names, and optional credential environment variables.

## Six-Step Evidence Checklist

1. **Discover before querying**: Call `gateway.tools.recommend` and `gateway.open_data.catalog`
   (`section: "datasets" | "singstat" | "realtime_feeds" | "sources"`) or read
   `gateway://open-data/sources` to confirm exact IDs, units, and auth tiers.
2. **Check freshness & coverage**: Inspect `provenance.freshness` (`fresh` `<= 60d`, `stale`
   `<= 365d`, `frozen` `> 365d`) and `observedPeriod` before drawing current-state conclusions.
3. **Issue minimal bounded queries**: Request small pages (`limit <= 50`) with explicit `filters`
   or `search` terms. Prefer offline `gateway.open_data.rail_stations` for MRT/LRT station names,
   line codes, interchanges, and coordinate proximity before making live spatial calls.
4. **Align frequencies & units locally**: Never compare monthly, quarterly, and annual figures
   directly. Pass `{ period, value }` arrays to `gateway.open_data.series_analyze` (`mode: "align"`
   or `"derive"`) to normalize onto a shared calendar frequency (`monthly | quarterly | annual`).
5. **Compute math deterministically**: Use `gateway.open_data.series_analyze` for `min`, `max`,
   `mean`, `median`, `stdDev`, YoY percentages, category shares, and Pearson `r`, and use
   `gateway.open_data.finance_calculator` for amortisation, rate stress tests, and MSR/TDSR headroom.
6. **Cite provenance & mandatory caveats**:
   - Report publisher, dataset/table ID, observation period, unit, and freshness on every figure.
   - **Corporate registry caveat**: Public ACRA name/UEN matches never establish solvency, active
     licensing, beneficial ownership, creditworthiness, or regulatory endorsement.
   - **Correlation & finance caveats**: Correlation does not establish causation; repayment and
     stress-test outputs are deterministic mathematical scenarios, never financial advice.
