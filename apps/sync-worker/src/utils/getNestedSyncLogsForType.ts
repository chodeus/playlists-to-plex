import { SyncCounts, SyncLog, SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeNestedSyncLogs } from "./changeNestedSyncLogs";
import { getNestedSyncLogs } from "./getNestedSyncLogs";

export function getNestedSyncLogsForType(syncType: SyncType) {
    const logs = getNestedSyncLogs()[syncType];
    const save = () => { changeNestedSyncLogs(syncType, () => logs) };

    const putLog = (id: string, title: string): SyncLog => {
        let itemLog = logs.find(log => log.id === id);

        if (itemLog) {
            // Restart log
            itemLog.title = title;
            itemLog.start = Date.now();
            itemLog.end = undefined;
            itemLog.error = undefined;
            itemLog.first_tracks = undefined;
            itemLog.songs = undefined;
            itemLog.found = undefined;
        } else {
            itemLog = { id, title, start: Date.now() };
            logs.push(itemLog);
        }

        save();

        return itemLog;
    };

    const logError = (item: SyncLog, error: string) => {
        item.error = error;
        item.end = Date.now();
        save();
    };

    const logComplete = (item: SyncLog, counts?: SyncCounts) => {
        Object.assign(item, counts);
        item.error = undefined;
        item.end = Date.now();
        save();
    };

    return { putLog, logError, logComplete };
}
