export interface SaveFilePickerHandle {
  name?: string
  createWritable(): Promise<{write(blob: Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void>}>
}
type FileType = {description: string; accept: Record<string, string[]>}
type PickerHost = {showSaveFilePicker?(options: {suggestedName: string; types: FileType[]}): Promise<SaveFilePickerHandle>}
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
type WorkspaceImportArtifacts = {mdRelPath: string; anchorMapRelPath: string; reportRelPath: string}
export type WorkspaceDocsResponse<Index = unknown> = {ok: true; index: Index} | {ok: false; error: string}
export type WorkspaceBinaryImportResponse = {ok: true; docId: string; name: string; artifacts: WorkspaceImportArtifacts} | {ok: false; error: string}
export type WorkspaceDocumentResponse<Meta = unknown, AnchorMap = unknown> =
  | {ok: true; docId: string; meta: Meta | null; markdown: string; anchorMap: AnchorMap}
  | {ok: false; error: string}
export function openSaveFilePickerHandle(suggestedName: string, options: FileType, host?: PickerHost): Promise<SaveFilePickerHandle | '' | null>
export function writeBlobToFileHandle(handle: SaveFilePickerHandle, blob: Blob): Promise<boolean>
export function saveBlobWithPicker(blob: Blob, suggestedName: string, options: FileType, host?: PickerHost): Promise<string | null>
export function encodeHeaderText(value: unknown): string
export function listWorkspaceDocuments<Index = unknown>(options: {
  docsEndpoint: string
  outputDirRel?: string | null
  fetchImpl?: FetchLike
}): Promise<WorkspaceDocsResponse<Index>>
export function importWorkspaceBinary(options: {
  file: File | Blob
  importEndpoint: string
  outputDirRel?: string | null
  fetchImpl?: FetchLike
  contentType?: string
  fileNameHeader?: string
}): Promise<WorkspaceBinaryImportResponse>
export function fetchWorkspaceDocument<Meta = unknown, AnchorMap = unknown>(options: {
  docId: string
  docEndpoint: string | ((docId: string) => string)
  outputDirRel?: string | null
  signal?: AbortSignal
  fetchImpl?: FetchLike
}): Promise<WorkspaceDocumentResponse<Meta, AnchorMap>>
export function downloadBlob(blob: Blob, filename: string, doc?: Document): void
export function importWithFallback<T>(options: {
  primary?: () => T | Promise<T>
  fallback: () => T | Promise<T>
  accepts(result: T): boolean
  recover?(error: unknown): boolean
}): Promise<T>
