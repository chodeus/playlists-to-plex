import { SearchResponse } from "@spotify-to-plex/plex-music-search/types/SearchResponse";

type Outcome = {
    /** Tracks that Plex refused for the playlist. */
    refused: number;
    /** Tracks that no collection holds. */
    unplaced: number;
    /** The source counts more tracks than it listed. */
    unlisted: boolean;
};

/**
 * Whether the sync read the whole list, Plex answered for every song of it, and took every song.
 * Only such a sync can stop a playlist's automatic sync: after any other, the next one repairs what this one left.
 */
export function wroteWholeList(result: SearchResponse[], standIns: ReadonlyMap<string, string>, { refused, unplaced, unlisted }: Outcome) {
    // A song that keeps its saved match while Plex does not answer counts as found, on the word of an earlier sync
    const unanswered = result.some(track => track.result.length === 0 && (!!track.failed || standIns.has(track.id)));

    return refused === 0 && unplaced === 0 && !unlisted && !unanswered;
}
