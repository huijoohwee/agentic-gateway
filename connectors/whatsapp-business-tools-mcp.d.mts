export declare const whatsappBusinessToolsMcp: Readonly<{
  endpoint: 'https://mcp.facebook.com/whatsapp_business_tools';
  docs: string;
  status: 'beta';
  supportedClients: readonly string[];
  scopes: readonly string[];
  /** `gateway` is the Gateway tool that covers the provider tool, or null. */
  tools: readonly Readonly<{ tool: string; gateway: string | null }>[];
  asOf: string;
}>;

export interface WhatsAppSetupStep {
  readonly title: string;
  readonly where: 'supported-client' | 'business-settings' | 'gateway-host' | 'gateway';
  readonly tools: readonly string[];
}

export interface WhatsAppSetupHandoff {
  readonly networkDispatched: false;
  readonly requiresUserAction: true;
  readonly steps: readonly WhatsAppSetupStep[];
  readonly webhook: Readonly<{ topic: 'whatsapp_business_account'; fields: readonly string[] } & ({ url: string } | { path: string })>;
  /** Environment variable names only. */
  readonly hostEnv: readonly string[];
  readonly costPolicy: Readonly<{ paymentMethod: 'none'; templateSends: 'off'; note: string }>;
}

export declare function whatsappSetupHandoff(input?: { origin?: string }): WhatsAppSetupHandoff;
