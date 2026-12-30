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
    /** Once Plex has every song of a playlist, its automatic sync waits 30 days, or its own interval if longer */
    monthly_when_complete?: boolean
    plex_target?: typeof PLEX_TARGETS[number]
    /** Added because an account played it, not by the user */
    played?: true
}