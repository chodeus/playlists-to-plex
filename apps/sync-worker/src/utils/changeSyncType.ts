import type { SyncType, SyncTypeLog } from "@spotify-to-plex/shared-types/common/sync";
import { changeAlone } from "@spotify-to-plex/shared-utils/utils/syncLock";
import { getSyncTypeLogs } from "./getSyncTypeLogs";
import { saveSyncTypeLogs } from "./saveSyncTypeLogs";

/** Changes a part's last run in the log, which holds the other parts' runs too: their jobs can write it at the same moment. */
export function changeSyncType(type: SyncType, change: (run?: SyncTypeLog) => SyncTypeLog | undefined) {
    changeAlone('sync_type_log', () => {
        const logs = getSyncTypeLogs();
        saveSyncTypeLogs({ ...logs, [type]: change(logs[type]) });
    });
}
