import type { SpotifyUser } from "@spotify-to-plex/shared-types/spotify/SpotifyUser";

// Spotify gives no date itself: https://developer.spotify.com/personal/documentation/web-api/concepts/refresh-tokens
const LASTS_DAYS = 180;
const WARN_DAYS = 30;

/** A time as the local day that a date field holds, and back; an empty field is null. */
export const toDay = (time?: number) => time ? new Date(time).toLocaleDateString('sv-SE') : '';
export const fromDay = (day: string) => day ? new Date(`${day}T00:00`).getTime() : null;

/** By the calendar: a day is 23 or 25 hours long when the clocks change. */
function addDays(time: number, days: number) {
    const date = new Date(time);

    return date.setDate(date.getDate() + days);
}

/** When Spotify ends the account's sign-in, without a date for one connected before the app kept it, and what to say when that is soon or past. */
export function signInEnd({ name, connected_at: connectedAt, sign_in_ended: refused }: SpotifyUser, now: number) {
    const end = connectedAt && addDays(connectedAt, LASTS_DAYS);
    const date = end ? new Date(end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : undefined;
    if (refused)
        return { date: 'Ended', ended: true, warning: `Spotify ended this sign-in. Connect again as ${name}.` };

    // A day entered by hand can be wrong: only a refusal proves that the sign-in is over
    if (end && now >= end)
        return { date, ended: false, warning: `This sign-in was due to end on ${date}. Connect again as ${name}.` };

    if (end && now >= addDays(end, -WARN_DAYS))
        return { date, ended: false, warning: `Spotify ends this sign-in on ${date}. Connect again as ${name} before then.` };

    return { date, ended: false };
}
