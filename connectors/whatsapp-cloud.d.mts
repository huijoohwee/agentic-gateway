import type {
  WhatsAppButtonsContent,
  WhatsAppListContent,
  WhatsAppLocationRequestContent,
} from './whatsapp-interactive.mjs';

export declare const WHATSAPP_CLOUD_PROVIDER: 'whatsapp-cloud';
export declare const WHATSAPP_CLOUD_VERSION: 'v23.0';
export declare const WHATSAPP_CLOUD_BASE_URL: string;
export declare const WHATSAPP_CLOUD_DOCS_URL: string;
export declare const WHATSAPP_CLOUD_HOST_ENV: Readonly<{
  accessToken: 'WHATSAPP_CLOUD_ACCESS_TOKEN';
  phoneNumberId: 'WHATSAPP_CLOUD_PHONE_NUMBER_ID';
  businessAccountId: 'WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID';
}>;

export declare const whatsappCloudTools: readonly string[];
export declare const whatsappCloudReadOnlyTools: readonly string[];
export declare const whatsappCloudWriteTools: readonly string[];

export interface WhatsAppCloudBindings {
  phoneNumberId?: string;
  businessAccountId?: string;
}

export interface WhatsAppCloudSendTextArguments {
  to?: string;
  recipient?: string;
  text: string;
  preview_url?: boolean;
  reply_to_message_id?: string;
}

/** Exactly one of `to` (phone number) or `recipient` (business-scoped ID, including its period). */
export interface WhatsAppCloudInteractiveTarget {
  to?: string;
  recipient?: string;
  reply_to_message_id?: string;
}

export type WhatsAppCloudSendButtonsArguments = WhatsAppCloudInteractiveTarget & WhatsAppButtonsContent;
export type WhatsAppCloudSendListArguments = WhatsAppCloudInteractiveTarget & WhatsAppListContent;
export type WhatsAppCloudRequestLocationArguments = WhatsAppCloudInteractiveTarget & WhatsAppLocationRequestContent;

export interface WhatsAppCloudSendTemplateArguments {
  to?: string;
  recipient?: string;
  template_name: string;
  language_code: string;
  components?: readonly Record<string, unknown>[];
}

export interface WhatsAppCloudListArguments {
  limit?: number;
  after?: string;
}

export interface WhatsAppCloudTemplateListArguments extends WhatsAppCloudListArguments {
  status?: string;
  category?: string;
  /** Template name. A live call returns only exact matches from the page. */
  name?: string;
}

export interface WhatsAppCloudRequestSpec {
  readonly provider: 'whatsapp-cloud';
  readonly tool: string;
  readonly readOnly: boolean;
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly headers: Readonly<Record<string, unknown>>;
  readonly body: Readonly<Record<string, unknown>> | null;
  readonly phoneNumberId: string | null;
  readonly businessAccountId: string | null;
}

export declare function describeWhatsAppCloudTool(tool: string): Readonly<{
  provider: 'whatsapp-cloud';
  tool: string;
  method: 'GET' | 'POST';
  readOnly: boolean;
  scope: 'phone-number' | 'business-account';
}>;

export declare function admitWhatsAppCloudTool(
  tool: string,
  rawArgs?: object,
  bindings?: WhatsAppCloudBindings,
): Readonly<{
  tool: string;
  readOnly: boolean;
  phoneNumberId: string | null;
  businessAccountId: string | null;
  arguments: Readonly<Record<string, unknown>>;
}>;

export declare function buildWhatsAppCloudRequest(
  tool: string,
  rawArgs?: object,
  bindings?: WhatsAppCloudBindings,
): WhatsAppCloudRequestSpec;

export declare function projectWhatsAppCloudResponse(
  tool: string,
  responsePayload: string | Record<string, unknown>,
): Readonly<Record<string, unknown>>;

/**
 * A failed HTTP response rejects with `status` set, so a caller can tell a refusal from an unknown result.
 * No value in the result and no error repeats `accessToken`. One that a request header cannot carry, for example with a
 * line break inside, is refused with `WHATSAPP_ACCESS_TOKEN_INVALID` before anything is sent.
 */
export declare function callWhatsAppCloudTool(options: {
  tool: string;
  arguments?: object;
  accessToken: string;
  phoneNumberId?: string;
  businessAccountId?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<Readonly<Record<string, unknown>>>;
