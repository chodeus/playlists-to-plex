import { describeHttpError } from "@spotify-to-plex/http-client/describeHttpError";
import type { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";
import { foldedWords } from "@spotify-to-plex/shared-utils/music/foldedWords";
import { isSyncRunning } from "@spotify-to-plex/shared-utils/utils/syncLock";
import { syncArrivedPlaylists } from "./playlists";

export type ImportedAlbum = { artist: string; titles: string[] };

// One check serves several imports in a row, but a long row of them does not hold it back
export const QUIET_MS = 2 * 60_000;
export const MAX_WAIT_MS = 15 * 60_000;
// Plex lists an album within seconds of its import
const LISTED_MS = 60_000;

let waiting: (ImportedAlbum & { at: number })[] = [];
let timer: NodeJS.Timeout | undefined;

/** Syncs the playlists that miss a song of this album, two minutes after the last import or 15 after the first. */
export function checkArrivalsSoon(album: ImportedAlbum) {
    waiting.push({ ...album, at: Date.now() });
    checkIn(Math.min(QUIET_MS, waiting[0]!.at + MAX_WAIT_MS - Date.now()));
}

function checkIn(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(check, ms);
}

function check() {
    // A full sync would skip its playlists while this holds their lock, and the nightly run's message would leave out what failed
    if (['all', 'playlists', 'albums', 'users'].some(isSyncRunning)) {
        checkIn(QUIET_MS);

        return;
    }

    const now = Date.now();
    const listed = waiting.filter(({ at }) => now - at >= LISTED_MS);
    waiting = waiting.filter(({ at }) => now - at < LISTED_MS);
    if (waiting.length > 0)
        checkIn(QUIET_MS);

    syncArrivedPlaylists(songsOf(listed)).catch((error: unknown) => {
        console.error(`Could not check for songs that arrived in Plex: ${describeHttpError(error)}`);
    });
}

/** Whether a song may be on one of these albums, by its artist or its title. Loose: Plex's answer decides, this only spares it the other songs. */
function songsOf(albums: ImportedAlbum[]) {
    const byArtist = new Set(albums.map(({ artist }) => foldedWords(artist)));
    const byTitle = new Set(albums.flatMap(({ titles }) => titles.map(plainTitle)));

    return ({ artist_name, artists = [artist_name], track_name }: SlskdTrackData) => (
        artists.some(artist => byArtist.has(foldedWords(artist))) || byTitle.has(plainTitle(track_name))
    );
}

/** A title without what follows it: "Song (feat. X)" and "Song - Live" are both "song". */
function plainTitle(title: string) {
    return foldedWords(title.split(/\s[–—-]\s|[([]/)[0]!) || foldedWords(title);
}
