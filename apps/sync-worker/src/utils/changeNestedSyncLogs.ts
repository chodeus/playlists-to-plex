import type { SyncLog, SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeAlone } from "@spotify-to-plex/shared-utils/utils/syncLock";
import { getNestedSyncLogs } from "./getNestedSyncLogs";
import { saveNestedSyncLogs } from "./saveNestedSyncLogs";

/** Changes a part's items in the log, which holds the other parts' items too: their jobs can write it at the same moment. */
export function changeNestedSyncLogs(type: SyncType, change: (items: SyncLog[]) => SyncLog[]) {
    changeAlone('sync_log', () => {
        const logs = getNestedSyncLogs();
        saveNestedSyncLogs({ ...logs, [type]: change(logs[type]) });
    });
}
