# Singapore Public Open-Data Catalog Reference

## Zero-Auth Public Surfaces (`--enable-open-data`)

- **`gateway.open_data.portal_query` (`data.gov.sg` v2 & CKAN `datastore_search`)**:
  - Property & Civic: `hdb_resale_prices`, `ura_property_index`, `nea_hawker_centres`, `moe_schools`, `ecda_childcare`.
  - Mobility & Environment: `hdb_carparks`, `lta_coe_bidding`, `moh_weekly_diseases`.
  - Macro & Rates: `dos_cpi_monthly`, `dos_retail_sales`, `mas_interest_rates`, `mas_exchange_rates`.
  - Optional env `DATA_GOV_SG_API_KEY` raises upstream rate limits (`x-api-key`) without changing schemas.
- **`gateway.open_data.realtime_environment` (NEA / MSS Real-Time Feeds)**:
  - Feeds: `two-hr-forecast`, `twenty-four-hr-forecast`, `four-day-outlook`, `air-temperature`, `rainfall`, `relative-humidity`, `wind-speed`, `wind-direction`, `psi`, `pm25`, `uv`.
- **`gateway.open_data.singstat_query` (SingStat TableBuilder)**:
  - Tables: `business_formations` (`M085851`), `business_cessations` (`M085861`), `gdp_chained` (`M015721`), `cpi_all_items` (`M212881`), `retail_sales_index` (`M601871`), `household_income` (`M810361`), `resident_wages` (`M182941`), `labour_force` (`M182201`), `merchandise_trade` (`M451001`), `population_vital` (`M810011`), or any `M\d{6}` table ID.
- **`gateway.open_data.corporate_lookup` (ACRA Public Shards)**:
  - 27 alphabetical shards (`A`..`Z` + `OTHERS`) and exact `uen` filter (`/^[0-9A-Z]{8,10}$/`).
- **`gateway.open_data.rail_stations` (Offline Bundled Snapshot)**:
  - Zero-network lookup across `NS`, `EW`, `CG`, `NE`, `CC`, `CE`, `DT`, `TE`, `BP`, `SK`, `PG` lines (`summary`, `search`, `detail`, `nearest` within SG bounds `lat 1.1..1.6`, `lng 103.5..104.1`).

## Free Key-Authenticated Surfaces (Graceful Degradation)

- **`gateway.open_data.onemap_query`**: `search`, `reverse_geocode`, `route`, `themes`, and `retrieve_theme` all require `ONEMAP_API_TOKEN` in server `env` (returns structured `missing_credential` error when unset; the hosted Worker leaves the tool out).
- **`gateway.open_data.lta_query`**: `bus_arrival`, `bus_stops`, `traffic_incidents`, `traffic_images`, `carpark_availability`, and `taxi_availability` require `LTA_ACCOUNT_KEY` in server `env` (`missing_credential` when unset; Tier-1 `gateway.open_data.build_request` and `project_wire` work offline without keys).
