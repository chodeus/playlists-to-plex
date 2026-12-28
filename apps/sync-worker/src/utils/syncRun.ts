import { SavedItem } from "@spotify-to-plex/shared-types/spotify/SavedItem";
import { completeSyncType } from "./completeSyncType";
import { errorSyncType } from "./errorSyncType";
import { getNestedSyncLogsForType } from "./getNestedSyncLogsForType";
import { startSyncType } from "./startSyncType";
import { updateSyncTypeProgress } from "./updateSyncTypeProgress";

const nothing = () => { /* each item's own log says it */ };

/** All the items, and nothing in the job's log: for a run that nobody started and that may find nothing to do. */
export const quietRun = {
    itemsOf: (enrolled: SavedItem[]) => enrolled,
    start: nothing,
    progress: (_current: number, _total: number) => { /* nobody waits for it */ },
    complete: nothing,
    error: (_message: string) => { /* its caller logs what it throws */ }
};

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

    return {
        ...quietRun,
        itemsOf: (enrolled: SavedItem[]) => enrolled.filter(({ id }) => id === only.id),
        error: (message: string) => {
            const { putLog, logError } = getNestedSyncLogsForType(type);
            logError(putLog(only.id, only.title), message);
        }
    };
}
