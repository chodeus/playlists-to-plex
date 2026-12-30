import type { SyncCounts } from '@spotify-to-plex/shared-types/common/sync';
import { plexTargetOf } from '@spotify-to-plex/shared-types/spotify/PlexTargets';
import type { SavedItem } from '@spotify-to-plex/shared-types/spotify/SavedItem';

// Still synced now and then: Plex gives a replaced file a new key, which drops its song from the playlist
const COMPLETE_DAYS = 30;

/** An item's last completed sync. made: what madeAs() gave for it, absent while a later sync of it runs, and after one that stopped partway. */
export type CompletedSync = SyncCounts & { missing?: { slskd: unknown[] }; made?: string };

/** What a sync of the playlist makes in Plex now: its kind and its name there. */
export const madeAs = (item: Pick<SavedItem, 'title' | 'plex_target'>) => `${plexTargetOf(item)}: ${item.title}`;

/** What the last sync made in Plex, if it read the whole list and found every song of it. */
export function completeAs(last: CompletedSync | undefined) {
    if (!last || last.first_tracks || last.missing?.slskd.length !== 0)
        return;

    const { songs, found = 0, made } = last;

    return songs && found >= songs ? made : undefined;
}

/** How many days the playlist waits between its automatic syncs; complete is what completeAs() gives for its last one. */
export function syncDays(item: SavedItem, complete?: string) {
    const days = Number(item.sync_interval) || 0;

    // Changed since that sync: Plex gets the change after the playlist's own days, not after a month
    return item.monthly_when_complete && complete === madeAs(item) ? Math.max(days, COMPLETE_DAYS) : days;
}
