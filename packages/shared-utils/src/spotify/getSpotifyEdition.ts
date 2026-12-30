import { SpotifyApi } from "@spotify/web-api-ts-sdk";
import { describeHttpError } from "@spotify-to-plex/http-client/describeHttpError";
import { withRetry } from "../lidarr/utils/withRetry";
import { isRateLimitError } from "./getSpotifyData";
import { isNotFound } from "./getSpotifyPlaylist";

const REQUEST_TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 2000;
// Spotify can refuse an app for hours past its limit: asking on for every album would only prolong that
const QUIET_AFTER_LIMIT_MS = 60 * 60 * 1000;
const QUIET_AFTER_FAILURE_MS = 2 * 60 * 1000;

let client: SpotifyApi | undefined;
let quietUntil = 0;

/** Spotify's edition of an album: its barcode, without leading zeros, and what to check a release found by it against. */
export type SpotifyEdition = { barcode: string; title: string; artists: string[]; trackCount: number };

/** Asks Spotify for its edition of the album, none without a barcode, and whether it is a single, as Spotify calls an EP too. `answered` is false when Spotify did not say: it may have one. */
export async function getSpotifyEdition(albumId: string): Promise<{ edition?: SpotifyEdition; single?: boolean; answered: boolean }> {
    const clientId = process.env.SPOTIFY_API_CLIENT_ID?.trim();
    const clientSecret = process.env.SPOTIFY_API_CLIENT_SECRET?.trim();
    // With no key to ask with, the next run could not ask either
    if (!clientId || !clientSecret)
        return { answered: true };

    if (Date.now() < quietUntil)
        return { answered: false };

    try {
        client ??= SpotifyApi.withClientCredentials(clientId, clientSecret);
        const { albums } = client;
        const album = await withRetry(() => inTime(albums.get(albumId)), RETRY_DELAY_MS, 1, isBriefFailure);
        const single = album.album_type === 'single';
        const upc = album.external_ids?.upc?.trim() ?? '';
        const barcode = upc.replace(/^0+/, '');
        if (!/^\d{7,14}$/.test(upc) || !barcode)
            return { single, answered: true };

        return { edition: { barcode, title: album.name, artists: album.artists.map(artist => artist.name), trackCount: album.total_tracks }, single, answered: true };
    } catch (error: unknown) {
        if (isNotFound(error))
            return { answered: true };

        quietUntil = Date.now() + (isRateLimitError(error) ? QUIET_AFTER_LIMIT_MS : QUIET_AFTER_FAILURE_MS);
        console.log(`Spotify did not give the barcode of album ${albumId}: ${describeHttpError(error)}`);

        return { answered: false };
    }
}

/** A dropped connection, or a 5xx for the album: the SDK's plain errors, which isTransientError() does not know. Never a rate limit. */
function isBriefFailure(error: unknown) {
    return error instanceof TypeError || (error instanceof Error && /^Unrecognised response code: 5\d\d\b/.test(error.message));
}

/** The SDK gives its token request no time limit, and takes none for it. */
function inTime<T>(answer: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new Error('no answer in time')) }, REQUEST_TIMEOUT_MS);
    });

    return Promise.race([answer, limit]).finally(() => { clearTimeout(timer) });
}
