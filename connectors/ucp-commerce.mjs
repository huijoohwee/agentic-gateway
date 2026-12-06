// UCP Checkout REST adapter; profile and response bytes are caller-supplied and never fetched.
import {
  COMMERCE_PROTOCOL_RELEASES, commerceFailure, digestCommerceJson, freezeCommerceJson, parseCommerceJson,
  projectCommerceResponse, requireCommerceHttpsUrl, requireCommerceId, requireCommerceIdempotencyKey,
} from './commerce-interoperability.mjs';

export const UCP_CHECKOUT_CAPABILITY = 'dev.ucp.shopping.checkout';
export const UCP_CHECKOUT_OPERATIONS = Object.freeze(['create', 'get', 'update']);

function supportedProfile(profile) {
  const record = parseCommerceJson(profile);
  const version = COMMERCE_PROTOCOL_RELEASES.ucp.version;
  if (record.ucp?.version !== version) commerceFailure('UCP_VERSION_UNSUPPORTED');
  const services = record.ucp?.services?.['dev.ucp.shopping'];
  const capabilities = record.ucp?.capabilities?.[UCP_CHECKOUT_CAPABILITY];
  if (!Array.isArray(services) || !Array.isArray(capabilities) || !capabilities.some(item => item?.version === version)) {
    commerceFailure('UCP_CHECKOUT_CAPABILITY_REQUIRED');
  }
  const matches = services.filter(item => item?.version === version && item?.transport === 'rest' && typeof item.endpoint === 'string');
  if (matches.length !== 1) commerceFailure('UCP_REST_ENDPOINT_AMBIGUOUS');
  const endpoint = requireCommerceHttpsUrl(matches[0].endpoint, 'UCP_HTTPS_ENDPOINT_REQUIRED');
  return { version, endpoint, profileDigest: digestCommerceJson(record) };
}

export async function inspectUcpProfile(profile) {
  const found = supportedProfile(profile);
  return Object.freeze({
    authority: false,
    networkDispatched: false,
    protocol: 'ucp',
    protocolVersion: found.version,
    protocolSpecRevision: COMMERCE_PROTOCOL_RELEASES.ucp.sourceRevision,
    protocolSpecDigest: COMMERCE_PROTOCOL_RELEASES.ucp.sourceDigest,
    capability: UCP_CHECKOUT_CAPABILITY,
    transport: 'rest',
    endpoint: found.endpoint.href.replace(/\/$/u, ''),
    profileDigest: await found.profileDigest,
    operations: UCP_CHECKOUT_OPERATIONS,
  });
}

export async function buildUcpCheckoutRequest({
  profile, operation, sessionId, body, agentProfileUrl, idempotencyKey,
}) {
  if (!UCP_CHECKOUT_OPERATIONS.includes(operation)) commerceFailure('UCP_OPERATION_UNSUPPORTED');
  const found = supportedProfile(profile);
  const agentProfile = requireCommerceHttpsUrl(agentProfileUrl, 'UCP_AGENT_PROFILE_REQUIRED');
  const endpoint = `${found.endpoint.href.replace(/\/$/u, '')}/`;
  const path = operation === 'create' ? 'checkout-sessions' : `checkout-sessions/${encodeURIComponent(requireCommerceId(sessionId))}`;
  const method = operation === 'create' ? 'POST' : operation === 'get' ? 'GET' : 'PUT';
  const headers = { 'UCP-Agent': `profile="${agentProfile.href}"` };
  let requestBody, bodyDigest;
  if (method !== 'GET') {
    requireCommerceIdempotencyKey(idempotencyKey, 'UCP_IDEMPOTENCY_KEY_REQUIRED');
    if (!body || typeof body !== 'object' || Array.isArray(body)) commerceFailure('COMMERCE_REQUEST_BODY_REQUIRED');
    requestBody = freezeCommerceJson(parseCommerceJson(body, 64_000));
    headers['Content-Type'] = 'application/json';
    headers['Idempotency-Key'] = idempotencyKey;
    bodyDigest = await digestCommerceJson(requestBody, 64_000);
  }
  return Object.freeze({
    authority: false,
    networkDispatched: false,
    protocol: 'ucp',
    protocolVersion: found.version,
    protocolSpecRevision: COMMERCE_PROTOCOL_RELEASES.ucp.sourceRevision,
    protocolSpecDigest: COMMERCE_PROTOCOL_RELEASES.ucp.sourceDigest,
    operation,
    method,
    url: new URL(path, endpoint).href,
    headers: Object.freeze(headers),
    hostOwnedRequirements: Object.freeze(['merchant-selected authentication; HTTP Message Signatures and Content-Digest when that mechanism is used']),
    dispatchReady: false,
    profileDigest: await found.profileDigest,
    ...(requestBody ? { body: requestBody, bodyDigest } : {}),
  });
}

export async function projectUcpCheckoutResponse(input) {
  return projectCommerceResponse({
    protocol: 'ucp', version: COMMERCE_PROTOCOL_RELEASES.ucp.version,
    response: input?.response, allowedOrigins: input?.allowedOrigins ?? [],
  });
}
