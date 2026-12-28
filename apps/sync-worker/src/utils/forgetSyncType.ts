import type { SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeSyncType } from "./changeSyncType";
import { clearSyncTypeLogs } from "./clearSyncTypeLogs";

/** Drops a type's last run and its log entries, as if it never ran. */
export function forgetSyncType(type: SyncType) {
    clearSyncTypeLogs(type);
    changeSyncType(type, () => { /* no run is kept */ });
}
