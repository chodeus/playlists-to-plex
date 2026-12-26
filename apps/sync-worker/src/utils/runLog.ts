import { SavedItem } from "@spotify-to-plex/shared-types/spotify/SavedItem";
import { completeSyncType } from "./completeSyncType";
import { errorSyncType } from "./errorSyncType";
import { getNestedSyncLogsForType } from "./getNestedSyncLogsForType";
import { startSyncType } from "./startSyncType";
import { updateSyncTypeProgress } from "./updateSyncTypeProgress";

/** Where a run says how it goes: the job's own log, or for a run of one item only that item's. The job's says how the last run of them all went. */
export function runLog(type: 'albums' | 'playlists', only?: SavedItem) {
    if (!only)
        return {
            start: () => { startSyncType(type) },
            progress: (current: number, total: number) => { updateSyncTypeProgress(type, current, total) },
            complete: () => { completeSyncType(type) },
            error: (message: string) => { errorSyncType(type, message) }
        };

    const nothing = () => { /* the item's own log says it */ };

    return {
        start: nothing,
        progress: nothing,
        complete: nothing,
        error: (message: string) => {
            const { putLog, logError } = getNestedSyncLogsForType(type);
            logError(putLog(only.id, only.title), message);
        }
    };
}
