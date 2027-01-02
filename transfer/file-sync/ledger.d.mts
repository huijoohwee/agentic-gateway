import type { FileSyncLedgerStore } from "./contract.mjs";
/** For tests. A ledger that forgets makes every run a first sync. */
export declare function createInMemoryFileSyncLedgerStore(): FileSyncLedgerStore;
