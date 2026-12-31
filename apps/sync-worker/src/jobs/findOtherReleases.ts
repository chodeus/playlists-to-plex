import type { LidarrAlbumData } from "@spotify-to-plex/shared-types/lidarr/LidarrAlbumData";
import type { SlskdTrackData } from "@spotify-to-plex/shared-types/slskd/SlskdTrackData";
import type { LidarrLookupResult } from "@spotify-to-plex/shared-types/musicbrainz/LidarrLookupResult";
import { wantedRelease, type FoundRelease, type LidarrAddSettings } from "@spotify-to-plex/shared-utils/lidarr/addOrMonitorAlbum";
import { getLidarrAlbum } from "@spotify-to-plex/shared-utils/lidarr/getLidarrAlbum";
import { getLidarrTracks, type LidarrTrack } from "@spotify-to-plex/shared-utils/lidarr/getLidarrTracks";
import { lookupLidarrAlbum } from "@spotify-to-plex/shared-utils/lidarr/lookupLidarrAlbum";
import { isSettled } from "@spotify-to-plex/shared-utils/lidarr/monitorAndSearchAlbum";
import { albumEdition } from "@spotify-to-plex/shared-utils/music/albumBaseTitle";
import { sameNumberedTitle } from "@spotify-to-plex/shared-utils/music/isOtherRecording";
import { canBeSameLength } from "@spotify-to-plex/shared-utils/musicbrainz/getMusicBrainzTrackIdsByIsrc";
import { getReleasesOfSong, type SongRelease } from "@spotify-to-plex/shared-utils/musicbrainz/getReleasesOfSong";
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

/** The other releases to send for the playlists' missing songs whose own album cannot bring them: MusicBrainz lacks it, Lidarr keeps the release it has of it, or Lidarr does not know the one it needs. */
export async function findOtherReleases(notInMusicBrainz: LidarrAlbumData[], toSend: ResolvedAlbum[], lidarr: Lidarr, askMusicBrainz: AskMusicBrainz) {
    const missing = missingPlaylistSongs();
    const ownAlbums: OwnAlbum[] = [...notInMusicBrainz.map(album => ({ album })), ...toSend];
    const songs = missing.flatMap(song => ownAlbumsOf(song, ownAlbums).map(own => ({ song, own })));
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

/** The albums the song was listed under: by id, else by name, as the lists keep one id of an album that other sources list under several. */
function ownAlbumsOf({ spotify_album_id: id, album_name }: SlskdTrackData, albums: OwnAlbum[]) {
    const byId = albums.filter(({ album }) => !!id && [album.spotify_album_id, album.musicbrainz_release_id].includes(id));

    return byId.length > 0 ? byId : albums.filter(({ album }) => album_name === album.album_name);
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

/** The tracks Lidarr has of a song's own album: none when MusicBrainz or Lidarr lacks it, undefined when the run searches it. */
async function keptTracks({ lidarrAlbum, release }: OwnAlbum, { settings, apiKey }: Lidarr) {
    if (!lidarrAlbum || !release)
        return [];

    const inLidarr = lidarrAlbum.id ? await getLidarrAlbum(lidarrAlbum.foreignAlbumId, settings.url, apiKey) : null;
    const isSearched = lists(lidarrAlbum, release) && !(inLidarr && isSettled(inLidarr, wantedRelease(release, settings)));
    if (isSearched)
        return;

    return inLidarr ? getLidarrTracks(inLidarr.id, settings.url, apiKey) : [];
}

/** The releases that Lidarr can still search for a song; none when it has a file of the song on one of them, or the run searches one already. */
async function findCandidates(releases: SongRelease[], findIn: (tracks: LidarrTrack[]) => LidarrTrack | undefined, sending: Sendable[], { settings, apiKey }: Lidarr) {
    const candidates: SongRelease[] = [];

    for (const release of releases) {
        const inLidarr = await getLidarrAlbum(release.groupId, settings.url, apiKey);
        const tracks = inLidarr ? await getLidarrTracks(inLidarr.id, settings.url, apiKey) : [];
        const track = findIn(tracks);
        const canSearch = (wanted: FoundRelease) => !inLidarr || !isSettled(inLidarr, wantedRelease(wanted, settings));
        const searched = sending.filter(item => item.lidarrAlbum.foreignAlbumId === release.groupId && lists(item.lidarrAlbum, item.release) && canSearch(item.release));
        if (track?.hasFile || searched.some(item => brings(item.release, release)))
            return [];

        // The release that Lidarr has selected can lack the song
        const candidate = { ...release, releaseRequired: release.releaseRequired || (tracks.length > 0 && !track) };
        // Lidarr holds one release per album: one that the run searches for another release is taken
        if (searched.length === 0 && canSearch(candidate))
            candidates.push(candidate);
    }

    return candidates;
}

/** Whether the search for a release of an album can bring the one wanted of it. */
function brings(searched: FoundRelease, wanted: FoundRelease) {
    return searched.releaseRequired ? searched.releaseId === wanted.releaseId : !wanted.releaseRequired;
}

/** Whether Lidarr's metadata has a release of the album to select: the one wanted, when no other will do. */
function lists({ releases }: LidarrLookupResult, { releaseId, releaseRequired }: FoundRelease) {
    return releases.some(({ foreignReleaseId }) => !releaseRequired || foreignReleaseId === releaseId);
}

/** The song among the tracks: its recording or its title, at its length. An album can have it twice: the one with a file counts. */
function findSong(tracks: LidarrTrack[], song: SlskdTrackData, recordingIds: string[] = []) {
    const found = tracks.filter(({ title, duration, foreignRecordingId }) => canBeSameLength(duration, song.duration_ms)
        && (recordingIds.includes(foreignRecordingId) || isSameSong(title, song.track_name)));

    return found.find(({ hasFile }) => hasFile) ?? found[0];
}

/** Whether two titles name one song: edition labels do not count, but a live version is another song. */
function isSameSong(a: string, b: string) {
    return sameNumberedTitle(a, b) && albumEdition(a).live === albumEdition(b).live;
}
