import type { SyncCounts } from "@spotify-to-plex/shared-types/common/sync";

/** Whether that sync found every song of the list in Plex. A list cut to its first tracks, one with no songs and a sync that counted none are never complete. */
export function isSyncComplete({ first_tracks: firstTracks, songs, found }: SyncCounts) {
    return !firstTracks && !!songs && found !== undefined && found >= songs;
}
