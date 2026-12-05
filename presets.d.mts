export interface PresetPin {
  revision: string;
  sourceDigest: string;
  indexDigest: string;
}

export interface PresetMetadata {
  id: string;
  slash_command: string;
  bodyDigest: string;
  [key: string]: unknown;
}

export interface SelectedPreset {
  metadata: PresetMetadata;
  prompt: string;
}

export interface PresetCatalog {
  list(): PresetMetadata[];
  select(
    key: string,
    readBody: (bodyDigest: string) => string | Promise<string>,
    options?: { signal?: AbortSignal },
  ): Promise<SelectedPreset>;
}

export function sha256Text(text: string): Promise<string>;
export function openPresetCatalog(indexText: string, pin: PresetPin): Promise<Readonly<PresetCatalog>>;
