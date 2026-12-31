export type LidarrSyncLog = {
    id: string;
    artist_name: string;
    album_name: string;
    spotify_album_id?: string;
    start: number;
    end?: number;
    status: 'success' | 'error' | 'not_found';
    error?: string;
    musicbrainz_album_id?: string;
    musicbrainz_artist_id?: string;
    // The playlist song this album was sent for, when the song's own album could not bring it
    for_song?: string;
};
