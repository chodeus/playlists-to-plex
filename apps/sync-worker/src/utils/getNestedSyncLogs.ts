import { getStorageDir } from '@spotify-to-plex/shared-utils/utils/getStorageDir';
import { SyncLogCollection } from "@spotify-to-plex/shared-types/common/sync";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function getNestedSyncLogs(): SyncLogCollection {
    const logsPath = join(getStorageDir(), 'sync_log.json');
    const logs: SyncLogCollection = { users: [], albums: [], playlists: [], lidarr: [], mqtt: [], slskd: [] };

    if (!existsSync(logsPath))
        return logs;

    try {
        // A file from before a part existed has no list for it
        return { ...logs, ...JSON.parse(readFileSync(logsPath, 'utf8')) as Partial<SyncLogCollection> };
    } catch {
        return logs;
    }
}
