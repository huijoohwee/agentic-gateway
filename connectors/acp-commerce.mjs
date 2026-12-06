// ACP released Checkout REST adapter; endpoint and auth remain merchant-owned.
import {
  COMMERCE_PROTOCOL_RELEASES, commerceFailure, digestCommerceJson, freezeCommerceJson, parseCommerceJson,
  projectCommerceResponse, requireCommerceHttpsUrl, requireCommerceId, requireCommerceIdempotencyKey,
} from './commerce-interoperability.mjs';

export const ACP_CHECKOUT_OPERATIONS = Object.freeze(['create', 'get', 'update']);

export function inspectAcpEndpoint({ endpoint, apiVersion = COMMERCE_PROTOCOL_RELEASES.acp.version } = {}) {
  if (apiVersion !== COMMERCE_PROTOCOL_RELEASES.acp.version) commerceFailure('ACP_VERSION_UNSUPPORTED');
  const base = requireCommerceHttpsUrl(endpoint, 'ACP_HTTPS_ENDPOINT_REQUIRED');
  return Object.freeze({
    authority: false,
    networkDispatched: false,
    protocol: 'acp',
    protocolVersion: apiVersion,
    protocolSpecRevision: COMMERCE_PROTOCOL_RELEASES.acp.sourceRevision,
    protocolSpecDigest: COMMERCE_PROTOCOL_RELEASES.acp.sourceDigest,
    transport: 'rest',
    endpoint: base.href.replace(/\/$/u, ''),
    discovery: 'explicit-merchant-configuration',
    operations: ACP_CHECKOUT_OPERATIONS,
  });
}

export async function buildAcpCheckoutRequest({ endpoint, apiVersion, operation, sessionId, body, idempotencyKey }) {
  const profile = inspectAcpEndpoint({ endpoint, apiVersion });
  if (!ACP_CHECKOUT_OPERATIONS.includes(operation)) commerceFailure('ACP_OPERATION_UNSUPPORTED');
  const path = operation === 'create' ? 'checkout_sessions' : `checkout_sessions/${encodeURIComponent(requireCommerceId(sessionId))}`;
  const method = operation === 'get' ? 'GET' : 'POST';
  const headers = { 'API-Version': profile.protocolVersion };
  let requestBody, bodyDigest;
  if (method === 'POST') {
    requireCommerceIdempotencyKey(idempotencyKey, 'ACP_IDEMPOTENCY_KEY_REQUIRED');
    if (!body || typeof body !== 'object' || Array.isArray(body)) commerceFailure('COMMERCE_REQUEST_BODY_REQUIRED');
    requestBody = freezeCommerceJson(parseCommerceJson(body, 64_000));
    headers['Content-Type'] = 'application/json';
    headers['Idempotency-Key'] = idempotencyKey;
    bodyDigest = await digestCommerceJson(requestBody, 64_000);
  }
  return Object.freeze({
    authority: false,
    networkDispatched: false,
    protocol: 'acp',
    protocolVersion: profile.protocolVersion,
    protocolSpecRevision: COMMERCE_PROTOCOL_RELEASES.acp.sourceRevision,
    protocolSpecDigest: COMMERCE_PROTOCOL_RELEASES.acp.sourceDigest,
    operation,
    method,
    url: new URL(path, `${profile.endpoint}/`).href,
    headers: Object.freeze(headers),
    hostOwnedRequirements: Object.freeze(['Authorization: bearer credential required', 'Signature and Timestamp when configured by merchant']),
    dispatchReady: false,
    ...(requestBody ? { body: requestBody, bodyDigest } : {}),
  });
}

export async function projectAcpCheckoutResponse(input) {
  return projectCommerceResponse({
    protocol: 'acp', version: COMMERCE_PROTOCOL_RELEASES.acp.version,
    response: input?.response, allowedOrigins: input?.allowedOrigins ?? [],
  });
}
