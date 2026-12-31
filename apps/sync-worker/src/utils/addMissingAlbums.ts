import { isSpotifyId } from "@spotify-to-plex/shared-utils/sources/ids";
import { getTrackAlbums, type TrackAlbum } from "@spotify-to-plex/shared-utils/spotify/getTrackAlbums";
import { isSyncRunning } from "@spotify-to-plex/shared-utils/utils/syncLock";
import { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";
import { MissingLists, writeMissingLists } from "./missingLists";
import { PLAYLISTS_STATE_FILE, readSyncState, rewriteSyncState } from "./syncState";

// A Spotify song whose playlist was read while Spotify limited the app
const hasNoAlbum = (song: SlskdTrackData) => song.spotify_album_id === 'unknown' && isSpotifyId(song.spotify_id);

/** Asks Spotify again for the album of each missing song that came without one, and lists those albums for Lidarr. */
export async function addMissingAlbums() {
    const songs = Object.values(readSyncState(PLAYLISTS_STATE_FILE)).flatMap(({ missing }) => missing.slskd.filter(hasNoAlbum));
    if (songs.length === 0)
        return;

    const albums = await getTrackAlbums([...new Set(songs.map(song => song.spotify_id))]);
    console.log(`Spotify gave the album of ${albums.size} songs that were listed without one`);
    // A running sync writes the lists itself, over any change made now; the next run asks again
    if (isSyncRunning('playlists'))
        return;

    const lists = rewriteSyncState(PLAYLISTS_STATE_FILE, missing => withAlbums(missing, albums));
    if (lists)
        writeMissingLists('track', lists);
}

/** One playlist's lists with the albums found; undefined when none of them is for a song of it. */
function withAlbums(missing: MissingLists, albums: Map<string, TrackAlbum>): MissingLists | undefined {
    const lidarr = [...missing.lidarr];
    const slskd = missing.slskd.map(song => {
        const album = hasNoAlbum(song) ? albums.get(song.spotify_id) : undefined;
        if (!album)
            return song;

        lidarr.push({ artist_name: album.artist?.trim() || song.artist_name, album_name: album.name, spotify_album_id: album.id });

        return { ...song, album_name: album.name, spotify_album_id: album.id, isrc: song.isrc ?? album.isrc };
    });

    return lidarr.length === missing.lidarr.length ? undefined : { ...missing, lidarr, slskd };
}
