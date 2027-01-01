import { type FileSyncEntry } from "./contract.mjs";
export type FileSyncFilter = (key: string, entry?: FileSyncEntry) => boolean;
/**
 * `*` and `?` stay inside one path segment, `**` crosses segments. Exclusions
 * win. An empty include list means everything.
 */
export declare function createFileSyncFilter(options: {
    include?: readonly string[];
    exclude?: readonly string[];
}): FileSyncFilter;
