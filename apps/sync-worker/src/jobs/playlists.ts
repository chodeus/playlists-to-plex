import { describeHttpError } from '@spotify-to-plex/http-client/describeHttpError';
import { SearchResponse } from "@spotify-to-plex/plex-music-search/types/SearchResponse";
import { getMusicSearchConfig } from "@spotify-to-plex/music-search/functions/getMusicSearchConfig";
import { matchPlaylistTracks } from "./matchPlaylistTracks";
import { getSavedPlaylists } from "../utils/getSavedPlaylists";
import { getNestedSyncLogsForType } from "../utils/getNestedSyncLogsForType";
import { clearSyncTypeLogs } from "../utils/clearSyncTypeLogs";
import { hasNothingEnrolled } from "../utils/hasNothingEnrolled";
import { syncRun } from "../utils/syncRun";
import { arrivedSongFinder } from "../utils/arrivedSongFinder";
import { loadSpotifyData } from "../utils/loadSpotifyData";
import { loadExternalPlaylist } from "@spotify-to-plex/shared-utils/sources/loadExternalPlaylist";
import { putPlexPlaylist } from "../utils/putPlexTracks";
import { putPlexCollection } from "../utils/putPlexCollection";
import { plexItemsFor } from "../utils/plexItemsFor";
import { plexTargetOf } from "@spotify-to-plex/shared-types/spotify/PlexTargets";
import { plexSettingsForUser, withPlexConnection } from "@spotify-to-plex/plex-helpers/utils/plexSettingsFor";
import { claimItemPlaylist } from "@spotify-to-plex/plex-helpers/playlist/claimItemPlaylist";
import { getSettings } from "@spotify-to-plex/plex-config/functions/getSettings";
import { findMissingTracks } from "../utils/findMissingTracks";
import { emptyMissingLists, missingListsFor, underLastAlbum, writeMissingLists } from "../utils/missingLists";
import { PLAYLISTS_STATE_FILE, clearSyncState, openSyncState } from "../utils/syncState";
import { runExclusive, SCHEDULED_WAIT_MS } from "@spotify-to-plex/shared-utils/utils/syncLock";
import { ensurePlexConnection } from "@spotify-to-plex/plex-helpers/utils/ensurePlexConnection";
import { withoutHandMatched } from "../utils/handMatches";
import type { PlexMusicSearchConfig } from "@spotify-to-plex/plex-music-search/types/PlexMusicSearchConfig";
import type { SavedItem } from "@spotify-to-plex/shared-types/spotify/SavedItem";



/** Syncs every enrolled playlist that is due, or that misses a song Plex has now; force syncs them all, and only just that one, whatever their interval. */
export async function syncPlaylists(force = process.argv.slice(2).includes("force"), only?: SavedItem) {
    // A second start by hand while a run is going ends at once; the scheduled run, which forces nothing, waits its turn
    return runExclusive('playlists', () => runPlaylists(force, only), force ? 0 : SCHEDULED_WAIT_MS);
}

/** Whether the playlist syncs in this run: its interval has passed, or Plex now has a song that its last sync missed. */
async function isDue({ id, title, sync_interval }: SavedItem, syncState: ReturnType<typeof openSyncState>, findArrived: ReturnType<typeof arrivedSongFinder>) {
    let days = Number(sync_interval)
    if (isNaN(days))
        days = 0;

    // From the stored state: the log also holds failed syncs
    const nextSync = syncState.notDueUntil(id, days)
    if (!nextSync)
        return true;

    const song = await findArrived(syncState.missingSongs(id));
    if (song)
        console.log(`Syncing ${title} before its interval has passed: Plex now has "${song.track_name}"`)
    else
        console.log(`Next sync on: ${nextSync.toString()}`)

    return !!song;
}

async function loadSearchConfig(uri: string, token: string): Promise<PlexMusicSearchConfig> {
    const musicSearchConfig = await getMusicSearchConfig();
    if (!musicSearchConfig)
        throw new Error(`Music search config not found`)

    const { searchApproaches } = musicSearchConfig;
    if (!searchApproaches || searchApproaches.length === 0)
        throw new Error(`Search approaches not found`)

    return { uri, token, musicSearchConfig, searchApproaches };
}

async function runPlaylists(force: boolean, only?: SavedItem) {
    const thisRun = syncRun('playlists', only);
    thisRun.start();

    try {

        const { toSyncPlaylists } = getSavedPlaylists()
        // One that is not due keeps its last entry: an error stands until it syncs
        clearSyncTypeLogs('playlists', toSyncPlaylists.map(({ id }) => id));
        if (hasNothingEnrolled(toSyncPlaylists, 'playlists', 'playlists')) {
            // Same reason as the albums job: stale missing-track files would
            // keep feeding the Lidarr and slskd queues after the last playlist
            // was removed
            writeMissingLists('track', emptyMissingLists())
            clearSyncState(PLAYLISTS_STATE_FILE)

            return;
        }

        const { putLog, logError, logComplete } = getNestedSyncLogsForType('playlists')

        // A dead saved connection plex.tv no longer lists, after a new public IP say, is swapped for a listed direct one that works
        await ensurePlexConnection();
        const settings = await getSettings();
        if (!settings.uri || !settings.token)
            throw new Error("No plex connection found")

        const plexSearchConfig = await loadSearchConfig(settings.uri, settings.token);
        const syncState = openSyncState(PLAYLISTS_STATE_FILE)
        const findArrived = arrivedSongFinder(plexSearchConfig)
        const lastMissing = syncState.missingTrackIds()
        const lastLists = syncState.lastLists()

        const inRun = thisRun.itemsOf(toSyncPlaylists)

        for (let i = 0; i < inRun.length; i++) {
            // Update progress
            thisRun.progress(i + 1, inRun.length);

            const listed = inRun[i];
            if (!listed || (!force && !await isDue(listed, syncState, findArrived)))
                continue;

            // Read anew: the Plex playlist of one removed since the run began may be another item's by now
            const item = getSavedPlaylists().toSyncPlaylists.find(({ id }) => id === listed.id);
            if (!item)
                continue;

            const { id, title, uri, user } = item;
            const plexTarget = plexTargetOf(item);

            //////////////////////////////////
            // Load Plex playlist
            //////////////////////////////////
            const itemLog = putLog(id, title)

            try {

                //////////////////////////////////
                // Load Spotify Data
                //////////////////////////////////
                // Another source's playlist needs no Spotify credentials. Its loader throws on a failed read,
                // so only Spotify's can give no data below
                const external = await loadExternalPlaylist(uri)
                const data = external ?? await loadSpotifyData(uri, user)
                if (!data) {
                    logError(itemLog, `Spotify data could not be loaded`)
                    continue;
                }

                console.log(`---- Syncing ${data.title} ----`)
                // A blank saved title would leave the playlist or collection with no readable name in Plex
                const plexTitle = title?.trim() ? title : data.title

                // With the album of its last sync where Spotify gave none: a match can depend on it
                const tracks = data.tracks.map(track => underLastAlbum(track, lastLists))
                const { result, standIns, searched } = await matchPlaylistTracks(plexSearchConfig, tracks)
                const items = plexItemsFor(result, standIns)

                ////////////
                // Put plex playlist
                ////////////
                // As the Spotify user's Plex Home user when one is set: playlists are per Plex account
                if (plexTarget !== 'collection') {
                    await withPlexConnection(() => plexSettingsForUser(user), async plexConnection => {
                        // Read again on a retry: the first run may have stored the playlist it created
                        const plexPlaylist = await claimItemPlaylist(plexConnection, id)
                        await putPlexPlaylist(plexConnection, id, plexPlaylist, items, plexTitle, data.image)
                    })
                }

                ////////////
                // Handle missing tracks
                ////////////
                // A search Plex never answered says nothing about the library: that track keeps its last
                // status, and the lists are still rewritten for every other track
                const unsearched = result.filter((track: SearchResponse) => track.failed && track.result.length == 0)
                if (unsearched.length > 0)
                    console.log(`Plex or MusicBrainz did not answer for ${unsearched.length} tracks; they keep their status from the last sync`)

                const missingTracks = findMissingTracks(searched, result, lastMissing, standIns)
                if (missingTracks.length > 0)
                    console.log(`Missing ${missingTracks.length} tracks`)

                // As the server owner, whatever the Plex Home user: a collection belongs to the library, not to one user.
                // Before the record, so a failed collection is not recorded as a sync, like a failed playlist
                if (plexTarget !== 'playlist')
                    await putPlexCollection(await plexSettingsForUser(), id, items.map(({ key }) => key), plexTitle, data.image)

                const counts = { first_tracks: external?.first_tracks, songs: data.tracks.length, found: items.length }
                syncState.record(id, await missingListsFor(missingTracks), counts)

                /////////////////////////////
                // Store logs
                /////////////////////////////
                logComplete(itemLog, counts)

            } catch (e) {
                const message = e instanceof Error ? e.message : 'Unknown error';
                logError(itemLog, message)
            }

        }

        // Built from every enrolled playlist's last sync, so one skipped or failed this run keeps its
        // missing tracks; until any playlist has synced, the last lists stand
        const lists = syncState.settle(toSyncPlaylists, withoutHandMatched('track'))
        if (lists)
            writeMissingLists('track', lists)

        thisRun.complete();
    } catch (e: unknown) {
        const message = e instanceof Error ? e.message : 'Unknown error';
        thisRun.error(message);
        throw e;
    }
}



function run() {
    console.log(`Start syncing items`)
    syncPlaylists()
        .then(() => {
            console.log(`Sync complete`)
        })
        .catch((e: unknown) => {
            console.error(`Sync failed: ${describeHttpError(e)}`)
        })
}

// Only run if this file is executed directly, not when imported
// eslint-disable-next-line unicorn/prefer-module
if (require.main === module) {
    run();
}