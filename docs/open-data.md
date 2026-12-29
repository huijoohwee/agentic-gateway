# Universal Open-Data Connectors & `$0` Public-API Suite

`agentic-gateway` ships a modular, zero-dependency, pure Web-standard (`fetch`, `URL`, `AbortSignal`, `crypto.subtle`, zero `node:*` imports) open-data connector stack designed to run identically in browsers, edge workers, and Node.js `>=22.23.0` under a strict `$0.00` cost ceiling.

## Module Architecture

1. **`agentic-gateway/connectors/open-data-http`** (`connectors/open-data-http.mjs`):
   - Allowlisted fixed-origin `GET` client (`redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`, `referrerPolicy: 'no-referrer'`).
   - Streaming response byte ceiling (`<= 262,144` B default; `<= 480,000` B hard cap), per-origin request spacing gate (`50ms` default), bounded exponential backoff on HTTP `429`/`503` (`maxRetries = 2`), and HTTP-200 application error-envelope detection (`success: false`, non-zero `code`, `statusCode >= 400`, or `error`/`errorMsg`).
   - Credential-isolated TTL + byte-bounded LRU cache (`hashCacheScope` hashes auth header identities via SHA-256 so cached entries never leak across credentials or retain raw keys).
   - Structured `$0` provenance envelope (`buildProvenanceEnvelope` + `classifyOpenDataFreshness`: `fresh <= 60d`, `stale <= 365d`, `frozen > 365d`).
2. **`agentic-gateway/connectors/open-data-analytics`** (`connectors/open-data-analytics.mjs`):
   - Deterministic descriptive statistics (`min`, `max`, `mean`, `median`, `p25`, `p75`, `stdDev`), Unicode sparklines (`renderSparkline`), calendar frequency normalization (`monthly`, `quarterly`, `annual`), multi-series period alignment (`alignNumericSeries`), period/YoY/net/share derivations, and Pearson correlation (`pearsonCorrelation` with mandatory non-causation caveat).
   - Pure local loan amortisation (`calculateAmortisation`), multi-rate stress testing (`stressTestRates`), and MSR/TDSR debt-service headroom math (`calculateRepaymentHeadroom` with mandatory non-financial-advice caveat).
3. **`agentic-gateway/connectors/open-data-catalog`** (`connectors/open-data-catalog.mjs`):
   - Jurisdiction-neutral source/dataset schema with the curated `sg-public` profile (`Singapore Open Data Licence v1.0`):
     - Zero-auth portals: `data.gov.sg` v2 (`datasets`, `metadata`, `list_rows`), `data.gov.sg` CKAN (`datastore_search`), NEA/MSS real-time environment feeds (`two-hr-forecast`, `twenty-four-hr-forecast`, `four-day-outlook`, `air-temperature`, `rainfall`, `relative-humidity`, `wind-speed`, `wind-direction`, `psi`, `pm25`, `uv`), SingStat TableBuilder (`tabledata`), and OneMap elastic address search.
     - Curated public ACRA 27 entity shards (`A`..`Z` + `OTHERS`) carrying mandatory `CORPORATE_ENTITY_CAVEAT` (never establishes solvency, active licensing, beneficial ownership, creditworthiness, or endorsement).
     - Free key-authenticated portals (`LTA_ACCOUNT_KEY` for LTA DataMall; `ONEMAP_API_TOKEN` for OneMap reverse geocoding, multimodal routing, and civic themes) with offline Tier-1 request builders/wire projectors and structured `missing_credential` errors in Tier-2 when unset.
4. **`agentic-gateway/connectors/open-data-sg-rail`** (`connectors/open-data-sg-rail.mjs`):
   - Bundled offline Singapore MRT/LRT station & interchange index (`NS`, `EW`, `CG`, `NE`, `CC`, `DT`, `TE`, `BP`, `SK`, `PG`) with haversine coordinate proximity search. The 184 stations come from `agentic-geo/data/sg/rail.geojson`, and their planning areas from Geo's official boundaries. Chinese names cover 62 stations; the rest return `nameZh: null`.
   - After moving the `agentic-geo` pin, run `node tools/project-sg-rail.mjs --write`. Stations that opened after the snapshot date in the result are missing.
5. **`agentic-gateway/connectors/osm-street-network`** (`connectors/osm-street-network.mjs`):
   - `compileOsmStreets(source, { id, sourceDate })` compiles a caller-supplied OpenStreetMap JSON extract into the `agentic-geo/routing-network/v1` street network that `agentic-geo/routing` reads. It makes no request and reads no file. The caller obtains the extract, checks its rights and digest, and supplies its date.
   - Walking and cycling use `highway`, `access`, `foot`, `vehicle`, `bicycle`, `oneway` and `barrier` tags. A specific tag wins over a general one. A closed barrier becomes a dead end on each side for the mode it refuses.
   - `review` accounts for every `highway` way as accepted or excluded by reason: mapped area, unknown kind, no access or missing nodes. Ways with `:conditional` rules are listed because those rules are not evaluated. Turn restrictions, opening hours, gradients, widths and lifts are outside the result.
   - The network carries `© OpenStreetMap contributors` and the ODbL 1.0 licence. A compiled network is a derivative database. Review share-alike and access obligations before publishing it or combining it with other data.
6. **`agentic-gateway/connectors/social-posts`** (`connectors/social-posts.mjs`):
   - `createSocialPosts().search({ queries, tags, days, limit, perAuthor, pictured })` reads public posts from Bluesky's post search and Mastodon's hashtag timelines. Neither needs an account, key or fee, and no credential is sent. Each network fails on its own: `networks[].status` is `ok`, `partial`, `busy`, `unavailable` or `not-asked`.
   - Posts come back with the most reactions first. `reactions` adds likes, reposts, quotes and replies. Neither search reports views. Bluesky matches loosely, so a post is kept only when it holds the whole phrase or every word.
   - Posts are left out when the author asks not to be shown to signed-out readers, when they are marked sensitive, adult or automated, or when they repeat another post.
   - `thumbnail(url)` returns one picture from the two networks' own picture hosts, up to 1,000,000 bytes. A host serves it to its own page, so a reader's browser contacts no network.
   - `clip(url, { range })` returns a post's clip for a preview, from the same two networks. A Mastodon clip is an MP4 stream of up to 40,000,000 bytes, by byte range. A Bluesky clip is a list of `parts`: its first 12 seconds at the smallest size, each read with another `clip` call. The host writes a playlist for its own page. A browser without HLS playback keeps the picture.
   - `socialSearchLinks(text)` builds search addresses for apps that require their own site or a paid or approved API. It requests nothing. For X post links and read previews, see [X MCP](x-mcp.md).
   - Results stay in memory for 15 minutes and nothing is written to disk. A match on a name is not proof that a post is about that place, and reactions are not evidence of demand. Check each network's terms before republishing a post.
7. **`agentic-gateway/connectors/osm-businesses`** (`connectors/osm-businesses.mjs`):
   - `createOsmBusinesses().search({ point, radiusMeters, categories })` reads named businesses around a `[longitude, latitude]` point from the live OpenStreetMap record, through the public Overpass service. It needs no account, key or fee, and no credential is sent. The radius is 100 to 5,000 metres. Choose one to three names from `OSM_BUSINESS_CATEGORIES`. `get(id)` reads one business, and returns `business: null` when the record is gone.
   - Each business carries its phone, website, order link, social apps, opening hours, address, brand, and the days the record was last edited and checked. An empty field means the public record lacks it. It does not mean the business lacks it.
   - Names of mappers and operators, and email addresses, are left out because each can name a person.
   - `truncated` is true when more than 600 businesses match. Search a smaller area before counting or comparing. A search the service did not finish is refused with `OSM_BUSINESSES_INCOMPLETE`, so a partial list never looks complete.
   - Overpass is a shared volunteer service. Requests are at least one second apart and answers stay in memory for an hour. Use it for a person's own searches, and never to copy a region.
   - Results carry `© OpenStreetMap contributors` and the ODbL 1.0 licence. Review share-alike and access obligations before publishing them.
