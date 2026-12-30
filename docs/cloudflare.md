# Cloudflare Worker

`cloudflare.config.ts` describes the public Worker. It serves the read-only `open-data` profile and binds no secret.

- **Runtime:** compatibility date `2026-12-22` with `nodejs_compat`. From that date `fetch` accepts `redirect: 'error'`, which some connectors still use. The open-data client refuses redirects itself, so it also works on older dates.
- **Tools:** 14 tools are offered. LTA and OneMap are left out because their keys are not bound.
- **Revision:** deployment tags each version with its commit SHA, and `/healthz` reports that SHA as `revision`.
- **Observability:** logs are on with query strings redacted, and 10% of requests are traced. Preview addresses are off.

## Check a candidate

`node --test test/cloudflare-runtime.mjs` builds the Worker and runs it on the Cloudflare runtime. Fixtures answer every outbound request. The Integration Gate runs it after `npm test`.

Remove `.cloudflare/` after `npm run build:cloudflare` before running `npm test`, because the repository scan does not expect build output.

## Deployment

`.github/workflows/deploy-cloudflare-worker.yml` accepts only the Worker version that now serves all traffic as `rollback_version_id`.

If both publishers are busy or rate-limited, the check logs `upstream_unavailable` and passes.

After the upload, `tools/cloudflare-deployment.mjs` waits until `/healthz` reports the deployed SHA, then checks `/readyz`, MCP discovery and one data tool. It tries the weather forecast first and SingStat second. If both publishers answer 429 or 5xx, the check logs `upstream_unavailable` and passes. Any other failure rolls the deployment back.
