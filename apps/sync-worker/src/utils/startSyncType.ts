import { SyncType } from "@spotify-to-plex/shared-types/common/sync";
import { changeSyncType } from "./changeSyncType";

export function startSyncType(type: SyncType) {
    changeSyncType(type, () => ({ type, start: Date.now(), status: 'running' }));
}
