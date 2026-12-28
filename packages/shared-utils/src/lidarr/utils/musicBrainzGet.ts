import { AsyncLocalStorage } from 'node:async_hooks';
import axios from 'axios';
import { retryAfterMs } from '@spotify-to-plex/http-client/retryAfterMs';
import { isTransientError } from './isTransientError';

// MusicBrainz asks anonymous clients to identify themselves, and answers 403 to
// a request with no agent string at all
export const USER_AGENT = 'playlists-to-plex/1.0 ( https://github.com/chodeus/playlists-to-plex )';

// MusicBrainz allows roughly one request a second per address and answers 503
// once you outrun it. Pacing lived at some call sites and not others, so an
// album needing a URL lookup and two searches fired three requests in two
// seconds and lost a quarter of a run to "unavailable"
const MIN_INTERVAL_MS = 1100;

// Without one, a MusicBrainz that stops answering holds the whole Lidarr job
const REQUEST_TIMEOUT_MS = 20_000;

// Retries of a busy answer (503 and the like), 2s/4s/8s apart; a busy MusicBrainz answers fast
const BUSY_RETRIES = 3;
// A request that got no answer at all already took up to REQUEST_TIMEOUT_MS: retry it only once,
// so a MusicBrainz that is down costs ~42s per call, not ~94s (a manual send waits on this)
const NO_ANSWER_RETRIES = 1;
const RETRY_DELAY_MS = 2000;
// An overloaded MusicBrainz refuses most requests, whoever asks, and answers the rest: a patient call goes on this long
const PATIENT_CALL_MS = 60_000;
// After a call gives up on a transient failure, later calls fail at once for this long instead of each paying again
const DOWN_FOR_MS = 2 * 60 * 1000;

let nextSlotAt = 0;
let heldUntil = 0;
let downUntil = 0;
let downError: unknown;
let answers = 0;
// Per caller: a sync started from its page shares the web server with the pages
const patientUntil = new AsyncLocalStorage<number>();

/**
 * Wait for this request's turn. The slot is claimed synchronously, before any
 * awaiting, so two callers in flight at once take consecutive slots rather than
 * both reading the same "last request" time and going out together.
 */
async function pace(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, nextSlotAt);
    nextSlotAt = slot + MIN_INTERVAL_MS;

    const wait = slot - now;
    if (wait > 0)
        await new Promise(resolve => { setTimeout(resolve, wait) });

    // A Retry-After that landed while this request waited holds it too
    if (Date.now() < heldUntil)
        return pace();
}

async function request<T>(url: string) {
    await pace();

    try {
        return await axios.get<T>(url, { headers: { 'User-Agent': USER_AGENT }, timeout: REQUEST_TIMEOUT_MS });
    } catch (error) {
        // The wait is the server's, so it holds every request, not only this one's retry
        const hold = retryAfterMs(error);
        if (hold !== undefined) {
            heldUntil = Math.max(heldUntil, Date.now() + hold);
            nextSlotAt = Math.max(nextSlotAt, heldUntil);
        }

        throw error;
    }
}

/** A GET against MusicBrainz, identified and paced; every MusicBrainz call goes through here so neither is forgotten. */
export async function musicBrainzGet<T>(url: string) {
    // The same transient error, so callers still answer "unavailable" and the job retries next run
    if (Date.now() < downUntil)
        throw downError;

    const askedAt = Date.now();

    // Paced inside the retry, so each retry takes its own slot
    for (let attempt = 0; ; attempt++) {
        try {
            const response = await request<T>(url);
            answers++;

            return response;
        } catch (error) {
            // "Nothing on file" is an answer too
            if (axios.isAxiosError(error) && error.response?.status === 404)
                answers++;

            const delay = retryDelay(error, attempt, Date.now() - askedAt);
            if (delay === undefined)
                throw giveUp(error);

            await new Promise(resolve => { setTimeout(resolve, delay) });
        }
    }
}

/** Runs `ask` with its MusicBrainz calls patient until `deadline`: for a job, since a page waits on its call. */
export function askMusicBrainzPatiently<T>(deadline: number, ask: () => Promise<T>) {
    return patientUntil.run(deadline, ask);
}

/** How many of this process's requests MusicBrainz has answered: when it grows, MusicBrainz is back, which an answer from the cache does not show. */
export function musicBrainzAnswers() {
    return answers;
}

/** How much longer calls fail at once after a give-up, in ms; 0 when MusicBrainz is being asked again. */
export function musicBrainzDownForMs() {
    return Math.max(0, downUntil - Date.now());
}

/** A transient failure that has used up its retries starts an outage; the error goes back to the caller either way. */
function giveUp(error: unknown) {
    if (isTransientError(error)) {
        downUntil = Date.now() + DOWN_FOR_MS;
        downError = error;
    }

    return error;
}

/** The wait before a failed call asks again, in ms; undefined when it gives up. */
function retryDelay(error: unknown, retries: number, askingForMs: number) {
    if (retries < retriesFor(error))
        return RETRY_DELAY_MS * 2 ** retries;

    const patient = Date.now() < (patientUntil.getStore() ?? 0) && askingForMs < PATIENT_CALL_MS;

    return patient && isTransientError(error) ? RETRY_DELAY_MS : undefined;
}

function retriesFor(error: unknown) {
    if (!isTransientError(error))
        return 0;

    return axios.isAxiosError(error) && error.response ? BUSY_RETRIES : NO_ANSWER_RETRIES;
}
