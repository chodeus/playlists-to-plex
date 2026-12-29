import { addItemsToPlaylist } from "@spotify-to-plex/plex-helpers/playlist/addItemsToPlaylist";
import { getPlaylistItemKeys } from "@spotify-to-plex/plex-helpers/playlist/getPlaylistItemKeys";
import { putPlaylistPoster } from "@spotify-to-plex/plex-helpers/playlist/putPlaylistPoster";
import { removeItemsFromPlaylist } from "@spotify-to-plex/plex-helpers/playlist/removeItemsFromPlaylist";
import { storePlaylist } from "@spotify-to-plex/plex-helpers/playlist/storePlaylist";
import { updatePlaylist } from "@spotify-to-plex/plex-helpers/playlist/updatePlaylist";
import { getPlexUri } from "@spotify-to-plex/plex-helpers/utils/getPlexUri";
import { Playlist } from "@spotify-to-plex/shared-types/plex/Playlist";
import { PlaylistItem } from "@spotify-to-plex/plex-helpers/PlaylistItem";
import { PlexConnection } from "@spotify-to-plex/plex-helpers/utils/plexSettingsFor";
import { addPlaylist } from "@spotify-to-plex/plex-config/functions/addPlaylist";

/** Writes the playlist in Plex. Gives how many of the tracks the playlist misses after it: those Plex refused, and those it took without adding them. */
export async function putPlexPlaylist(settings: PlexConnection, id: string, plexPlaylist: Playlist | undefined | null, plexTracks: PlaylistItem[], title: string, thumb: string) {
    let refused: string[] = [];
    let written: string | undefined;
    const [firstItem] = plexTracks;
    if (firstItem) {
        if (plexPlaylist) {
            console.log(`Update existing playlist`);
            // Rewriting empties the playlist until every add lands, so skip it when nothing changed
            const current = await getPlaylistItemKeys(settings, plexPlaylist.ratingKey);
            const unchanged = current.length == plexTracks.length && current.every((key, index) => key == plexTracks[index]?.key);
            if (!unchanged) {
                await removeItemsFromPlaylist(settings, plexPlaylist.ratingKey, []);
                refused = await addItemsToPlaylist(settings, plexPlaylist.ratingKey, plexTracks);
                written = plexPlaylist.ratingKey;
            }

            if (plexPlaylist.title != title && title)
                await updatePlaylist(settings, plexPlaylist.ratingKey, { title });

            try {
                await putPlaylistPoster(settings, plexPlaylist.ratingKey, thumb)
            } catch (_e) {
                console.log(`* Could not update poster image`)
            }
        } else {
            console.log(`Create new playlist`);
            const uri = getPlexUri(settings, firstItem.key, firstItem.source);
            const playlistId = await storePlaylist(settings, title, uri);
            // Recorded before the adds, so a failed add cannot leave a playlist the next sync creates again
            await addPlaylist({ type: 'playlist', id, plex: playlistId });
            // storePlaylist already added the first track
            refused = await addItemsToPlaylist(settings, playlistId, plexTracks.slice(1));
            written = playlistId;

            try {
                await putPlaylistPoster(settings, playlistId, thumb)
            } catch (_e) {
                console.log(`** Could not update poster image`)
            }
        }
    }

    logRefused(refused);

    return written === undefined ? 0 : Math.max(refused.length, await notHeld(settings, written, plexTracks));
}

// Plex can answer an add with success and leave the track out, as it does for a key it no longer has
async function notHeld(settings: PlexConnection, playlistId: string, plexTracks: PlaylistItem[]) {
    try {
        const held = new Set(await getPlaylistItemKeys(settings, playlistId));

        return new Set(plexTracks.map(({ key }) => key).filter(key => !held.has(key))).size;
    } catch (_e) {
        // The playlist is written all the same; only that it holds every track is not known
        console.log(`* Could not read the playlist back`);

        return 1;
    }
}

function logRefused(keys: string[]) {
    if (keys.length > 0)
        console.log(`* Plex refused ${keys.length} track(s): ${keys.join(', ')}`);
}
