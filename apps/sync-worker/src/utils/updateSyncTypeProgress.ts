import { SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeSyncType } from "./changeSyncType";

export function updateSyncTypeProgress(type: SyncType, current: number, total: number) {
    changeSyncType(type, run => run && { ...run, progress: { current, total } });
}
