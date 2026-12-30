import type { LidarrAlbumData } from "@spotify-to-plex/shared-types/lidarr/LidarrAlbumData";
import type { LidarrSyncLog } from "@spotify-to-plex/shared-types/lidarr/LidarrSyncLog";
import type { LidarrLookupResult } from "@spotify-to-plex/shared-types/musicbrainz/LidarrLookupResult";
import { addToLidarr, pinAndSearch, type AddOrMonitorOutcome, type FoundRelease, type LidarrAddSettings } from "@spotify-to-plex/shared-utils/lidarr/addOrMonitorAlbum";
import { recheckMusicBrainzRelease } from "@spotify-to-plex/shared-utils/lidarr/getMusicBrainzIds";
import { clearMissingFromMusicBrainz, clearUnmapped, recordListing, updateUnmappedAlbums } from "@spotify-to-plex/shared-utils/lidarr/unmappedAlbums";
import { waitForRefreshes } from "@spotify-to-plex/shared-utils/lidarr/waitForRefreshes";
import { updateSyncTypeProgress } from "../utils/updateSyncTypeProgress";

// For the whole run: searches already in Lidarr's queue can hold its refreshes up for most of an hour
const REFRESH_WAIT_MS = 60 * 60_000;
const OTHER_EDITION_MESSAGE = 'Not searched: this run already sent another edition of this album, and Lidarr holds one release per album';

/** An album looked up in MusicBrainz and Lidarr; sending it finishes its log, and sets settledAlbumId as its outcome has it. */
export type ResolvedAlbum = { album: LidarrAlbumData; albumLog: LidarrSyncLog; lidarrAlbum: LidarrLookupResult; release: FoundRelease; settledAlbumId?: number };

/** Sends the albums and returns their finished logs: every add first, since Lidarr's searches take minutes and hold up its refreshes. */
export async function sendToLidarr(resolved: ResolvedAlbum[], settings: LidarrAddSettings, apiKey: string) {
    const artistAlbums = albumsByArtist(resolved);
    // A release no other will do pins its album before another Spotify album of it is searched with any release
    const albums = [...resolved].sort((a, b) => Number(!!b.release.releaseRequired) - Number(!!a.release.releaseRequired));

    const added = new Map<ResolvedAlbum, AddOrMonitorOutcome['result']>();
    const deadline = Date.now() + REFRESH_WAIT_MS;
    let sent = 0;

    for (const round of onePerArtist(albums)) {
        for (const item of round) {
            updateSyncTypeProgress('lidarr', ++sent, albums.length);

            const { lidarrAlbum, release } = item;
            const outcome = await addToLidarr(lidarrAlbum, release, settings, apiKey, artistAlbums.get(lidarrAlbum.artist.foreignArtistId)).catch(failed);
            if (outcome.ok)
                added.set(item, outcome.result);
            else
                await finish(item, outcome);
        }

        if (round.some(item => added.has(item) && !item.lidarrAlbum.id))
            await waitForRefreshes(settings.url, apiKey, deadline);
    }

    await searchAdded(added, settings, apiKey);

    return albums.map(({ albumLog }) => albumLog);
}

/** Pins and searches the added albums. Of an album's editions a run searches the first only: a second pin would make Lidarr refuse what the first search downloads. */
async function searchAdded(added: Map<ResolvedAlbum, AddOrMonitorOutcome['result']>, settings: LidarrAddSettings, apiKey: string) {
    let searched = 0;
    const editions = new Map<string, string>();

    for (const [item, result] of added) {
        updateSyncTypeProgress('lidarr', ++searched, added.size);

        const { lidarrAlbum: { foreignAlbumId }, release: { releaseId, releaseRequired } } = item;
        const searchedEdition = editions.get(foreignAlbumId);
        if (releaseId && !releaseRequired && searchedEdition && searchedEdition !== releaseId) {
            await finish(item, { result, ok: true, message: OTHER_EDITION_MESSAGE });
            continue;
        }

        const outcome = await pinAndSearch(item.lidarrAlbum, item.release, settings, apiKey, result).catch(failed);
        await finish(item, outcome);
        // Not a different recording: past its pin Lidarr must refuse the album's other releases, which lists them
        if (releaseId && !releaseRequired && outcome.ok)
            editions.set(foreignAlbumId, releaseId);
    }
}

/** The release groups sent per Lidarr artist, a required release's aside. */
function albumsByArtist(albums: ResolvedAlbum[]) {
    const byArtist = new Map<string, string[]>();
    // Its pin monitors a required release's group: named, the group would be monitored with any release before it
    const required = new Set(albums.filter(({ release }) => release.releaseRequired).map(({ lidarrAlbum }) => lidarrAlbum.foreignAlbumId));

    for (const { lidarrAlbum } of albums.filter(({ lidarrAlbum }) => !required.has(lidarrAlbum.foreignAlbumId)))
        byArtist.set(lidarrAlbum.artist.foreignArtistId, [...byArtist.get(lidarrAlbum.artist.foreignArtistId) ?? [], lidarrAlbum.foreignAlbumId]);

    return byArtist;
}

/** The albums in rounds of one per artist: Lidarr drops an artist's refresh while another is queued or running, and may then never load the album. */
function onePerArtist(albums: ResolvedAlbum[]) {
    const rounds: ResolvedAlbum[][] = [];
    const perArtist = new Map<string, number>();

    for (const item of albums) {
        const { foreignArtistId } = item.lidarrAlbum.artist;
        const round = perArtist.get(foreignArtistId) ?? 0;
        perArtist.set(foreignArtistId, round + 1);
        (rounds[round] ??= []).push(item);
    }

    return rounds;
}

/** An error ends its album only, not the run. */
const failed = (error: unknown): AddOrMonitorOutcome => ({ result: 'failed', ok: false, message: error instanceof Error ? error.message : 'Unknown error' });

/** Finishes the album's log, and its row on the "Not in MusicBrainz" list. */
async function finish(item: ResolvedAlbum, outcome: AddOrMonitorOutcome) {
    const { album, albumLog } = item;
    item.settledAlbumId = outcome.settledAlbumId;

    // Another release sent for a song says nothing about the song's own album, which keeps its row
    const { ok, result, message } = albumLog.for_song ? outcome : await updateListing(album, outcome).then(() => outcome, failed);

    albumLog.status = ok ? 'success' : 'error';
    if (result === 'not_found')
        albumLog.status = 'not_found';

    albumLog.error = message;
    albumLog.end = Date.now();
}

async function updateListing(album: LidarrAlbumData, { ok, listing, releaseNotListed }: AddOrMonitorOutcome) {
    if (releaseNotListed)
        await recheckMusicBrainzRelease(album.spotify_album_id, album.album_name);

    // Listed when Lidarr cannot take it, dropped once it has; a failure says nothing about Lidarr, only that MusicBrainz has it
    if (listing)
        updateUnmappedAlbums(list => recordListing(list, album, listing));
    else if (ok)
        updateUnmappedAlbums(list => clearUnmapped(list, album.spotify_album_id));
    else
        updateUnmappedAlbums(list => clearMissingFromMusicBrainz(list, album.spotify_album_id));
}
