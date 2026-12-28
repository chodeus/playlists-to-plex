import { SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeSyncType } from "./changeSyncType";

export function completeSyncType(type: SyncType) {
    changeSyncType(type, run => run && { ...run, end: Date.now(), status: 'success', error: undefined });
}
