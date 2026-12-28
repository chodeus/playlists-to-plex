import { search } from "@spotify-to-plex/plex-music-search/functions/search";
import { PlexMusicSearchConfig } from "@spotify-to-plex/plex-music-search/types/PlexMusicSearchConfig";
import { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";

// One song's search can fail by itself; this many in a row mean that Plex is down, and each one waits out its timeouts
const MAX_UNANSWERED = 3;

/** Finds the first of some songs that Plex has now. One serves a whole run, so that a song several playlists miss is searched once. */
export function arrivedSongFinder(config: PlexMusicSearchConfig) {
    const arrived = new Map<string, boolean>();
    let unanswered = 0;

    const hasArrived = async (song: SlskdTrackData) => {
        const { spotify_id: id, artist_name: artist, artists = [artist], track_name: title, album_name: album, duration_ms } = song;
        // Only looks: the sync it starts searches again with all that the source says of the song, and saves the match
        const [found] = await search(config, [{ id, title, artists, album, duration_ms }]);
        unanswered = found?.failed ? unanswered + 1 : 0;

        return !!found && found.result.length > 0;
    };

    return async (songs: SlskdTrackData[]) => {
        for (const song of songs) {
            if (unanswered >= MAX_UNANSWERED)
                break;

            const known = arrived.get(song.spotify_id) ?? await hasArrived(song);
            arrived.set(song.spotify_id, known);
            if (known)
                return song;
        }

        return null;
    };
}
