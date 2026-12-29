import type { PLEX_TARGETS } from "./PlexTargets"

export type SavedItem = {
    type: "spotify-album" | "spotify-playlist" | "plex-media"
    uri: string
    id: string
    title: string
    image: string

    // @Todo: Private user syncing
    user?: string;

    label?: string
    sync?: boolean
    sync_interval?: string
    /** A playlist's automatic sync stops once Plex has every song of it; Sync now still runs it */
    stop_when_complete?: boolean
    plex_target?: typeof PLEX_TARGETS[number]
    /** Added because an account played it, not by the user */
    played?: true
}