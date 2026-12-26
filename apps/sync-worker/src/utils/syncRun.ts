import { SavedItem } from "@spotify-to-plex/shared-types/spotify/SavedItem";
import { completeSyncType } from "./completeSyncType";
import { errorSyncType } from "./errorSyncType";
import { getNestedSyncLogsForType } from "./getNestedSyncLogsForType";
import { startSyncType } from "./startSyncType";
import { updateSyncTypeProgress } from "./updateSyncTypeProgress";

/** Which items a run takes and which log it writes: all of them and the job's own, or one item and that item's. */
export function syncRun(type: 'albums' | 'playlists', only?: SavedItem) {
    if (!only)
        return {
            itemsOf: (enrolled: SavedItem[]) => enrolled,
            start: () => { startSyncType(type) },
            progress: (current: number, total: number) => { updateSyncTypeProgress(type, current, total) },
            complete: () => { completeSyncType(type) },
            error: (message: string) => { errorSyncType(type, message) }
        };

    const nothing = () => { /* the item's own log says it */ };

    return {
        itemsOf: (enrolled: SavedItem[]) => enrolled.filter(({ id }) => id === only.id),
        start: nothing,
        progress: nothing,
        complete: nothing,
        error: (message: string) => {
            const { putLog, logError } = getNestedSyncLogsForType(type);
            logError(putLog(only.id, only.title), message);
        }
    };
}
