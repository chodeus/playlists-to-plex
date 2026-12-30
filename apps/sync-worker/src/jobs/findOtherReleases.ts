import type { LidarrAlbumData } from "@spotify-to-plex/shared-types/lidarr/LidarrAlbumData";
import type { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";
import type { LidarrLookupResult } from "@spotify-to-plex/shared-types/musicbrainz/LidarrLookupResult";
import { wantedRelease, type FoundRelease, type LidarrAddSettings } from "@spotify-to-plex/shared-utils/lidarr/addOrMonitorAlbum";
import { getLidarrAlbum } from "@spotify-to-plex/shared-utils/lidarr/getLidarrAlbum";
import { getLidarrTracks, type LidarrTrack } from "@spotify-to-plex/shared-utils/lidarr/getLidarrTracks";
import { lookupLidarrAlbum } from "@spotify-to-plex/shared-utils/lidarr/lookupLidarrAlbum";
import { isSettled } from "@spotify-to-plex/shared-utils/lidarr/monitorAndSearchAlbum";
import { sameNumberedTitle } from "@spotify-to-plex/shared-utils/music/isOtherRecording";
import { canBeSameLength } from "@spotify-to-plex/shared-utils/musicbrainz/getMusicBrainzTrackIdsByIsrc";
import { getReleasesOfSong, type SongRelease } from "@spotify-to-plex/shared-utils/musicbrainz/getReleasesOfSong";
import { isSpotifyId } from "@spotify-to-plex/shared-utils/sources/ids";
import type { AskMusicBrainz } from "../utils/patientMusicBrainz";
import { PLAYLISTS_STATE_FILE, readSyncState } from "../utils/syncState";
import { updateSyncTypeProgress } from "../utils/updateSyncTypeProgress";
import type { ResolvedAlbum } from "./sendToLidarr";

// Lidarr asks its metadata server for each one
const MAX_LOOKUPS = 5;

type Lidarr = { settings: LidarrAddSettings; apiKey: string };
type Sendable = Pick<ResolvedAlbum, 'lidarrAlbum' | 'release'>;
/** A song's own album, with what the run sends for it; nothing when MusicBrainz lacks it. */
type OwnAlbum = { album: LidarrAlbumData } & Partial<Sendable>;

/** The other releases to send for the playlists' missing songs whose own album cannot bring them: MusicBrainz lacks it, or Lidarr keeps the release it has of it. */
export async function findOtherReleases(notInMusicBrainz: LidarrAlbumData[], toSend: ResolvedAlbum[], lidarr: Lidarr, askMusicBrainz: AskMusicBrainz) {
    const missing = missingPlaylistSongs();
    const ownAlbums: OwnAlbum[] = [...notInMusicBrainz.map(album => ({ album })), ...toSend];
    const songs = ownAlbums.flatMap(own => missing.filter(song => isOn(own.album, song)).map(song => ({ song, own })));
    const found: ResolvedAlbum[] = [];

    for (const [i, { song, own }] of songs.entries()) {
        updateSyncTypeProgress('lidarr', i + 1, songs.length);

        const start = Date.now();
        const other = await askMusicBrainz(
            `${song.artist_name} - ${song.track_name}`,
            () => findOtherRelease(song, own, [...toSend, ...found], lidarr).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))),
            answer => answer instanceof Error
        );

        // One song that fails ends neither the run nor the search for the others: the next run asks again
        if (other instanceof Error)
            console.error(`Could not look for "${song.track_name}" on another release: ${other.message}`);
        else if (other)
            found.push({ ...other, album: own.album, albumLog: logFor(song, other.lidarrAlbum, start, i) });
    }

    return found;
}

function logFor(song: SlskdTrackData, { title, foreignAlbumId, artist }: LidarrLookupResult, start: number, i: number): ResolvedAlbum['albumLog'] {
    return { id: `${start}-song-${i}`, artist_name: artist.artistName, album_name: title, start, status: 'error', musicbrainz_album_id: foreignAlbumId, musicbrainz_artist_id: artist.foreignArtistId, for_song: song.track_name };
}

/** The playlists' missing songs, each once, from a listing with an ISRC if any has one. A saved album's are left out: there the album itself is wanted. */
function missingPlaylistSongs() {
    const songs = Object.values(readSyncState(PLAYLISTS_STATE_FILE)).flatMap(({ missing }) => missing.slskd);
    songs.sort((a, b) => Number(!!a.isrc) - Number(!!b.isrc));

    return [...new Map(songs.map(song => [song.spotify_id, song])).values()];
}

/** Whether the song was listed under the album. The lists keep one id of an album that other sources list under several. */
function isOn(album: LidarrAlbumData, { spotify_album_id: id, artist_name, album_name }: SlskdTrackData) {
    if (!id)
        return false;

    return id === album.spotify_album_id || id === album.musicbrainz_release_id
        || (!isSpotifyId(id) && artist_name === album.artist_name && album_name === album.album_name);
}

/** What to send for the song; undefined when its own album is searched, when Lidarr has the song or searches it on another release, and when no release is left. */
async function findOtherRelease(song: SlskdTrackData, own: OwnAlbum, sending: Sendable[], lidarr: Lidarr): Promise<Sendable | undefined> {
    const ownTracks = await keptTracks(own, lidarr);
    // A file of the song that Plex does not match is there already: another copy would not match either
    if (!ownTracks || findSong(ownTracks, song)?.hasFile)
        return;

    const { recordingIds, releases } = await getReleasesOfSong(song);
    if (findSong(ownTracks, song, recordingIds)?.hasFile)
        return;

    const candidates = await findCandidates(releases, tracks => findSong(tracks, song, recordingIds), sending, lidarr);

    for (const { groupId, ...release } of candidates.slice(0, MAX_LOOKUPS)) {
        const lidarrAlbum = await lookupLidarrAlbum(groupId, lidarr.settings.url, lidarr.apiKey);
        if (lidarrAlbum?.artist && lists(lidarrAlbum, release))
            return { lidarrAlbum, release };
    }

    return undefined;
}

/** The tracks Lidarr keeps of a song's own album: none when MusicBrainz lacks the album, undefined when the run searches it. */
async function keptTracks({ lidarrAlbum, release }: OwnAlbum, { settings, apiKey }: Lidarr) {
    if (!lidarrAlbum || !release)
        return [];

    const inLidarr = lidarrAlbum.id ? await getLidarrAlbum(lidarrAlbum.foreignAlbumId, settings.url, apiKey) : null;

    return inLidarr && isSettled(inLidarr, wantedRelease(release, settings)) ? getLidarrTracks(inLidarr.id, settings.url, apiKey) : undefined;
}

/** The releases that Lidarr can still search for a song; none when it has a file of the song on one of them, or the run searches one already. */
async function findCandidates(releases: SongRelease[], findIn: (tracks: LidarrTrack[]) => LidarrTrack | undefined, sending: Sendable[], { settings, apiKey }: Lidarr) {
    const candidates: SongRelease[] = [];

    for (const release of releases) {
        const inLidarr = await getLidarrAlbum(release.groupId, settings.url, apiKey);
        const tracks = inLidarr ? await getLidarrTracks(inLidarr.id, settings.url, apiKey) : [];
        const track = findIn(tracks);
        const canSearch = (wanted: FoundRelease) => !inLidarr || !isSettled(inLidarr, wantedRelease(wanted, settings));
        const isSearched = sending.some(item => item.lidarrAlbum.foreignAlbumId === release.groupId && lists(item.lidarrAlbum, item.release) && canSearch(item.release));
        if (track?.hasFile || isSearched)
            return [];

        // The release that Lidarr has selected can lack the song
        const candidate = { ...release, releaseRequired: release.releaseRequired || (tracks.length > 0 && !track) };
        if (canSearch(candidate))
            candidates.push(candidate);
    }

    return candidates;
}

/** Whether Lidarr's metadata has a release of the album to select: the one wanted, when no other will do. */
function lists({ releases }: LidarrLookupResult, { releaseId, releaseRequired }: FoundRelease) {
    return releases.some(({ foreignReleaseId }) => !releaseRequired || foreignReleaseId === releaseId);
}

/** The song among the tracks: its recording or its title, at its length. */
function findSong(tracks: LidarrTrack[], song: SlskdTrackData, recordingIds: string[] = []) {
    return tracks.find(({ title, duration, foreignRecordingId }) => canBeSameLength(duration, song.duration_ms)
        && (recordingIds.includes(foreignRecordingId) || sameNumberedTitle(title, song.track_name)));
}
