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

const step = (title, where, tools) => ({ title, where, tools: tools.map(name => name.startsWith('gateway.') ? name : `whatsapp_biz_${name}`) });
const STEPS = freeze([
  step('Find the business and account', 'supported-client', ['businesses', 'accounts']),
  step('Onboard and register a number', 'supported-client',
    ['add_phone_number', 'send_verification_code', 'verify_phone_number', 'register_phone_number']),
  step('Point webhooks at the Gateway host', 'supported-client', ['configure_webhooks', 'subscribe_webhook']),
  step('Create a system user token', 'business-settings', ['system_user_token']),
  step('Bind the host values', 'gateway-host', []),
  step('Confirm the number and templates', 'gateway', ['gateway.whatsapp_cloud.read']),
]);
const HOST_ENV = freeze([...Object.values(WHATSAPP_CLOUD_HOST_ENV), ...Object.values(WHATSAPP_WEBHOOK_ENV)]);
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
  const where = input.origin === undefined ? { path: WHATSAPP_WEBHOOK_PATH } : { url: admitOrigin(input.origin) + WHATSAPP_WEBHOOK_PATH };
  return freeze({
    networkDispatched: false,
    requiresUserAction: true,
    steps: STEPS,
    webhook: { ...where, topic: 'whatsapp_business_account', fields: WEBHOOK_FIELDS },
    hostEnv: HOST_ENV,
    costPolicy: COST_POLICY,
  });
}
