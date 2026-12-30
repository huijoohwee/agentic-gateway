# Commerce Protocol Interoperability

Gateway supplies a small protocol boundary for building interoperable commerce clients. The common envelope records each native protocol version, operation, resource identifier, status, and canonical response digest. Adapter modules keep protocol-specific discovery and wire rules separate; adding a future protocol does not require a shared checkout schema or a new authority.

## Supported checkout contracts

| Adapter | Pinned contract | Offline input |
| --- | --- | --- |
| UCP Checkout REST | UCP `2026-08-25`; source commit [`b4bafbb5f6d8cfe19dc4bee96a75e127533759fd`](https://github.com/Universal-Commerce-Protocol/ucp/tree/b4bafbb5f6d8cfe19dc4bee96a75e127533759fd); [`checkout REST spec`](https://github.com/Universal-Commerce-Protocol/ucp/blob/b4bafbb5f6d8cfe19dc4bee96a75e127533759fd/docs/specification/shopping/checkout/rest.md) SHA-256 `0d381bb0f54c16ae26d89862034af582bf3d0c51ebe3e96a302f920eccdb48d9` | Caller-supplied bounded profile JSON. The adapter requires the pinned checkout capability and one declared REST endpoint; it never fetches `/.well-known/ucp`. |
| ACP Checkout REST | ACP `2026-04-17`; source commit [`7fdd78df677a94dce04c770644b0fbbb1401272b`](https://github.com/agentic-commerce-protocol/agentic-commerce-protocol/tree/7fdd78df677a94dce04c770644b0fbbb1401272b); [`released checkout OpenAPI`](https://github.com/agentic-commerce-protocol/agentic-commerce-protocol/blob/7fdd78df677a94dce04c770644b0fbbb1401272b/spec/2026-04-17/openapi/openapi.agentic_checkout.yaml) SHA-256 `2a0aa239b4aed50732461d9b7e443ad98d5c2d3431277899433ead07cbd4fc55` | Merchant-configured HTTPS endpoint and exact API version. Gateway does not use the ACP discovery draft under `spec/unreleased`. |

The pins make schema drift visible. An adapter update must review new upstream bytes and pin them deliberately; runtime code does not download or float schemas.

## Safe boundary

`inspectUcpProfile` and `inspectAcpEndpoint` return bounded, offline descriptions. The request builders cover create, get, and update only. They return the native HTTP method, URL, nonsecret headers, optional bounded body, body digest, and host-owned authentication requirements with `networkDispatched: false`, `authority: false`, and `dispatchReady: false`. UCP uses its merchant-declared `rest.endpoint`; ACP uses the configured base endpoint. Gateway bounds and preserves caller payload JSON but does not claim full protocol-schema validation. Gateway does not make signatures, tokens, HTTP calls, or protocol completion calls.

The response projector exposes only the native resource ID and status, canonical digest, and a `continue_url` whose HTTPS origin matches a caller-provided origin-only allowlist. A returned URL remains a candidate: the consuming UI must bind the allowlist to the merchant, display the destination, and require a human click. Rejected or missing handoff data is reported as a loss. The digest is provenance, not proof of merchant ownership or response authenticity. `paymentOrSettlementAuthority` is always `false`.

Call these offline tools through the focused profile:

```sh
agentic-gateway-mcp --stdio --profile=commerce
```

The profile exposes `gateway.commerce.protocol.inspect`, `gateway.commerce.checkout.build_request`, and `gateway.commerce.checkout.project_handoff`. The connector modules load only when those tools are called. WebMCP's existing read-only catalog and the Gateway x402 owner remain unchanged.

## Stripe Directory inspection

`connectors/stripe-directory` is a separate adapter on the same offline boundary. It pins the preview version `2026-10-28.preview` of [Stripe Directory Inspect](https://docs.stripe.com/directory/inspect). `buildStripeDirectoryInspectRequest` returns a credential-free `GET` descriptor that carries only the merchant hostname. `projectStripeDirectoryInspect` turns a caller-supplied reply into typed route candidates and drops free-text instructions. `paymentOrSettlementAuthority` is always `false`. The `commerce` profile exposes both through `gateway.commerce.directory.inspect`.

## Commerce OS integration seam

Commerce OS keeps ownership of its public tool catalog, offers, prices, checkout fence, browser confirmation, and settlement boundaries. A Gateway descriptor may be mapped to an existing Commerce action only after a merchant-specific identity and offer mapping is configured. Descriptor provenance does not satisfy a Commerce receipt, confirm backend settlement, or change Graph and provider ownership. Commerce runtime use remains pending a reviewed, published Gateway revision and exact dependency pin.

Future protocol adapters can implement the same offline descriptor and projection contract. Payment authorization standards, agent task protocols, asynchronous callback protocols, and resource-payment protocols should remain separate adapters until a concrete merchant case defines their owner, version pin, and $0 runtime boundary.
