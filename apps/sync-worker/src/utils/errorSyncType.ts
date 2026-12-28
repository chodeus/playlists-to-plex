import { SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeSyncType } from "./changeSyncType";

export function errorSyncType(type: SyncType, error: string) {
    changeSyncType(type, run => run && { ...run, end: Date.now(), status: 'error', error });
}
