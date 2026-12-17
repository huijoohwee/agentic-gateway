# Alibaba Cloud Core — V6 live read-only rehearsal receipt

- **Continuity:** `portable-capability-gateway-alibaba-cloud-core` (joined record `docs/prd-tad-adr-mvp-gtm-alibaba-cloud-core-connector.md` @1.1.0)
- **VCC:** V6 — one live read-only call against an operator-configured `aliyun` CLI returns a typed result and cost log
- **Date:** 2026-12-17 (UTC)
- **Connector revision under test:** `16ec166832c634ca623a6f29e7cfc27f5ba510ff` (agentic-gateway protected `main`; lane base and worktree head at dispatch time)
- **Lane:** `agent/device-0232231d4a19/alibaba-cloud-core-v6-rehearsal`, worktree `device-0232231d4a19--alibaba-cloud-core-v6-rehearsal`

## Authority

Operator authority was granted in-session on 2026-12-17 for exactly one live read-only rehearsal against the
connector at `16ec1668`, scoped to this receipt only. The operator installed credentials personally via
`aliyun configure`; credential material never entered the agent session, caller arguments, or this receipt.
No write, chargeable, or repeated dispatch was authorized or performed. `sts/GetCallerIdentity` is a free,
read-only identity query ($0; no billing claim beyond this route's documented free status).

## Host binding (gap G2 closure evidence)

| Item | Observed value |
|---|---|
| CLI binary | `/opt/homebrew/bin/aliyun` (Homebrew `aliyun-cli` 3.6.6, arm64) |
| CLI version | `3.6.6` |
| Profile | `default`, operator-configured; `aliyun configure list` reported `Valid`, region `ap-southeast-1` |
| Credential mode | AccessKey (host profile store only; value never observed by the agent) |
| Env overrides | `AGENTIC_GATEWAY_ALIYUN_CLI` / `AGENTIC_GATEWAY_ALIYUN_PROFILE` unset; connector defaults used |

## Invocation

Single dispatch through the connector's own call path (no direct CLI shortcut):

```js
await callAlibabaCloudCoreTool({ tool: 'sts/GetCallerIdentity', confirmCall: true });
```

- Confirm gate: `confirmCall: true` (Tier 2 semantics; refusal path proven separately in V4 suites)
- Exec: real host `execFile` (connector default `nodeExecFile`), default timeout and buffer bounds
- Offline argv projection at the same revision (zero dispatch): `{"provider":"alibaba-cloud-core","tool":"sts/GetCallerIdentity","binary":"aliyun","argv":["sts","GetCallerIdentity"],"accountBinding":null}`
- Dispatch count: exactly 1; no retry; `accountBinding: null` (no assume path)

## Result

- Started: `2026-12-17T00:51:17.675Z`; duration 236 ms
- Typed result keys: `IdentityType`, `AccountId`, `RequestId`, `PrincipalId`, `UserId`, `Arn`
- Cost log (connector-emitted): `{"durationMs":236,"stdoutBytes":209,"exitCode":0,"dispatched":true}`
- Result digest: `sha256:73a02d59ff0e8d04cdf8ad908595d6b866cf2cd86238098cd6d1a3712d7aeb3c`
  (SHA-256 of `JSON.stringify` of the frozen connector return `{provider, tool, accountBinding, data, costLog}`)

**Redaction:** identity values (`AccountId`, `Arn`, `PrincipalId`, `UserId`, `RequestId`) were observed locally
and are withheld from this committed receipt because the repository is public; the digest above binds the
full observed result. The unredacted capture stayed in operator-local scratch (`/tmp`), outside the repository.

## Disposition

- V6 is evidenced at connector revision `16ec166832c634ca623a6f29e7cfc27f5ba510ff` by this receipt.
- This lane writes this receipt only. Advancing the joined record's rungs and V6 row is a separate successor
  doc revision; until then the record @1.1.0 still reads `local_rung: dev-proven`, and no delivered claim exists.
- Remaining gates unchanged: G3 (chargeable-gate design) blocks any write or chargeable expansion;
  `delivered_rung` stays `undocumented` until remote receipts exist.