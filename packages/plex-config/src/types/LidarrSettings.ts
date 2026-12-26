export type LidarrSettings = {
    enabled: boolean;
    url: string;
    root_folder_path: string;
    quality_profile_id: number;
    metadata_profile_id: number;
    auto_sync: boolean;
    /** Pin the edition Spotify or Apple Music has, so Lidarr imports no other; off (absent) by default. */
    pin_spotify_release?: boolean;
};
