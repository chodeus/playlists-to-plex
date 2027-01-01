import { join } from "node:path"
import { getStorageDir } from "../utils/getStorageDir"
import { writeJsonFileAtomic } from "../utils/writeJsonFileAtomic"
import { readCacheFile } from "./readCacheFile"

export type MusicBrainzAlbumCache = {
    // The id the album was looked up by (see LidarrAlbumData)
    spotify_album_id: string;
    musicbrainz_release_group_id: string;
    musicbrainz_artist_id: string;
    // null: the lookup named no release; absent: cached before releases were kept
    musicbrainz_release_id?: string | null;
    // absent: cached before it was kept
    musicbrainz_release_required?: boolean;
    // absent: cached before a store's edition was looked for by barcode, and kept for Apple Music
    edition_asked?: true;
    cached_at: number; // Unix timestamp
}

type MusicBrainzAlbumMiss = {
    spotify_album_id: string;
    cached_at: number;
}

// Long enough that a compilation MusicBrainz will never carry stops costing two
// requests every night, short enough that a release added later is still found
const MISS_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** Whether what a lookup did not find still stands: a miss, or an album found without its store's release. */
export const isRecentMiss = (cachedAt: number) => Date.now() - cachedAt < MISS_TTL_MS;

export function getMusicBrainzCache() {
    //////////////////////////////////////
    // Handling cached MusicBrainz links
    //////////////////////////////////////
    const path = join(getStorageDir(), 'album_musicbrainz_links.json')
    let all = readCacheFile<MusicBrainzAlbumCache>(path)

    // Misses live in their own file so a miss can never be read as a mapping,
    // and so deleting them is a matter of deleting one file
    const missPath = join(getStorageDir(), 'album_musicbrainz_misses.json')
    let misses = readCacheFile<MusicBrainzAlbumMiss>(missPath)

    /**
     * Whether a lookup for this album recently completed and found nothing.
     * Only ever set for a search that actually answered - never for one that
     * failed - so an unreachable MusicBrainz cannot become a lasting miss
     */
    const hasRecentMiss = (spotifyAlbumId: string) => {
        const miss = misses.find(item => item.spotify_album_id === spotifyAlbumId)

        return !!miss && isRecentMiss(miss.cached_at)
    }

    /** Removes this entry, and none saved for its album since it was read */
    const drop = ({ spotify_album_id, cached_at }: MusicBrainzAlbumCache) => {
        all = all.filter(item => item.spotify_album_id !== spotify_album_id || item.cached_at !== cached_at)

        writeJsonFileAtomic(path, all)
    }

    const addMiss = (spotifyAlbumId: string) => {
        misses = misses.filter(item => item.spotify_album_id !== spotifyAlbumId)
        misses.push({ spotify_album_id: spotifyAlbumId, cached_at: Date.now() })

        writeJsonFileAtomic(missPath, misses)
    }

    /**
     * Get cached MusicBrainz data for a Spotify album
     * @param spotifyAlbumId - The Spotify album ID to lookup
     * @returns The cached MusicBrainz data or undefined if not found
     */
    const get = (spotifyAlbumId: string): MusicBrainzAlbumCache | undefined => {
        return all.find(item => item.spotify_album_id === spotifyAlbumId)
    }

    /**
     * Add or update MusicBrainz cache entry
     * Deduplicates by spotify_album_id
     * @param entry - The MusicBrainz cache entry to add/update
     */
    const add = (entry: Omit<MusicBrainzAlbumCache, 'cached_at'>) => {
        // Remove existing entry if present (deduplication)
        all = all.filter(item => item.spotify_album_id !== entry.spotify_album_id)

        // Add new entry with timestamp
        const cacheEntry: MusicBrainzAlbumCache = {
            ...entry,
            cached_at: Date.now()
        }

        all.push(cacheEntry)

        // Write to file
        writeJsonFileAtomic(path, all)
    }

    /**
     * Add multiple MusicBrainz cache entries at once
     * Deduplicates by spotify_album_id
     * @param entries - Array of MusicBrainz cache entries to add/update
     */
    const addBatch = (entries: Omit<MusicBrainzAlbumCache, 'cached_at'>[]) => {
        const timestamp = Date.now()

        // Create a set of new spotify_album_ids for efficient deduplication
        const newSpotifyIds = new Set(entries.map(e => e.spotify_album_id))

        // Remove existing entries that will be replaced
        all = all.filter(item => !newSpotifyIds.has(item.spotify_album_id))

        // Add new entries with timestamp
        const cacheEntries: MusicBrainzAlbumCache[] = entries.map(entry => ({
            ...entry,
            cached_at: timestamp
        }))

        all.push(...cacheEntries)

        // Write to file
        writeJsonFileAtomic(path, all)
    }

    return { path, all, get, add, addBatch, hasRecentMiss, addMiss, drop }
}
