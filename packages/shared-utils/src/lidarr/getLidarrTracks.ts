import axios from 'axios';
import { LIDARR_TIMEOUT_MS } from './utils/lidarrTimeout';
import { withRetry } from './utils/withRetry';

export type LidarrTrack = {
    title: string;
    // In milliseconds
    duration: number;
    hasFile: boolean;
    foreignRecordingId: string;
};

/** The tracks of an album's selected release, by Lidarr's id of the album; a failed request throws instead. */
export async function getLidarrTracks(albumId: number, lidarrUrl: string, apiKey: string): Promise<LidarrTrack[]> {
    const baseUrl = lidarrUrl.endsWith('/') ? lidarrUrl.slice(0, -1) : lidarrUrl;

    const response = await withRetry(
        () => axios.get<LidarrTrack[]>(`${baseUrl}/api/v1/track?albumId=${albumId}`, {
            headers: {
                'X-Api-Key': apiKey
            },
            timeout: LIDARR_TIMEOUT_MS
        })
    );

    return response.data ?? [];
}
