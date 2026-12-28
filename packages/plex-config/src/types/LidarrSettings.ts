export type LidarrSettings = {
    enabled: boolean;
    url: string;
    root_folder_path: string;
    quality_profile_id: number;
    metadata_profile_id: number;
    auto_sync: boolean;
    /** Pin the edition Spotify or Apple Music has, where Lidarr lists it and has no files of the album yet; off (absent) by default. */
    pin_spotify_release?: boolean;
};
