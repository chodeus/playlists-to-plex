import { SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeNestedSyncLogs } from "./changeNestedSyncLogs";

/** Drops a type's log entries, except those of the ids in keep. */
export function clearSyncTypeLogs(type: SyncType, keep: string[] = []) {
    changeNestedSyncLogs(type, items => items.filter(({ id }) => keep.includes(id)));
}
