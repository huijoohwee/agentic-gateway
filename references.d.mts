export type ReferenceKind = 'guideline' | 'schema' | 'route-dictionary' | 'command-catalog' | 'skill';
export type ReferenceRouteStatus = 'metadata-only' | 'runtime-declared';

export interface ReferenceRoute {
  token: string;
  status: ReferenceRouteStatus;
}

export interface ReferenceEntry {
  id: string;
  kind: ReferenceKind;
  owner: string;
  path: string;
  revisionKind: 'git-commit';
  revision: string;
  digest: string;
  version: string | null;
  aliases: string[];
  routes: ReferenceRoute[];
}

export interface ReferencePin {
  indexDigest: string;
  ownersDigest?: string;
  browseDigest?: string;
}

export interface SelectedReference {
  metadata: ReferenceEntry;
  bytes: Uint8Array;
}

export interface ReferenceIndex {
  list(): ReferenceEntry[];
  select(
    key: string,
    readBody: (entry: ReferenceEntry) => string | Uint8Array | Promise<string | Uint8Array>,
    options?: { signal?: AbortSignal },
  ): Promise<SelectedReference>;
}

export function openReferenceIndex(indexText: string, pin: ReferencePin): Promise<Readonly<ReferenceIndex>>;
