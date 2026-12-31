import { SpotifyApi } from "@spotify/web-api-ts-sdk";
import { Track } from "@spotify-to-plex/shared-types/spotify/Track";
import { enrichTracks } from "./getSpotifyData";

export type TrackAlbum = { id: string; name: string; artist?: string; isrc?: string };

/** Spotify's album of each track, with the track's ISRC, by the track's id; a track that Spotify did not give is left out. */
export async function getTrackAlbums(trackIds: string[]): Promise<Map<string, TrackAlbum>> {
    const clientId = process.env.SPOTIFY_API_CLIENT_ID?.trim();
    const clientSecret = process.env.SPOTIFY_API_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret)
        return new Map();

    const tracks: Track[] = trackIds.map(id => ({ id, title: '', artists: [], album: '', album_id: 'unknown' }));
    await enrichTracks(SpotifyApi.withClientCredentials(clientId, clientSecret), tracks, true);

    return new Map(tracks.filter(({ album_id }) => album_id !== 'unknown')
        .map(({ id, album, album_id, album_artist, isrc }) => [id, { id: album_id, name: album, artist: album_artist, isrc }]));
}
