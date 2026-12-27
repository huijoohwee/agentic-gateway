/** Limits read from Meta's message pages on 2026-12-25. Lengths count UTF-16 units. */
export declare const WHATSAPP_MESSAGE_LIMITS: Readonly<{
  text: 4096;
  buttonsText: 1024;
  listText: 4096;
  locationRequestText: 1024;
  footer: 60;
  buttons: 3;
  buttonId: 256;
  buttonTitle: 20;
  rows: 10;
  rowId: 200;
  rowTitle: 24;
  rowDescription: 72;
  menuButton: 20;
}>;

export type WhatsAppInteractiveKind = 'buttons' | 'list' | 'location-request';
export declare const WHATSAPP_INTERACTIVE_KINDS: readonly WhatsAppInteractiveKind[];

export type WhatsAppRecipient =
  | { readonly to: string; readonly recipient?: never }
  | { readonly recipient: string; readonly to?: never };

export interface WhatsAppReplyButton {
  readonly id: string;
  readonly title: string;
}

export interface WhatsAppListRow {
  readonly id: string;
  readonly title: string;
  readonly description?: string | null;
}

export interface WhatsAppButtonsContent {
  readonly text: string;
  readonly buttons: readonly WhatsAppReplyButton[];
  readonly footer?: string | null;
}

export interface WhatsAppListContent {
  readonly text: string;
  /** Label that opens the list. It is also sent as the title of the single section. */
  readonly button: string;
  readonly rows: readonly WhatsAppListRow[];
  readonly footer?: string | null;
}

export interface WhatsAppLocationRequestContent {
  readonly text: string;
}

export interface WhatsAppInteractiveContent {
  buttons: WhatsAppButtonsContent;
  list: WhatsAppListContent;
  'location-request': WhatsAppLocationRequestContent;
}

/** Thrown before dispatch. `field` names the refused field; the message never repeats its value. */
export interface WhatsAppFieldRefusal extends Error {
  readonly code: string;
  readonly field: string;
  readonly limit?: number;
}

export declare function admitWhatsAppText(
  value: unknown,
  options?: { field?: string; limit?: number; code?: string },
): string;

export declare function admitWhatsAppRecipient(input: Readonly<Record<string, unknown>>): WhatsAppRecipient;

export declare function isWhatsAppBusinessScopedId(value: unknown): boolean;

export declare function admitWhatsAppInteractive<K extends WhatsAppInteractiveKind>(
  kind: K,
  input: WhatsAppInteractiveContent[K],
): Readonly<WhatsAppInteractiveContent[K]>;

export declare function buildWhatsAppInteractive<K extends WhatsAppInteractiveKind>(
  kind: K,
  input: WhatsAppInteractiveContent[K],
): Record<string, unknown>;
