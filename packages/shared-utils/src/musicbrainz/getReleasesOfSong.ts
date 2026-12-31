import type { SlskdTrackData } from '@spotify-to-plex/shared-types/slskd/SlskdTrackData';
import { musicBrainzGet } from '../lidarr/utils/musicBrainzGet';
import { creditedNames } from '../lidarr/validateMusicBrainzMatch';
import { compareTitles } from '../music/compareTitles';
import { needsThisRelease, sameNumberedTitle } from '../music/isOtherRecording';
import { plainIsrc } from '../music/plainIsrc';
import { isMusicBrainzId } from '../sources/ids';
import { canBeSameLength } from './getMusicBrainzTrackIdsByIsrc';

type Credits = { name?: string; artist: { id: string; name?: string; 'sort-name'?: string; aliases?: { name: string }[] } }[];

type Release = {
    id: string;
    title: string;
    status?: string;
    // Left out when it is the recording's
    'artist-credit'?: Credits;
    'track-count'?: number;
    'release-group': { id: string; title: string; 'secondary-types'?: string[] };
    media?: { track?: { length?: number }[] }[];
};

type Recording = { id: string; title: string; length?: number; 'artist-credit'?: Credits; releases?: Release[] };

/** A release group that has the song, and the release of it that does; releaseRequired when no other release of the group will do. */
export type SongRelease = { groupId: string; releaseId: string; releaseRequired: boolean };

/** The official releases of a playlist's song by its own artists, one per release group, best first; throws when MusicBrainz does not answer. */
export async function getReleasesOfSong(song: SlskdTrackData): Promise<{ recordingIds: string[]; releases: SongRelease[] }> {
    const { spotify_id, isrc, duration_ms } = song;
    const query = recordingQuery(spotify_id, isrc);
    if (!query)
        return { recordingIds: [], releases: [] };

    const { data } = await musicBrainzGet<{ recordings?: Recording[] }>(`https://musicbrainz.org/ws/2/recording?query=${query}&fmt=json&limit=25`);

    const recordings = (data.recordings ?? []).filter(recording => hasLength(recording, duration_ms) && (isMusicBrainzId(spotify_id) || isSong(recording, song)));
    const releases = recordings.flatMap(recording => (recording.releases ?? []).filter(release => isCandidate(release, recording, duration_ms)));

    return { recordingIds: recordings.map(({ id }) => id), releases: bestPerGroup(releases) };
}

/** What finds the song's recordings: its ISRC, or the recording id that ListenBrainz lists a song by. */
function recordingQuery(id: string, isrc?: string) {
    if (isMusicBrainzId(id))
        return `rid:${id}`;

    const plain = plainIsrc(isrc);

    return plain ? `isrc:${plain}` : undefined;
}

/** Whether the recording has the song's title or one of its artists: MusicBrainz has some ISRCs on another act's song. */
function isSong({ title, 'artist-credit': credits }: Recording, { track_name, artist_name, artists = [artist_name] }: SlskdTrackData) {
    // The artist's own name can be in another script, such as "米津玄師" for "Kenshi Yonezu"
    const otherNames = (credits ?? []).flatMap(({ artist }) => [artist['sort-name'] ?? '', ...(artist.aliases ?? []).map(({ name }) => name)]);

    return sameNumberedTitle(title, track_name) || [...creditedNames(credits), ...otherNames].some(name => artists.some(artist => compareTitles(name, artist).similarity >= 0.8));
}

/** Whether the recording, or a release of it, has the song's length: labels put one ISRC on a radio edit and the album cut alike. */
function hasLength(recording: Recording, durationMs?: number) {
    return [recording.length, ...(recording.releases ?? []).flatMap(release => lengthsOn(release, recording))].some(length => canBeSameLength(length, durationMs));
}

/** The lengths a release has the recording at, which can differ from release to release; the recording's own where it does not say. */
function lengthsOn({ media = [] }: Release, recording: Recording) {
    // The search lists only the recording's own tracks
    const tracks = media.flatMap(({ track = [] }) => track);

    return tracks.length > 0 ? tracks.map(({ length = recording.length }) => length) : [recording.length];
}

/** Official, by an artist of the recording, and with the song at its length: a compilation by several artists has none of its artists. */
function isCandidate(release: Release, recording: Recording, durationMs?: number) {
    const artists = new Set(recording['artist-credit']?.map(({ artist }) => artist.id));
    const sameArtist = release['artist-credit']?.some(({ artist }) => artists.has(artist.id)) ?? true;

    return release.status === 'Official' && sameArtist && lengthsOn(release, recording).some(length => canBeSameLength(length, durationMs));
}

/** One release per group: the artist's own albums and singles before compilations and the like, then the fewest tracks. */
function bestPerGroup(releases: Release[]): SongRelease[] {
    const ranked = releases.map(release => ({
        groupId: release['release-group'].id,
        releaseId: release.id,
        releaseRequired: needsThisRelease(release, release['release-group'].title),
        special: !!release['release-group']['secondary-types']?.length,
        tracks: release['track-count'] ?? Number.MAX_SAFE_INTEGER
    }));
    // By id last, so each night picks the same one
    ranked.sort((a, b) => Number(a.special) - Number(b.special) || Number(a.releaseRequired) - Number(b.releaseRequired) || a.tracks - b.tracks || a.releaseId.localeCompare(b.releaseId));

    return ranked
        .filter(({ groupId }, i) => ranked.findIndex(other => other.groupId === groupId) === i)
        .map(({ groupId, releaseId, releaseRequired }) => ({ groupId, releaseId, releaseRequired }));
}
