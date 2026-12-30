import type { SlskdTrackData } from '@spotify-to-plex/shared-types/slskd/SlskdTrackData';
import { musicBrainzGet } from '../lidarr/utils/musicBrainzGet';
import { needsThisRelease } from '../music/isOtherRecording';
import { plainIsrc } from '../music/plainIsrc';
import { isMusicBrainzId } from '../sources/ids';
import { canBeSameLength } from './getMusicBrainzTrackIdsByIsrc';

type Credits = { artist: { id: string } }[];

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

type Recording = { id: string; length?: number; 'artist-credit'?: Credits; releases?: Release[] };

/** A release group that has the song, and the release of it that does; releaseRequired when no other release of the group will do. */
export type SongRelease = { groupId: string; releaseId: string; releaseRequired: boolean };

/** The official releases of a playlist's song by its own artists, one per release group, best first; throws when MusicBrainz does not answer. */
export async function getReleasesOfSong({ spotify_id, isrc, duration_ms }: SlskdTrackData): Promise<{ recordingIds: string[]; releases: SongRelease[] }> {
    const query = recordingQuery(spotify_id, isrc);
    if (!query)
        return { recordingIds: [], releases: [] };

    const { data } = await musicBrainzGet<{ recordings?: Recording[] }>(`https://musicbrainz.org/ws/2/recording?query=${query}&fmt=json&limit=25`);

    // Labels put one ISRC on a radio edit and the album cut alike; the length tells them apart
    const recordings = (data.recordings ?? []).filter(({ length }) => canBeSameLength(length, duration_ms));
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

/** Official, by an artist of the recording, and with the song at its length: a compilation by several artists has none of its artists. */
function isCandidate(release: Release, recording: Recording, durationMs?: number) {
    const artists = new Set(recording['artist-credit']?.map(({ artist }) => artist.id));
    const sameArtist = release['artist-credit']?.some(({ artist }) => artists.has(artist.id)) ?? true;
    // The search lists only the recording's own tracks; their length can differ from release to release
    const tracks = (release.media ?? []).flatMap(({ track = [] }) => track);

    return release.status === 'Official' && sameArtist && (tracks.length === 0 || tracks.some(({ length }) => canBeSameLength(length, durationMs)));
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
