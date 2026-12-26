import { describeHttpError } from "@spotify-to-plex/http-client/describeHttpError";
import type { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";
import { compareTitles } from "@spotify-to-plex/shared-utils/music/compareTitles";
import { syncArrivedPlaylists } from "./playlists";

export type ImportedAlbum = { artist: string; titles: string[] };

// Plex lists an album within seconds of its import, and one check serves several imports in a row
export const QUIET_MS = 2 * 60_000;

let imported: ImportedAlbum[] = [];
let timer: NodeJS.Timeout | undefined;

/** Syncs the playlists that miss a song of this album, once two minutes have passed without another import. */
export function checkArrivalsSoon(album: ImportedAlbum) {
    imported.push(album);
    clearTimeout(timer);
    timer = setTimeout(() => {
        const albums = imported;
        imported = [];
        syncArrivedPlaylists(song => albums.some(one => mayHold(one, song))).catch((error: unknown) => {
            console.error(`Could not check for songs that arrived in Plex: ${describeHttpError(error)}`);
        });
    }, QUIET_MS);
}

/** Loose on purpose: Plex's own answer decides, and this only spares it the songs that cannot be there. */
function mayHold({ artist, titles }: ImportedAlbum, { artist_name, artists = [artist_name], track_name }: SlskdTrackData) {
    return artists.some(name => isClose(name, artist)) || titles.some(title => isClose(title, track_name));
}

function isClose(a: string, b: string) {
    const { match, contains, similarity } = compareTitles(a, b, true);

    return match || contains || similarity > 0.6;
}
