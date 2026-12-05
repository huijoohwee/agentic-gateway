import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  X402_A2A_EXTENSION_URIS, AP2_DATA_KEYS, X402_ERROR_CODES,
  buildAgentCardX402Extension, negotiateA2aX402Header,
  encodeHttp402Challenge, decodeHttp402Challenge,
  encodeHttpPaymentSignature, decodeHttpPaymentSignature,
  encodeHttpPaymentResponse, decodeHttpPaymentResponse,
  buildA2aPaymentRequiredTask, extractA2aPaymentChallenge,
  buildA2aPaymentSubmissionMessage, buildA2aPaymentRejectedMessage,
  extractA2aPaymentSubmission, appendA2aSettlementReceipt,
  buildMcpPaymentRequiredResult, extractMcpPaymentSubmission,
  attachMcpPaymentReceipt, admitWebMcpPaymentSubmission,
} from '../connectors/x402-wire.mjs';
import {
  parseCaip2Network, atomicAmount, generatePaymentNonce32,
  canonicalJsonSha256Hex, signQuoteCommitment, verifyQuoteCommitment,
  qualifyPaymentSubmission, selectAcceptableRequirement,
  verifySpendMandateGrant, qualifyOutboundSpend, bytesToHex,
} from '../connectors/x402-qualification.mjs';
import {
  x402Manifest, xrplTransactionHash, reconcileXrplPayment,
  buildFacilitatorVerifyRequest, projectFacilitatorVerifyResponse,
  buildFacilitatorSettleRequest, projectFacilitatorSettleResponse,
  projectFacilitatorSupportedResponse, buildJsonRpcCallRequest,
  createX402VerifierGateway, runX402ClientFlow,
} from '../connectors/x402-facilitator.mjs';
import { validateManifest } from '../resolver.mjs';

export const X402_VECTORS = Object.freeze({
  uris: {
    v0_1: 'https://github.com/google-a2a/a2a-x402/v0.1',
    v0_2: 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2',
    ap2_v0_1: 'https://github.com/google-agentic-commerce/ap2/tree/v0.1',
  },
  agentCardMixed: {
    name: 'agentic-commerce-service',
    capabilities: {
      streaming: false,
      extensions: [{
        uri: 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2',
        description: 'Supports payments using the x402 protocol for on-chain settlement.',
        required: false,
      }],
    },
  },
  quoteBinding: {
    hmacSecretHex: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
    requestInput: { sku: 'sme-pack-v1', locale: 'en-SG' },
    expectedInputDigest: 'bf40745fc3c0d6031f7e98063d4d5783aec10a93fe25a2a141e2ac365b102703',
    claims: {
      amount: '1000000', asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', expiresAt: 1765000600000,
      inputDigest: 'bf40745fc3c0d6031f7e98063d4d5783aec10a93fe25a2a141e2ac365b102703', issuedAt: 1765000000000,
      network: 'eip155:8453', payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C', quoteId: 'qt_det_0001',
      resource: 'https://commerce.example/services/sme-pack', scheme: 'exact', taskId: 'task-det-0001',
    },
    expectedQuoteCommitmentHex: '6639ff03698f0f576f1efc72ec81edb55b3266988115a696c66efb143a789641',
  },
  ownerSpendGrantEd25519: {
    pkcs8PrefixHex: '302e020100300506032b657004220420',
    seedHex: '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20',
    publicJwk: { kty: 'OKP', crv: 'Ed25519', x: 'ebVWLo_mVPlAeLES6KmLp5AfhTrmlb7X4OORC60ElmQ' },
    grant: {
      schema: 'agentic-x402-spend-grant/v1', grantId: 'spg_det_0001', ownerSubjectId: 'usr_owner_01',
      delegateKeyId: 'del_agent_01', userCartConfirmationRequired: false,
      allowedNetworks: ['eip155:8453', 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'],
      allowedAssets: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
      allowedPayees: ['0x209693Bc6afc0C5328bA36FaF03C514EF312287C', '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4'],
      maxPerCallAtomic: '2000000', maxWindowAtomic: '10000000', allowUpfrontFlow: false,
      issuedAt: 1765000000000, expiresAt: 1765086400000,
    },
    expectedSignatureHex: '7ad079ddbdb95ce989c7d6b4a0947874d1f05eb1b34cb2b2b5bd580a50b9fcac07ec8a2f524ea69f767a4a3be014b38574db0712bf9a8cad79d6b92c6024e409',
  },
  httpHeaders: {
    v2PaymentRequiredB64: 'eyJ4NDAyVmVyc2lvbiI6MiwiZXJyb3IiOiJQQVlNRU5ULVNJR05BVFVSRSBoZWFkZXIgaXMgcmVxdWlyZWQiLCJyZXNvdXJjZSI6eyJ1cmwiOiJodHRwczovL2NvbW1lcmNlLmV4YW1wbGUvc2VydmljZXMvc21lLXBhY2siLCJkZXNjcmlwdGlvbiI6IlNNRSBMYXVuY2ggUGFjayBFeHBvcnQiLCJtaW1lVHlwZSI6ImFwcGxpY2F0aW9uL2pzb24ifSwiYWNjZXB0cyI6W3sic2NoZW1lIjoiZXhhY3QiLCJuZXR3b3JrIjoiZWlwMTU1Ojg0NTMiLCJhbW91bnQiOiIxMDAwMDAwIiwiYXNzZXQiOiIweDgzMzU4OWZDRDZlRGI2RTA4ZjRjN0MzMkQ0ZjcxYjU0YmRBMDI5MTMiLCJwYXlUbyI6IjB4MjA5NjkzQmM2YWZjMEM1MzI4YkEzNkZhRjAzQzUxNEVGMzEyMjg3QyIsIm1heFRpbWVvdXRTZWNvbmRzIjo2MDAsImV4dHJhIjp7Im5hbWUiOiJVU0QgQ29pbiIsInZlcnNpb24iOiIyIiwicGF5bWVudEZsb3ciOiJhdXRob3JpemF0aW9uIiwicXVvdGVJZCI6InF0X2RldF8wMDAxIiwicXVvdGVDb21taXRtZW50IjoiNjYzOWZmMDM2OThmMGY1NzZmMWVmYzcyZWM4MWVkYjU1YjMyNjY5ODgxMTVhNjk2YzY2ZWZiMTQzYTc4OTY0MSJ9fV19',
    v2PaymentSignatureB64: 'eyJ4NDAyVmVyc2lvbiI6MiwicmVzb3VyY2UiOnsidXJsIjoiaHR0cHM6Ly9jb21tZXJjZS5leGFtcGxlL3NlcnZpY2VzL3NtZS1wYWNrIiwiZGVzY3JpcHRpb24iOiJTTUUgTGF1bmNoIFBhY2sgRXhwb3J0IiwibWltZVR5cGUiOiJhcHBsaWNhdGlvbi9qc29uIn0sImFjY2VwdGVkIjp7InNjaGVtZSI6ImV4YWN0IiwibmV0d29yayI6ImVpcDE1NTo4NDUzIiwiYW1vdW50IjoiMTAwMDAwMCIsImFzc2V0IjoiMHg4MzM1ODlmQ0Q2ZURiNkUwOGY0YzdDMzJENGY3MWI1NGJkQTAyOTEzIiwicGF5VG8iOiIweDIwOTY5M0JjNmFmYzBDNTMyOGJBMzZGYUYwM0M1MTRFRjMxMjI4N0MiLCJtYXhUaW1lb3V0U2Vjb25kcyI6NjAwLCJleHRyYSI6eyJuYW1lIjoiVVNEIENvaW4iLCJ2ZXJzaW9uIjoiMiIsInBheW1lbnRGbG93IjoiYXV0aG9yaXphdGlvbiIsInF1b3RlSWQiOiJxdF9kZXRfMDAwMSIsInF1b3RlQ29tbWl0bWVudCI6IjY2MzlmZjAzNjk4ZjBmNTc2ZjFlZmM3MmVjODFlZGI1NWIzMjY2OTg4MTE1YTY5NmM2NmVmYjE0M2E3ODk2NDEifX0sInBheWxvYWQiOnsic2lnbmF0dXJlIjoiMHhhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZDFiIiwiYXV0aG9yaXphdGlvbiI6eyJmcm9tIjoiMHg4NTdiMDY1MTlFOTFlM0E1NDUzODc5MWJEYmIwRTIyMzczZTM2YjY2IiwidG8iOiIweDIwOTY5M0JjNmFmYzBDNTMyOGJBMzZGYUYwM0M1MTRFRjMxMjI4N0MiLCJ2YWx1ZSI6IjEwMDAwMDAiLCJ2YWxpZEFmdGVyIjoiMTc2NTAwMDAwMCIsInZhbGlkQmVmb3JlIjoiMTc2NTAwMDYwMCIsIm5vbmNlIjoiMHhmMzc0NjYxM2MyZDkyMGI1ZmRhYmMwODU2ZjJhZWIyZDRmODhlZTYwMzdiOGNjNWQwNGE3MWE0NDYyZjEzNDgwIn19fQ==',
    v2PaymentResponseB64: 'eyJzdWNjZXNzIjp0cnVlLCJ0cmFuc2FjdGlvbiI6IjB4MTIzNDU2Nzg5MGFiY2RlZjEyMzQ1Njc4OTBhYmNkZWYxMjM0NTY3ODkwYWJjZGVmMTIzNDU2Nzg5MGFiY2RlZiIsIm5ldHdvcmsiOiJlaXAxNTU6ODQ1MyIsInBheWVyIjoiMHg4NTdiMDY1MTlFOTFlM0E1NDUzODc5MWJEYmIwRTIyMzczZTM2YjY2IiwiYW1vdW50IjoiMTAwMDAwMCJ9',
    v1XPaymentB64: 'eyJ4NDAyVmVyc2lvbiI6MSwic2NoZW1lIjoiZXhhY3QiLCJuZXR3b3JrIjoiYmFzZSIsInBheWxvYWQiOnsic2lnbmF0dXJlIjoiMHhhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZGNkY2RjZDFiIiwiYXV0aG9yaXphdGlvbiI6eyJmcm9tIjoiMHg4NTdiMDY1MTlFOTFlM0E1NDUzODc5MWJEYmIwRTIyMzczZTM2YjY2IiwidG8iOiIweDIwOTY5M0JjNmFmYzBDNTMyOGJBMzZGYUYwM0M1MTRFRjMxMjI4N0MiLCJ2YWx1ZSI6IjEwMDAwMDAiLCJ2YWxpZEFmdGVyIjoiMTc2NTAwMDAwMCIsInZhbGlkQmVmb3JlIjoiMTc2NTAwMDYwMCIsIm5vbmNlIjoiMHhmMzc0NjYxM2MyZDkyMGI1ZmRhYmMwODU2ZjJhZWIyZDRmODhlZTYwMzdiOGNjNWQwNGE3MWE0NDYyZjEzNDgwIn19fQ==',
    v1XPaymentResponseB64: 'eyJzdWNjZXNzIjp0cnVlLCJ0cmFuc2FjdGlvbiI6IjB4MTIzNDU2Nzg5MGFiY2RlZjEyMzQ1Njc4OTBhYmNkZWYxMjM0NTY3ODkwYWJjZGVmMTIzNDU2Nzg5MGFiY2RlZiIsIm5ldHdvcmsiOiJiYXNlIiwicGF5ZXIiOiIweDg1N2IwNjUxOUU5MWUzQTU0NTM4NzkxYkRiYjBFMjIzNzNlMzZiNjYifQ==',
  },
  embeddedAp2Solana: {
    expectedCartHashHex: 'f1054aa541700ab7af6e9a46dac4d3ac092b09bfe385601e45a95ff00288d5d1',
    taskChallenge: {
      kind: 'task', id: 'task-ap2-sol-0001', contextId: 'ctx-ap2-0001',
      status: {
        state: 'input-required',
        message: {
          kind: 'message', messageId: 'msg-ap2-status-1', role: 'agent',
          parts: [{ kind: 'text', text: 'Payment is required for this cart.' }],
          metadata: { 'x402.payment.status': 'payment-required' },
        },
      },
      artifacts: [{
        artifactId: 'cart-mandate-0001', name: 'AP2 CartMandate',
        extensions: ['https://github.com/google-agentic-commerce/ap2/tree/v0.1', 'https://github.com/google-agentic-commerce/a2a-x402/blob/main/spec/v0.2'],
        parts: [{ kind: 'data', data: {
          'ap2.mandates.CartMandate': {
            contents: {
              id: 'cart_sme_0001', user_cart_confirmation_required: false,
              payment_request: {
                method_data: [{ supported_methods: 'https://www.x402.org/', data: {
                  x402Version: 2,
                  resource: { url: 'https://commerce.example/services/sme-pack', description: 'SME Launch Pack Export', mimeType: 'application/json' },
                  accepts: [{
                    scheme: 'exact', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', amount: '1000000',
                    asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', payTo: '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4',
                    maxTimeoutSeconds: 60, extra: { feePayer: 'EwWqGE4ZFKLofuestmU4LDdK7XM1N4ALgdZccwYugwGd', memo: 'inv_sme_0001', paymentFlow: 'authorization' },
                  }],
                } }],
                details: {
                  id: 'order_sme_0001',
                  display_items: [{ label: 'SME Launch Pack Export', amount: { currency: 'USD', value: 1.0 }, refund_period: 30 }],
                  total: { label: 'Total', amount: { currency: 'USD', value: 1.0 }, refund_period: 30 },
                },
              },
              cart_expiry: '2026-12-05T14:00:00Z', merchant_name: 'commerce.example',
            },
            merchant_authorization: 'eyJhbGciOiJFZERTQSJ9.cart_hash_f1054aa5.sig',
          },
        } }],
      }],
    },
    paymentSubmissionMessage: {
      kind: 'message', messageId: 'msg-ap2-submit-1', taskId: 'task-ap2-sol-0001', role: 'user',
      metadata: { 'x402.payment.status': 'payment-submitted' },
      parts: [{ kind: 'data', data: {
        'ap2.mandates.PaymentMandate': {
          payment_mandate_contents: {
            payment_mandate_id: 'pm_sol_0001', payment_details_id: 'order_sme_0001',
            payment_details_total: { label: 'Total', amount: { currency: 'USD', value: 1.0 }, refund_period: 30 },
            payment_response: {
              request_id: 'order_sme_0001', method_name: 'https://www.x402.org/',
              details: {
                x402Version: 2,
                accepted: {
                  scheme: 'exact', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', amount: '1000000',
                  asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', payTo: '2wKupLR9q6wXYppw8Gr2NvWxKBUqm4PPJKkQfoxHDBg4',
                  maxTimeoutSeconds: 60, extra: { feePayer: 'EwWqGE4ZFKLofuestmU4LDdK7XM1N4ALgdZccwYugwGd', memo: 'inv_sme_0001', paymentFlow: 'authorization' },
                },
                payload: { transaction: 'AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAED' },
              },
            },
            merchant_agent: 'commerce.example', timestamp: '2026-12-05T13:50:00Z',
          },
          user_authorization: 'eyJhbGciOiJFZERTQSJ9.tx_hashes.sig',
        },
      } }],
    },
  },
  upfrontSparkVector: {
    requirement: {
      scheme: 'exact', network: 'lightning:mainnet', amount: '50000', asset: 'BTC',
      payTo: '03a1b2c3d4e5f67890123456789abcdef0123456789abcdef0123456789abcdef0',
      maxTimeoutSeconds: 60, extra: { paymentFlow: 'upfront', invoice: 'lnbc500n1p0example' },
    },
    payload: {
      x402Version: 2,
      accepted: {
        scheme: 'exact', network: 'lightning:mainnet', amount: '50000', asset: 'BTC',
        payTo: '03a1b2c3d4e5f67890123456789abcdef0123456789abcdef0',
        maxTimeoutSeconds: 60, extra: { paymentFlow: 'upfront', invoice: 'lnbc500n1p0example' },
      },
      payload: { paymentType: 'LIGHTNING', preimage: '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff' },
    },
  },
  mcpAndPending: {
    mcpToolCallMeta: {
      'x402/payment': {
        x402Version: 2,
        accepted: {
          scheme: 'exact', network: 'eip155:8453', amount: '1000000',
          asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C', maxTimeoutSeconds: 600,
        },
        payload: {
          signature: '0x01',
          authorization: {
            from: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
            to: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
            value: '1000000', validAfter: '1765000000', validBefore: '1765000600',
            nonce: '0xf3746613c2d920b5fdabc0856f2aeb2d4f88ee6037b8cc5d04a71a4462f13480',
          },
        },
      },
    },
    settlePendingResponse: {
      success: false,
      errorReason: 'settlement_pending',
      transaction: '0x9999888877776666555544443333222211110000aaaabbbbccccddddeeeeffff',
      network: 'eip155:8453',
      payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66',
    },
  },
  errorVectors: [
    { code: 'INSUFFICIENT_FUNDS', trigger: { facilitatorErrorReason: 'insufficient_funds' } },
    { code: 'INVALID_SIGNATURE', trigger: { quoteCommitmentHex: '00'.repeat(32) } },
    { code: 'EXPIRED_PAYMENT', trigger: { nowMs: 1765000600001 } },
    { code: 'DUPLICATE_NONCE', trigger: { reserveNonceResult: false } },
    { code: 'NETWORK_MISMATCH', trigger: { submittedNetwork: 'eip155:84532' } },
    { code: 'INVALID_AMOUNT', trigger: { submittedAmount: '1000000', offeredAmount: '3000000' } },
    { code: 'SETTLEMENT_FAILED', trigger: { settleSuccess: false, errorReason: 'invalid_transaction_state', transaction: '' } },
  ],
});

test('AgentCard extension defaults to required:false, negotiates X-A2A-Extensions, and validates x402Manifest', () => {
  validateManifest(x402Manifest);
  const ext = buildAgentCardX402Extension();
  assert.deepEqual(ext, X402_VECTORS.agentCardMixed.capabilities.extensions[0]);
  assert.equal(ext.required, false);
  const neg = negotiateA2aX402Header({ 'X-A2A-Extensions': `${X402_A2A_EXTENSION_URIS.ap2_v0_1}, ${X402_A2A_EXTENSION_URIS.v0_2}` });
  assert.equal(neg.active, true);
  assert.equal(neg.activatedUri, X402_A2A_EXTENSION_URIS.v0_2);
  assert.deepEqual(neg.responseHeaders, { 'X-A2A-Extensions': X402_A2A_EXTENSION_URIS.v0_2 });
  assert.equal(negotiateA2aX402Header({}).active, false);
  assert.throws(() => negotiateA2aX402Header({}, { required: true }), /EXTENSION_REQUIRED/);
  assert.equal(X402_ERROR_CODES.length, 7);
});

test('deterministic SHA-256 input digest, HMAC-SHA256 quote commitment, and 3-tier SpendMandateGrantV1', async () => {
  const { quoteBinding, ownerSpendGrantEd25519, upfrontSparkVector } = X402_VECTORS;
  const digest = await canonicalJsonSha256Hex(quoteBinding.requestInput);
  assert.equal(digest, quoteBinding.expectedInputDigest);
  const hmac = await signQuoteCommitment(quoteBinding.claims, quoteBinding.hmacSecretHex);
  assert.equal(hmac, quoteBinding.expectedQuoteCommitmentHex);
  assert.equal(await verifyQuoteCommitment(quoteBinding.claims, hmac, quoteBinding.hmacSecretHex), true);
  assert.equal(await verifyQuoteCommitment(quoteBinding.claims, '00'.repeat(32), quoteBinding.hmacSecretHex), false);
  assert.match(generatePaymentNonce32(), /^0x[0-9a-f]{64}$/);

  assert.equal(await verifySpendMandateGrant(ownerSpendGrantEd25519.grant, ownerSpendGrantEd25519.expectedSignatureHex, ownerSpendGrantEd25519.publicJwk), true);
  const baseAccepted = {
    scheme: 'exact', network: 'eip155:8453', amount: '1000000',
    asset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    payTo: '0x209693Bc6afc0C5328bA36FaF03C514EF312287C',
    extra: { paymentFlow: 'authorization' },
  };
  // Tier 0: 0n default fail-closed
  const t0 = await qualifyOutboundSpend({ accepted: baseAccepted, grant: null, callerType: 'direct', quoteExpiresAtMs: 1765000600000, intentKey: 'ik_0' });
  assert.deepEqual(t0, { decision: 'deny', code: 'OUTBOUND_SPEND_DISABLED' });
  // Sandbox blocked
  const sb = await qualifyOutboundSpend({
    accepted: baseAccepted, grant: ownerSpendGrantEd25519.grant, grantSignatureHex: ownerSpendGrantEd25519.expectedSignatureHex,
    ownerPublicKey: ownerSpendGrantEd25519.publicJwk, callerType: 'sandbox', nowMs: 1765000100000, quoteExpiresAtMs: 1765000600000, intentKey: 'ik_sb',
  });
  assert.equal(sb.code, 'SANDBOX_SPEND_FORBIDDEN');
  // Tier 1: autonomous allow at $1.00
  const t1 = await qualifyOutboundSpend({
    accepted: baseAccepted, grant: ownerSpendGrantEd25519.grant, grantSignatureHex: ownerSpendGrantEd25519.expectedSignatureHex,
    ownerPublicKey: ownerSpendGrantEd25519.publicJwk, callerType: 'direct', nowMs: 1765000100000, quoteExpiresAtMs: 1765000600000,
    intentKey: 'ik_1', budgetLedger: { async reserve() { return true; } },
  });
  assert.deepEqual(t1, { decision: 'allow_autonomous', grantId: 'spg_det_0001', delegateKeyId: 'del_agent_01' });
  // Tier 2: $2.50 exceeds maxPerCallAtomic ($2.00) within maxWindowAtomic ($10.00)
  const t2 = await qualifyOutboundSpend({
    accepted: { ...baseAccepted, amount: '2500000' }, grant: ownerSpendGrantEd25519.grant,
    grantSignatureHex: ownerSpendGrantEd25519.expectedSignatureHex, ownerPublicKey: ownerSpendGrantEd25519.publicJwk,
    callerType: 'direct', nowMs: 1765000100000, quoteExpiresAtMs: 1765000600000, intentKey: 'ik_2',
  });
  assert.equal(t2.decision, 'require_human_review');
  assert.equal(t2.reason, 'exceeds_per_call_cap');

  // ECDSA P-256 owner grant + upfront Spark vector #6 -> Tier 2 review when allowUpfrontFlow: false
  const p256 = await globalThis.crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const sparkGrant = {
    ...ownerSpendGrantEd25519.grant,
    allowedNetworks: ['lightning:mainnet'], allowedAssets: ['BTC'], allowedPayees: [upfrontSparkVector.requirement.payTo],
  };
  const sparkSig = bytesToHex(new Uint8Array(await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, p256.privateKey, new TextEncoder().encode(JSON.stringify(Object.fromEntries(Object.keys(sparkGrant).sort().map(k => [k, sparkGrant[k]])))),
  )));
  const pubJwk = await globalThis.crypto.subtle.exportKey('jwk', p256.publicKey);
  const sparkDecision = await qualifyOutboundSpend({
    accepted: upfrontSparkVector.requirement, grant: sparkGrant, grantSignatureHex: sparkSig,
    ownerPublicKey: pubJwk, callerType: 'direct', nowMs: 1765000100000, quoteExpiresAtMs: 1765000600000, intentKey: 'ik_spark',
  });
  assert.equal(sparkDecision.decision, 'require_human_review');
  assert.equal(sparkDecision.reason, 'upfront_flow_requires_review');

  // Deterministic option selection prefers authorization over upfront and minimal BigInt amount
  const chosen = selectAcceptableRequirement([
    { ...baseAccepted, amount: '3000000' },
    { ...baseAccepted, amount: '1000000' },
  ], ownerSpendGrantEd25519.grant);
  assert.equal(chosen.amount, '1000000');
});

test('HTTP 402 v1/v2 Base64 headers, AP2 v0.2 Embedded skews, float rejection, and 7-error matrix', async () => {
  const { httpHeaders, embeddedAp2Solana, errorVectors, quoteBinding } = X402_VECTORS;
  const challenge = decodeHttp402Challenge({ status: 402, headers: { 'PAYMENT-REQUIRED': httpHeaders.v2PaymentRequiredB64 } });
  assert.equal(encodeHttp402Challenge(challenge).headers['PAYMENT-REQUIRED'], httpHeaders.v2PaymentRequiredB64);
  const sigV2 = decodeHttpPaymentSignature({ 'PAYMENT-SIGNATURE': httpHeaders.v2PaymentSignatureB64 });
  assert.equal(sigV2.version, 2);
  assert.equal(encodeHttpPaymentSignature(sigV2.payload)['PAYMENT-SIGNATURE'], httpHeaders.v2PaymentSignatureB64);
  const respV2 = decodeHttpPaymentResponse({ 'PAYMENT-RESPONSE': httpHeaders.v2PaymentResponseB64 });
  assert.equal(encodeHttpPaymentResponse(respV2)['PAYMENT-RESPONSE'], httpHeaders.v2PaymentResponseB64);

  const sigV1 = decodeHttpPaymentSignature({ 'X-PAYMENT': httpHeaders.v1XPaymentB64 }, { networkAliases: { base: 'eip155:8453' } });
  assert.equal(sigV1.payload.network, 'eip155:8453');
  assert.equal(decodeHttpPaymentResponse({ 'X-PAYMENT-RESPONSE': httpHeaders.v1XPaymentResponseB64 }).network, 'base');

  // AP2 Embedded cart_hash + all 3 upstream skews + float total ignored + raw JSON number rejected
  const extracted = extractA2aPaymentChallenge(embeddedAp2Solana.taskChallenge);
  assert.equal(extracted.flow, 'embedded');
  assert.equal(await canonicalJsonSha256Hex(extracted.cartContents), embeddedAp2Solana.expectedCartHashHex);
  const skewedTask = {
    kind: 'task', id: 'task-skew', status: { state: 'completed' }, // Skew C
    artifacts: [{ parts: [{ kind: 'data', data: {
      [AP2_DATA_KEYS.cartMandate]: { // Skew A (no .contents) + Skew B (double-wrapped x402.payment.required)
        id: 'cart_skew',
        payment_request: {
          method_data: [{ supported_methods: 'https://www.x402.org/', data: { 'x402.payment.required': challenge } }],
          details: { total: { amount: { currency: 'USD', value: 1.9999999 } } },
        },
        merchant_signature: 'sig_skew',
      },
    } }] }],
  };
  const normSkew = extractA2aPaymentChallenge(skewedTask);
  assert.equal(normSkew.challenge.accepts[0].amount, '1000000');
  assert.equal(normSkew.merchantAuthorization, 'sig_skew');
  assert.throws(() => atomicAmount(1000000), /INVALID_AMOUNT/);
  assert.throws(() => atomicAmount('1.00'), /INVALID_AMOUNT/);

  const subAp2 = extractA2aPaymentSubmission(embeddedAp2Solana.paymentSubmissionMessage, { expectedTaskId: 'task-ap2-sol-0001' });
  assert.equal(subAp2.flow, 'embedded');
  assert.equal(subAp2.payload.accepted.network, 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp');
  const rejMsg = buildA2aPaymentRejectedMessage({ taskId: 'task-ap2-sol-0001', reason: 'budget_exceeded' });
  assert.equal(extractA2aPaymentSubmission(rejMsg).status, 'payment-rejected');

  // 7-code error matrix + tier-confusion + unmutated v2 extra.resource + T2>T1 stateless rebuild + resource mismatch
  const offered = challenge.accepts.map(a => ({
    ...a,
    extra: { ...a.extra, resource: challenge.resource.url, issuedAt: 1765000000000, expiresAt: 1765000600000, taskId: 'task-det-0001', inputDigest: quoteBinding.expectedInputDigest },
  }));
  // (a) Unmutated v2 accepts (no top-level resource on accepts[0]) + omitted submission.resource + T2 > T1 rebuilt offered
  const subNoTopRes = structuredClone(sigV2.payload);
  delete subNoTopRes.resource;
  subNoTopRes.accepted.extra = { ...subNoTopRes.accepted.extra, issuedAt: 1765000000000, expiresAt: 1765000600000 };
  const offeredAtT2 = challenge.accepts.map(a => ({
    ...a,
    extra: { ...a.extra, resource: challenge.resource.url, quoteId: 'qt_t2_rebuilt', issuedAt: 1765000120000, expiresAt: 1765000720000, quoteCommitment: 'ff'.repeat(32) },
  }));
  const t2Ok = await qualifyPaymentSubmission({
    offered: offeredAtT2, submission: subNoTopRes, nowMs: 1765000120000,
    hmacSecret: quoteBinding.hmacSecretHex, expectedTaskId: 'task-det-0001', expectedInputDigest: quoteBinding.expectedInputDigest,
    reserveNonce: async () => true,
  });
  assert.equal(t2Ok.ok, true);
  // T1 quote expired at T1 expiresAt even though T2 offered expires later; cross-SKU resource also rejected
  const t1Exp = await qualifyPaymentSubmission({
    offered: offeredAtT2, submission: subNoTopRes, nowMs: 1765000600000,
    hmacSecret: quoteBinding.hmacSecretHex, expectedTaskId: 'task-det-0001', expectedInputDigest: quoteBinding.expectedInputDigest,
    reserveNonce: async () => true,
  });
  assert.equal(t1Exp.errorCode, 'EXPIRED_PAYMENT');
  const crossSku = await qualifyPaymentSubmission({
    offered: [{ ...offeredAtT2[0], extra: { ...offeredAtT2[0].extra, resource: 'https://commerce.example/services/other-sku' } }],
    submission: subNoTopRes, nowMs: 1765000120000, hmacSecret: quoteBinding.hmacSecretHex,
    expectedTaskId: 'task-det-0001', expectedInputDigest: quoteBinding.expectedInputDigest, reserveNonce: async () => true,
  });
  assert.equal(crossSku.errorCode, 'INVALID_SIGNATURE');
  // (b) Without hmacSecret, mismatched submission.resource.url is rejected against offered[0].extra.resource
  const wrongResNoHmac = await qualifyPaymentSubmission({
    offered: [{ ...challenge.accepts[0], extra: { resource: challenge.resource.url } }],
    submission: { ...structuredClone(sigV2.payload), resource: { url: 'https://commerce.example/services/wrong' } },
    nowMs: 1765000100000, reserveNonce: async () => true,
  });
  assert.equal(wrongResNoHmac.ok, false);
  assert.equal(wrongResNoHmac.errorCode, 'INVALID_SIGNATURE');
  for (const vec of errorVectors) {
    if (vec.code === 'INSUFFICIENT_FUNDS') {
      assert.equal(projectFacilitatorVerifyResponse(JSON.stringify({ isValid: false, invalidReason: vec.trigger.facilitatorErrorReason })).errorCode, 'INSUFFICIENT_FUNDS');
    } else if (vec.code === 'SETTLEMENT_FAILED') {
      assert.equal(projectFacilitatorSettleResponse(JSON.stringify({ success: false, errorReason: vec.trigger.errorReason, transaction: '' }), 'eip155:8453').errorCode, 'SETTLEMENT_FAILED');
    } else {
      const sub = structuredClone(sigV2.payload);
      if (vec.code === 'INVALID_SIGNATURE') sub.accepted.extra.quoteCommitment = vec.trigger.quoteCommitmentHex;
      if (vec.code === 'NETWORK_MISMATCH') sub.accepted.network = vec.trigger.submittedNetwork;
      const off = vec.code === 'INVALID_AMOUNT' ? [{ ...offered[0], amount: vec.trigger.offeredAmount }] : offered;
      const res = await qualifyPaymentSubmission({
        offered: off, submission: sub, nowMs: vec.trigger.nowMs ?? 1765000100000,
        hmacSecret: quoteBinding.hmacSecretHex, expectedTaskId: 'task-det-0001', expectedInputDigest: quoteBinding.expectedInputDigest,
        reserveNonce: async () => vec.trigger.reserveNonceResult ?? true,
      });
      assert.equal(res.ok, false);
      assert.equal(res.errorCode, vec.code);
    }
  }
  const tReq = buildA2aPaymentRequiredTask({ taskId: 't1', challenge, flow: 'embedded' });
  const tVer = appendA2aSettlementReceipt({ task: tReq, receipt: { success: false, transaction: '0x01' }, status: 'payment-verified', taskState: 'working' });
  const tFin = appendA2aSettlementReceipt({ task: tVer, receipt: respV2, status: 'payment-completed' });
  assert.equal(tFin.status.message.metadata['x402.payment.receipts'].length, 2);
  assert.ok(tFin.artifacts.some(a => a.parts?.some(p => p.data?.[AP2_DATA_KEYS.paymentReceipt])));

  // MCP & WebMCP
  const mcpReq = buildMcpPaymentRequiredResult(challenge);
  assert.equal(mcpReq.isError, true);
  assert.equal(extractMcpPaymentSubmission(X402_VECTORS.mcpAndPending.mcpToolCallMeta).accepted.amount, '1000000');
  assert.equal(attachMcpPaymentReceipt({ content: [] }, respV2)._meta['x402/payment-response'].success, true);
  assert.throws(() => admitWebMcpPaymentSubmission({ store: true, confirmed: true }), /WEBMCP_PAYMENT_PERSISTENCE_FORBIDDEN/);
  assert.throws(() => admitWebMcpPaymentSubmission({ confirmed: false }), /WEBMCP_USER_CONFIRMATION_REQUIRED/);
  assert.equal(admitWebMcpPaymentSubmission({ autonomousTier1: true }).mode, 'autonomous-mandate');
});

test('XRPL SHA-512Half tx hash, reconcileXrplPayment, $0 reservation guard, and loopback multi-transport flow', async () => {
  const xrplBlob = '120000228000000024000000016140000000000f424068400000000000000a';
  const xrplHash = await xrplTransactionHash(xrplBlob);
  assert.match(xrplHash, /^[0-9A-F]{64}$/);
  assert.equal(parseCaip2Network('xrpl:0').namespace, 'xrpl');

  let rpcFinalized = false, dropOnce = true, hostileMode = false;
  const taskStore = new Map();
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString('utf8');
    if (req.url.startsWith('/redirect')) { res.writeHead(307, { Location: 'http://127.0.0.1/' }); res.end(); return; }
    if (req.url === '/oversize') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('"' + 'x'.repeat(480_100) + '"'); return; }
    if (req.url === '/facilitator/verify') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ isValid: true, payer: '0x857b06519E91e3A54538791bDbb0E22373e36b66' }));
      return;
    }
    if (req.url === '/facilitator/settle') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, transaction: '0xabc', network: 'eip155:8453', amount: '1000000' }));
      return;
    }
    if (req.url === '/rpc') {
      const rpc = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: rpcFinalized ? { status: '0x1' } : null }));
      return;
    }
    if (req.url === '/xrpl-rpc') {
      const rpc = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (rpc.method === 'server_info') {
        res.end(JSON.stringify({ result: { info: { network_id: 0 } } }));
      } else {
        res.end(JSON.stringify({
          result: {
            validated: true, Account: 'rPayer111', TransactionType: 'Payment', Destination: 'rMerchant999',
            Amount: '1000000', SourceTag: 42, Memos: [{ Memo: { MemoData: Buffer.from('inv_xrpl_1').toString('hex').toUpperCase() } }],
            meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1000000' },
          },
        }));
      }
      return;
    }
    if (req.url === '/http402') {
      const sig = decodeHttpPaymentSignature(req.headers);
      if (!sig || hostileMode) {
        const ch = decodeHttp402Challenge({ status: 402, headers: { 'PAYMENT-REQUIRED': X402_VECTORS.httpHeaders.v2PaymentRequiredB64 } });
        const enc = encodeHttp402Challenge(ch);
        res.writeHead(enc.status, enc.headers); res.end(enc.body);
        return;
      }
      res.writeHead(200, { ...encodeHttpPaymentResponse({ success: true, transaction: '0xsettled', network: 'eip155:8453', amount: '1000000' }), 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ pack: 'sme-ready' }));
      return;
    }
    if (req.url === '/a2a') {
      const msg = JSON.parse(body);
      if (msg.method === 'tasks/get') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(taskStore.get(msg.params.id)));
        return;
      }
      if (!msg.payment) {
        const ch = decodeHttp402Challenge({ status: 402, headers: { 'PAYMENT-REQUIRED': X402_VECTORS.httpHeaders.v2PaymentRequiredB64 } });
        const task = buildA2aPaymentRequiredTask({ taskId: 'task-loop-1', challenge: ch });
        taskStore.set('task-loop-1', task);
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(task));
        return;
      }
      const completed = appendA2aSettlementReceipt({
        task: taskStore.get('task-loop-1'),
        receipt: { success: true, transaction: '0xa2a', network: 'eip155:8453', amount: '1000000' },
        status: 'payment-completed',
      });
      taskStore.set('task-loop-1', completed);
      if (dropOnce) { dropOnce = false; req.socket.destroy(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(completed));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const validRes = async () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 10_000 });
    const sigPayload = decodeHttpPaymentSignature({ 'PAYMENT-SIGNATURE': X402_VECTORS.httpHeaders.v2PaymentSignatureB64 }).payload;
    const reqItem = sigPayload.accepted;

    // $0 reservation & safety refusals
    for (const bad of [
      () => ({ freeTier: false, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 5000 }),
      () => ({ freeTier: true, providerHardCapUsd: 1, reservedCalls: 1, expiresAt: Date.now() + 5000 }),
      () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 2, expiresAt: Date.now() + 5000 }),
      () => ({ freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() - 1 }),
    ]) {
      const gw = createX402VerifierGateway({ mode: 'facilitator', endpoint: `${baseUrl}/facilitator`, reserve: bad });
      await assert.rejects(() => gw.verify({ x402Version: 2, paymentPayload: sigPayload, paymentRequirements: reqItem }), /X402_ZERO_COST_RESERVATION_REQUIRED|X402_RESERVATION_EXPIRED/);
    }
    await assert.rejects(() => createX402VerifierGateway({ mode: 'facilitator', endpoint: `${baseUrl}/redirect`, reserve: validRes })
      .supported(), /fetch failed|redirect/i);
    await assert.rejects(() => createX402VerifierGateway({ mode: 'json-rpc', endpoint: `${baseUrl}/oversize`, reserve: validRes })
      .checkReceiptFinality({ network: 'eip155:8453', transaction: '0x01' }), /X402_RESPONSE_TOO_LARGE/);

    // Facilitator + XRPL RPC gateways
    const facGw = createX402VerifierGateway({ mode: 'facilitator', endpoint: `${baseUrl}/facilitator`, reserve: validRes });
    assert.equal((await facGw.verify({ x402Version: 2, paymentPayload: sigPayload, paymentRequirements: reqItem })).isValid, true);
    assert.equal((await facGw.settle({ x402Version: 2, paymentPayload: sigPayload, paymentRequirements: reqItem })).success, true);

    const xrplGw = createX402VerifierGateway({ mode: 'xrpl-rpc', endpoint: `${baseUrl}/xrpl-rpc`, reserve: validRes });
    const xrplSettle = await xrplGw.settle({
      x402Version: 2,
      paymentPayload: { x402Version: 2, accepted: { scheme: 'exact', network: 'xrpl:0', amount: '1000000', asset: 'XRP', payTo: 'rMerchant999' }, payload: { signedTxBlob: xrplBlob } },
      paymentRequirements: { scheme: 'exact', network: 'xrpl:0', amount: '1000000', asset: 'XRP', payTo: 'rMerchant999', extra: { sourceTag: 42, invoiceId: 'inv_xrpl_1' } },
    });
    assert.equal(xrplSettle.success, true);
    assert.equal(xrplSettle.transaction, xrplHash);

    // Client flow (a) HTTP 402 happy path, (b) A2A network drop recovery via tasks/get with 1 signature, (c) settlement_pending, (d) hostile re-challenge
    const makeJournal = () => { const m = new Map(); return { async get(k) { return m.get(k); }, async put(v) { m.set(v.intentKey, v); } }; };
    let signCount = 0;
    const signer = { async sign() { signCount += 1; return { payload: sigPayload, nonce: sigPayload.payload.authorization.nonce, validBeforeSec: 1765000600 }; } };
    const allowSpend = async () => ({ decision: 'allow_autonomous', grantId: 'spg_1', delegateKeyId: 'del_1' });

    const outHttp = await runX402ClientFlow({
      intentKey: 'ik_http', journal: makeJournal(), qualifySpend: allowSpend, signer, nowMs: () => 1765000100000,
      async sendRequest(payment) {
        const r = await fetch(`${baseUrl}/http402`, { headers: payment ? encodeHttpPaymentSignature(payment) : {} });
        if (r.status === 402) return { type: 'challenge', challenge: decodeHttp402Challenge({ status: 402, headers: r.headers }) };
        return { type: 'result', receipt: decodeHttpPaymentResponse(r.headers), result: await r.json() };
      },
    });
    assert.equal(outHttp.status, 'completed');

    signCount = 0;
    const outA2a = await runX402ClientFlow({
      intentKey: 'ik_a2a_drop', journal: makeJournal(), qualifySpend: allowSpend, signer, nowMs: () => 1765000100000,
      async readbackTask(taskId) {
        const r = await fetch(`${baseUrl}/a2a`, { method: 'POST', body: JSON.stringify({ method: 'tasks/get', params: { id: taskId } }) });
        return r.json();
      },
      async sendRequest(payment) {
        const r = await fetch(`${baseUrl}/a2a`, { method: 'POST', body: JSON.stringify({ method: 'message/send', payment }) });
        const task = await r.json();
        const ch = extractA2aPaymentChallenge(task);
        return ch ? { type: 'challenge', taskId: ch.taskId, challenge: ch.challenge } : { type: 'result', result: task };
      },
    });
    assert.equal(outA2a.status, 'completed');
    assert.equal(signCount, 1);

    const rpcGw = createX402VerifierGateway({ mode: 'json-rpc', endpoint: `${baseUrl}/rpc`, reserve: validRes });
    const pendingJournal = makeJournal();
    const outPending1 = await runX402ClientFlow({
      intentKey: 'ik_pending', journal: pendingJournal, qualifySpend: allowSpend, signer, nowMs: () => 1765000100000,
      checkFinality: tx => rpcGw.checkReceiptFinality(tx),
      async sendRequest(payment) {
        if (!payment) return { type: 'challenge', accepted: reqItem };
        return { type: 'result', receipt: projectFacilitatorSettleResponse(JSON.stringify(X402_VECTORS.mcpAndPending.settlePendingResponse), 'eip155:8453'), result: { ok: true } };
      },
    });
    assert.equal(outPending1.status, 'settlement_pending');
    assert.equal(outPending1.holdBudget, true);
    rpcFinalized = true;
    const outPending2 = await runX402ClientFlow({
      intentKey: 'ik_pending', journal: pendingJournal, qualifySpend: allowSpend, signer, nowMs: () => 1765000100000,
      checkFinality: tx => rpcGw.checkReceiptFinality(tx),
      async sendRequest() { return { type: 'result', result: { settled: true } }; },
    });
    assert.equal(outPending2.status, 'completed');

    hostileMode = true;
    await assert.rejects(() => runX402ClientFlow({
      intentKey: 'ik_hostile', journal: makeJournal(), qualifySpend: allowSpend, signer, nowMs: () => 1765000100000,
      async sendRequest(payment) {
        const r = await fetch(`${baseUrl}/http402`, { headers: payment ? encodeHttpPaymentSignature(payment) : {} });
        return { type: 'challenge', challenge: decodeHttp402Challenge({ status: 402, headers: r.headers }) };
      },
    }), /ERR_X402_RECHALLENGE_AFTER_SUBMIT/);
  } finally {
    await new Promise(r => server.close(r));
  }
});
