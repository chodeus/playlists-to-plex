import { search } from "@spotify-to-plex/plex-music-search/functions/search";
import { PlexMusicSearchConfig } from "@spotify-to-plex/plex-music-search/types/PlexMusicSearchConfig";
import { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";

/** The first of the songs that Plex has now; undefined when it has none, or did not answer. */
export async function arrivedSong(config: PlexMusicSearchConfig, songs: SlskdTrackData[]): Promise<SlskdTrackData | undefined> {
    for (const song of songs) {
        const { spotify_id: id, artist_name: artist, track_name: title, album_name: album, duration_ms } = song;
        // Only looks: the sync it starts searches again with all that the source says of the song, and saves the match
        const [found] = await search(config, [{ id, title, artists: [artist], album, duration_ms }]);
        if (found && found.result.length > 0)
            return song;
    }

    return undefined;
}
