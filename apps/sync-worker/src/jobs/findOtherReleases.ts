import type { LidarrAlbumData } from "@spotify-to-plex/shared-types/lidarr/LidarrAlbumData";
import type { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";
import type { LidarrLookupResult } from "@spotify-to-plex/shared-types/musicbrainz/LidarrLookupResult";
import type { LidarrAddSettings } from "@spotify-to-plex/shared-utils/lidarr/addOrMonitorAlbum";
import { getLidarrAlbum } from "@spotify-to-plex/shared-utils/lidarr/getLidarrAlbum";
import { getLidarrTracks, type LidarrTrack } from "@spotify-to-plex/shared-utils/lidarr/getLidarrTracks";
import { lookupLidarrAlbum } from "@spotify-to-plex/shared-utils/lidarr/lookupLidarrAlbum";
import { canSearch } from "@spotify-to-plex/shared-utils/lidarr/monitorAndSearchAlbum";
import { askMusicBrainzPatiently } from "@spotify-to-plex/shared-utils/lidarr/utils/musicBrainzGet";
import { compareTitles } from "@spotify-to-plex/shared-utils/music/compareTitles";
import { canBeSameLength } from "@spotify-to-plex/shared-utils/musicbrainz/getMusicBrainzTrackIdsByIsrc";
import { getReleasesOfSong, type SongRelease } from "@spotify-to-plex/shared-utils/musicbrainz/getReleasesOfSong";
import { PLAYLISTS_STATE_FILE, readSyncState } from "../utils/syncState";
import { updateSyncTypeProgress } from "../utils/updateSyncTypeProgress";
import type { ResolvedAlbum } from "./sendToLidarr";

// Lidarr asks its metadata server for each one
const MAX_RELEASES_ASKED = 5;

/** An album that cannot bring its songs: MusicBrainz lacks it, or Lidarr keeps the release it has of it. */
type StuckAlbum = { album: LidarrAlbumData; settled?: { albumId: number; groupId: string } };

type Lidarr = { settings: LidarrAddSettings; apiKey: string };

/** The other releases to send for the playlists' missing songs that a run's own albums cannot bring: those not in MusicBrainz, and those sent that Lidarr did not search. */
export async function findOtherReleases(notInMusicBrainz: LidarrAlbumData[], sent: ResolvedAlbum[], lidarr: Lidarr, patientUntil: number) {
    const settled = sent.flatMap(({ album, lidarrAlbum, settledAlbumId }) => (settledAlbumId ? [{ album, settled: { albumId: settledAlbumId, groupId: lidarrAlbum.foreignAlbumId } }] : []));
    const stuck: StuckAlbum[] = [...notInMusicBrainz.map(album => ({ album })), ...settled];
    const searching = new Set(sent.filter(({ settledAlbumId }) => !settledAlbumId).map(({ lidarrAlbum }) => lidarrAlbum.foreignAlbumId));
    const missing = missingPlaylistSongs();
    const songs = stuck.flatMap(item => missing.filter(song => isOn(item.album, song)).map(song => ({ song, item })));
    const found: ResolvedAlbum[] = [];

    for (const [i, { song, item }] of songs.entries()) {
        updateSyncTypeProgress('lidarr', i + 1, songs.length);

        const start = Date.now();
        // One song that fails ends neither the run nor the search for the others: the next run asks again
        const other = await askMusicBrainzPatiently(patientUntil, () => findOtherRelease(song, item, searching, lidarr)).catch((e: unknown) => {
            console.error(`Could not look for "${song.track_name}" on another release: ${e instanceof Error ? e.message : String(e)}`);
        });
        if (!other)
            continue;

        const { lidarrAlbum, release: { groupId, releaseId, releaseRequired } } = other;
        searching.add(groupId);
        found.push({
            album: item.album,
            lidarrAlbum,
            release: { releaseId, releaseRequired },
            albumLog: { id: `${start}-song-${i}`, artist_name: lidarrAlbum.artist.artistName, album_name: lidarrAlbum.title, start, status: 'error', musicbrainz_album_id: groupId, musicbrainz_artist_id: lidarrAlbum.artist.foreignArtistId, for_song: song.track_name }
        });
    }

    return found;
}

/** The playlists' missing songs, each once. A saved album's are left out: there the album itself is wanted. */
function missingPlaylistSongs() {
    const songs = Object.values(readSyncState(PLAYLISTS_STATE_FILE)).flatMap(({ missing }) => missing.slskd);

    return [...new Map(songs.map(song => [song.spotify_id, song])).values()];
}

function isOn(album: LidarrAlbumData, { spotify_album_id: id }: SlskdTrackData) {
    return !!id && (id === album.spotify_album_id || id === album.musicbrainz_release_id);
}

/** The first release that Lidarr can search for the song; undefined when there is none, and when Lidarr has the song or searches one already. */
async function findOtherRelease(song: SlskdTrackData, { settled }: StuckAlbum, searching: Set<string>, { settings: { url }, apiKey }: Lidarr): Promise<{ lidarrAlbum: LidarrLookupResult; release: SongRelease } | undefined> {
    const ownTracks = settled ? await getLidarrTracks(settled.albumId, url, apiKey) : [];
    if (findSong(ownTracks, song))
        return;

    const { recordingIds, releases } = await getReleasesOfSong(song);
    if (findSong(ownTracks, song, recordingIds))
        return;

    for (const release of releases.filter(({ groupId }) => groupId !== settled?.groupId).slice(0, MAX_RELEASES_ASKED)) {
        const { groupId, releaseId, releaseRequired } = release;
        if (searching.has(groupId))
            return;

        const lidarrAlbum = await lookupLidarrAlbum(groupId, url, apiKey);
        if (!lidarrAlbum?.artist || !lidarrAlbum.releases.some(({ foreignReleaseId }) => !releaseRequired || foreignReleaseId === releaseId))
            continue;

        const inLidarr = lidarrAlbum.id ? await getLidarrAlbum(groupId, url, apiKey) : null;
        // A file of the song that Plex does not match is there already: another copy would not match either
        if (inLidarr && findSong(await getLidarrTracks(inLidarr.id, url, apiKey), song, recordingIds)?.hasFile)
            return;

        if (!inLidarr || canSearch(inLidarr, { id: releaseId, pin: false, required: releaseRequired }))
            return { lidarrAlbum, release };
    }

    return undefined;
}

/** The song among the tracks: its recording or its title, at its length. */
function findSong(tracks: LidarrTrack[], song: SlskdTrackData, recordingIds: string[] = []) {
    return tracks.find(({ title, duration, foreignRecordingId }) => canBeSameLength(duration, song.duration_ms)
        && (recordingIds.includes(foreignRecordingId) || compareTitles(title, song.track_name).match));
}
