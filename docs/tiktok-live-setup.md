# TikTok Live Setup

The local TikTok demo switches from mock mode to live mode automatically when all of these environment variables are present:

```bash
export TIKTOK_ADS_APP_ID='...'
export TIKTOK_ADS_APP_SECRET='...'
export TIKTOK_ADS_ADVERTISER_ID='...'
export TIKTOK_ADLIB_ACCESS_TOKEN='...'
export TIKTOK_ASSET_ACCESS_TOKEN='...'
```

Then start the gateway harness and the demo:

```bash
PORT=8765 node tools/tiktok-e2e-verify.mjs
PORT=4174 GATEWAY_URL=http://127.0.0.1:8765 npm run dev
```

Expected startup log from the gateway harness:

```text
TikTok mode: live credentials
```

Notes:

- `TIKTOK_ADLIB_ACCESS_TOKEN` is the bearer token for the Commercial Content API / Ad Library read-only calls.
- `TIKTOK_ASSET_ACCESS_TOKEN` is the bearer token for the advertiser-owned Asset Library read-only calls.
- If any of the variables are missing, the harness falls back to mock TikTok responses.
- If Cloudflare dashboard secrets are your source of truth, mirror them locally into `.env.tiktok.local` for the Node-based localhost flow.
- To print the exact launch commands after filling `.env.tiktok.local`, run:

```bash
node tools/print-tiktok-live-commands.mjs
```
