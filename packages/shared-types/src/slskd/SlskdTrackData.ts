// Type for missing_tracks_slskd.json (playlists job) and missing_albums_slskd.json (albums job)
export type SlskdTrackData = {
    // The track's id at its playlist's source: Spotify's, a MusicBrainz recording id from ListenBrainz, or Apple Music's
    spotify_id: string;
    artist_name: string;
    // Every credited artist, when there are more than the one above
    artists?: string[];
    track_name: string;
    album_name?: string;
    // Ties the track to its Lidarr album entry (see LidarrAlbumData); absent in lists written before it was added
    spotify_album_id?: string;
    // What a candidate file's length is checked against; absent in lists written before it was added
    duration_ms?: number;
    // What another release with the same recording is found by; absent when the source gave none, and in lists written before it was added
    isrc?: string;
};
