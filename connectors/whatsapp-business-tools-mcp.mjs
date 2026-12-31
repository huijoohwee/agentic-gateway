// Offline handoff from Meta's WhatsApp Business Tools MCP server to a Gateway host. Sends nothing.
import { WHATSAPP_CLOUD_HOST_ENV } from './whatsapp-cloud.mjs';
import { WHATSAPP_ACCOUNT_CHANGE_FIELDS, WHATSAPP_WEBHOOK_ENV, WHATSAPP_WEBHOOK_PATH } from './whatsapp-webhook.mjs';

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

// Each documented tool and the Gateway tool that covers it, if any.
const EQUIVALENTS = {
  businesses: null,
  accounts: null,
  phone_numbers: 'gateway.whatsapp_cloud.read',
  partner_clients: null,
  partner_onboarding_status: null,
  add_phone_number: null,
  send_verification_code: null,
  verify_phone_number: null,
  register_phone_number: null,
  list_templates: 'gateway.whatsapp_cloud.read',
  get_template: 'gateway.whatsapp_cloud.read',
  create_template: null,
  update_template: null,
  delete_template: null,
  send_message: 'gateway.whatsapp_cloud.send',
  configure_webhooks: null,
  subscribe_webhook: null,
  configure_payments: null,
  verify_business: null,
  system_user_token: null,
};

export const whatsappBusinessToolsMcp = freeze({
  endpoint: 'https://mcp.facebook.com/whatsapp_business_tools',
  docs: 'https://developers.facebook.com/documentation/mcp/whatsapp-business-tools-mcp',
  status: 'beta',
  supportedClients: ['Claude Code', 'Claude Desktop', 'ChatGPT', 'Codex CLI', 'Codex app', 'Muse Code'],
  scopes: ['business_management', 'whatsapp_business_management', 'whatsapp_business_messaging'],
  tools: Object.entries(EQUIVALENTS).map(([name, gateway]) => ({ tool: `whatsapp_biz_${name}`, gateway })),
  asOf: '2026-12-30',
});

const step = (title, where, tools = []) => ({ title, where, tools: tools.map(name => name.startsWith('gateway.') ? name : `whatsapp_biz_${name}`) });
const STEPS = freeze([
  step(`Connect a supported client to ${whatsappBusinessToolsMcp.endpoint} and approve its scopes`, 'supported-client'),
  step('Find the business and account', 'supported-client', ['businesses', 'accounts']),
  step('Onboard and register a number', 'supported-client',
    ['add_phone_number', 'send_verification_code', 'verify_phone_number', 'register_phone_number']),
  step('Create a system user token in Business Settings; the tool returns the link', 'business-settings', ['system_user_token']),
  step('Set every host value and start the Gateway host, for example with node server.mjs on port 8080', 'gateway-host'),
  // Meta checks the address as soon as it is configured, so the host must already answer with its verify token.
  step('Point webhooks at the running Gateway host', 'supported-client', ['configure_webhooks', 'subscribe_webhook']),
  step('Connect an MCP client to the Gateway host and confirm the number and templates', 'gateway', ['gateway.whatsapp_cloud.read']),
]);
// What Meta's server asks for before most of its tools work, and what its webhooks need.
const PREREQUISITES = freeze([
  'Admin access to the business',
  'A WhatsApp-enabled Meta app that you administer, connected to that business',
  'The WhatsApp Business Cloud API terms accepted for that business',
  'A public https address for the Gateway host',
]);
const RANDOM_TEXT = '32 or more random letters and digits that you choose';
// The read and send tools are Tier 2, and an HTTP host with Tier 2 on starts only with a caller token.
const HOST_ENV = freeze([
  { name: WHATSAPP_CLOUD_HOST_ENV.accessToken, value: 'The system user token' },
  { name: WHATSAPP_CLOUD_HOST_ENV.phoneNumberId, value: 'The ID of the registered number' },
  { name: WHATSAPP_CLOUD_HOST_ENV.businessAccountId, value: 'The ID of the WhatsApp Business account' },
  { name: WHATSAPP_WEBHOOK_ENV.verifyToken, value: `${RANDOM_TEXT}. Give the same text when you point the webhooks` },
  { name: WHATSAPP_WEBHOOK_ENV.appSecret, value: 'The app secret of that Meta app, from its basic settings' },
  { name: 'AGENTIC_GATEWAY_ENABLE_TIER2', value: '1' },
  { name: 'AGENTIC_GATEWAY_MCP_BEARER_TOKEN', value: `${RANDOM_TEXT}. MCP clients send it to the host` },
]);
const WEBHOOK_FIELDS = freeze(['messages', ...WHATSAPP_ACCOUNT_CHANGE_FIELDS]);
const COST_POLICY = freeze({
  paymentMethod: 'none',
  templateSends: 'off',
  note: 'Leave the account without a payment method so that billable messages are not delivered. Replies go through the message channel.',
});

function invalid(message) {
  throw Object.assign(new Error(message), { code: 'WHATSAPP_SETUP_INVALID_ORIGIN' });
}

function admitOrigin(origin) {
  if (typeof origin !== 'string' || origin.length > 255 || !/^https:\/\/[^/?#@\\\s]+\/?$/iu.test(origin) || !URL.canParse(origin)) {
    invalid('origin must be an https origin such as https://gateway.example.com');
  }
  return new URL(origin).origin;
}

/** What an operator does in a supported client, and what the Gateway host then needs. */
export function whatsappSetupHandoff(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => key !== 'origin')) {
    invalid('Only origin is accepted');
  }
  const origin = input.origin === undefined ? null : admitOrigin(input.origin);
  const at = path => origin === null ? { path } : { url: origin + path };
  return freeze({
    networkDispatched: false,
    requiresUserAction: true,
    prerequisites: PREREQUISITES,
    steps: STEPS,
    mcp: { ...at('/mcp'), callerTokenEnv: 'AGENTIC_GATEWAY_MCP_BEARER_TOKEN' },
    webhook: { ...at(WHATSAPP_WEBHOOK_PATH), topic: 'whatsapp_business_account', fields: WEBHOOK_FIELDS },
    hostEnv: HOST_ENV,
    costPolicy: COST_POLICY,
  });
}
