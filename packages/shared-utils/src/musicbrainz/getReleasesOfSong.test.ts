import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('../lidarr/utils/musicBrainzGet', () => ({ musicBrainzGet: vi.fn() }));

const { musicBrainzGet } = await import('../lidarr/utils/musicBrainzGet');
const { getReleasesOfSong } = await import('./getReleasesOfSong');

const getMock = musicBrainzGet as unknown as Mock;
const credit = (...ids: string[]) => ids.map(id => ({ name: id, artist: { id, name: id } }));
const group = (id: string, title: string, ...types: string[]) => ({ id, title, ...(types.length > 0 && { 'secondary-types': types }) });
const media = (length?: number) => [{ track: [{ id: 't', length }] }];
const song = (extra: object) => ({ spotify_id: '6cOlkQOhPS6hRYWZDTREW2', artist_name: 'Singer', track_name: 'Song', ...extra });
const releasesOf = async (extra: object) => {
    const answer = await getReleasesOfSong(song(extra));

    return answer.releases;
};
const groupsOf = async (extra: object) => {
    const releases = await releasesOf(extra);

    return releases.map(({ groupId }) => groupId);
};

// As MusicBrainz answers for each song, cut down to the releases that differ
const BILLY = 'ar-billy';
const WHITE_WEDDING = {
    recordings: [
        { id: 'rec-intro', title: 'Song', length: 70_266, 'artist-credit': credit(BILLY), releases: [{ id: 'rel-intro', title: 'Intro', status: 'Official', 'track-count': 1, 'release-group': group('rg-intro', 'Intro'), media: media(70_266) }] },
        {
            id: 'rec-wedding', title: 'Song', length: 252_226, 'artist-credit': credit(BILLY), releases: [
                { id: 'rel-haunted', title: 'Haunted Hits', status: 'Official', 'track-count': 5, 'release-group': group('rg-haunted', 'Haunted Hits', 'Compilation'), media: media(252_000) },
                { id: 'rel-boot', title: 'Live Boot', status: 'Bootleg', 'track-count': 2, 'release-group': group('rg-boot', 'Live Boot'), media: media(251_520) },
                { id: 'rel-pseudo', title: '反逆の歴史', status: 'Pseudo-Release', 'track-count': 3, 'release-group': group('rg-pseudo', 'Pseudo') },
                { id: 'rel-none', title: 'No Status', 'track-count': 1, 'release-group': group('rg-none', 'No Status'), media: media(252_000) },
                { id: 'rel-club', title: 'Club Hits', status: 'Official', 'track-count': 4, 'artist-credit': credit('ar-various'), 'release-group': group('rg-club', 'Club Hits'), media: media(252_000) },
                { id: 'rel-idol-a', title: 'Billy Idol', status: 'Official', 'track-count': 26, 'artist-credit': credit(BILLY), 'release-group': group('rg-idol', 'Billy Idol'), media: media(252_133) },
                { id: 'rel-idol-b', title: 'Billy Idol', status: 'Official', 'track-count': 10, 'release-group': group('rg-idol', 'Billy Idol'), media: media(252_560) }
            ]
        }
    ]
};

describe('getReleasesOfSong', () => {
    beforeEach(() => {
        getMock.mockReset();
    });

    it("gives the artist's album before a compilation, one release per group, and leaves out what is not official, by others or another length", async () => {
        getMock.mockResolvedValue({ data: WHITE_WEDDING });

        expect(await getReleasesOfSong(song({ isrc: 'us-ch3-01-00008', duration_ms: 252_320 }))).toEqual({
            recordingIds: ['rec-wedding'],
            releases: [
                { groupId: 'rg-idol', releaseId: 'rel-idol-b', releaseRequired: false },
                { groupId: 'rg-haunted', releaseId: 'rel-haunted', releaseRequired: false }
            ]
        });
        expect(getMock.mock.calls).toEqual([['https://musicbrainz.org/ws/2/recording?query=isrc:USCH30100008&fmt=json&limit=25']]);
    });

    // One recording, 482 s on one album and 543 s on the other
    it("asks for ListenBrainz's recording by its id, and takes only the release that has it at the song's length", async () => {
        const id = '2eb69be1-9ab1-444d-a097-7032f61a8b62';
        getMock.mockResolvedValue({
            data: {
                recordings: [{
                    id, title: 'Song', length: 543_200, 'artist-credit': credit('ar-god'), releases: [
                        { id: 'rel-wound', title: 'All Wound Up…', status: 'Official', 'track-count': 11, 'release-group': group('rg-wound', 'All Wound Up…'), media: media(482_000) },
                        { id: 'rel-god', title: 'Godsmack', status: 'Official', 'track-count': 12, 'release-group': group('rg-god', 'Godsmack'), media: media(543_200) }
                    ]
                }]
            }
        });

        expect(await groupsOf({ spotify_id: id, duration_ms: 543_200 })).toEqual(['rg-god']);
        expect(await groupsOf({ spotify_id: id, duration_ms: 482_000 })).toEqual(['rg-wound']);
        expect(getMock.mock.calls[0]?.[0]).toContain(`query=rid:${id}&`);
    });

    it("goes by the recording's length where a release does not say its own", async () => {
        const release = (id: string, tracks?: object[]) => ({ id, title: id, status: 'Official', 'release-group': group(id, id), media: tracks });
        getMock.mockResolvedValue({ data: { recordings: [{ id: 'rec', title: 'Song', length: 70_266, 'artist-credit': credit('ar'), releases: [release('no-media'), release('no-length', media())] }] } });

        expect(await getReleasesOfSong(song({ isrc: 'USCH30100008', duration_ms: 252_320 }))).toEqual({ recordingIds: [], releases: [] });
        expect(await groupsOf({ isrc: 'USCH30100008', duration_ms: 70_000 })).toEqual(['no-length', 'no-media']);
    });

    it('takes a release that shares one of the artists of the recording', async () => {
        const release = { id: 'rel-easy', title: 'Easy', status: 'Official', 'track-count': 3, 'artist-credit': credit('ar-cairo', 'ar-dogger'), 'release-group': group('rg-easy', 'Easy'), media: media(180_689) };
        getMock.mockResolvedValue({ data: { recordings: [{ id: 'rec', title: 'Song', length: 180_689, 'artist-credit': credit('ar-cairo', 'ar-turno'), releases: [release] }] } });

        expect(await groupsOf({ isrc: 'GB2LD2310091', duration_ms: 180_689 })).toEqual(['rg-easy']);
    });

    // MusicBrainz has some ISRCs on another act's song too
    it.each([
        ['its title and other artists', 'Song (2001 remaster)', 'Someone', ['rec']],
        ['its artist and another title', 'Lied', 'Singer', ['rec']],
        ['neither', 'Lied', 'Someone', []]
    ])('of a recording with the ISRC and %s', async (_case, title, artist, recordingIds) => {
        const release = { id: 'rel', title: 'Album', status: 'Official', 'release-group': group('rg', 'Album') };
        getMock.mockResolvedValue({ data: { recordings: [{ id: 'rec', title, 'artist-credit': credit(artist), releases: [release] }] } });

        const answer = await getReleasesOfSong(song({ isrc: 'GB2LD2310091' }));

        expect(answer.recordingIds).toEqual(recordingIds);
        expect(answer.releases).toHaveLength(recordingIds.length);
    });

    // As MusicBrainz answers for "KANDEN"
    it.each([
        ['sort name', { 'sort-name': 'Yonezu, Kenshi' }],
        ['alias', { aliases: [{ name: '요네즈 켄시' }, { name: 'Kenshi Yonezu' }] }]
    ])("takes a recording in another script by its artist's %s", async (_case, names) => {
        getMock.mockResolvedValue({ data: { recordings: [{ id: 'rec', title: '感電', 'artist-credit': [{ name: '米津玄師', artist: { id: 'ar', name: '米津玄師', ...names } }] }] } });

        expect(await getReleasesOfSong(song({ isrc: 'JPU902001234', artist_name: 'Kenshi Yonezu', track_name: 'KANDEN' }))).toEqual({ recordingIds: ['rec'], releases: [] });
    });

    // Searched with any release, Lidarr would take the original single, without the song
    it("requires a release that is not its group's title, and prefers one that is", async () => {
        const silence = { id: 'rel-2004', title: 'Silence 2004', status: 'Official', 'track-count': 2, 'release-group': group('rg-silence', 'Silence') };
        const angel = { id: 'rel-angel', title: 'Angel', status: 'Official', 'track-count': 6, 'release-group': group('rg-angel', 'Angel') };
        const original = { id: 'rel-silence', title: 'Silence', status: 'Official', 'track-count': 9, 'release-group': group('rg-silence', 'Silence') };
        const answers = (...releases: object[]) => getMock.mockResolvedValue({ data: { recordings: [{ id: 'rec', title: 'Song', 'artist-credit': credit('ar'), releases }] } });
        const isrc = 'CAN119800132';

        answers(silence, angel);
        expect(await releasesOf({ isrc })).toEqual([{ groupId: 'rg-angel', releaseId: 'rel-angel', releaseRequired: false }, { groupId: 'rg-silence', releaseId: 'rel-2004', releaseRequired: true }]);

        answers(silence, original);
        expect(await releasesOf({ isrc })).toEqual([{ groupId: 'rg-silence', releaseId: 'rel-silence', releaseRequired: false }]);
    });

    it('asks nothing for a song with no usable ISRC', async () => {
        const none = { recordingIds: [], releases: [] };

        expect(await getReleasesOfSong(song({}))).toEqual(none);
        expect(await getReleasesOfSong(song({ isrc: 'nope OR isrc:*' }))).toEqual(none);
        expect(getMock).not.toHaveBeenCalled();
    });

    it('tells an unanswered question from an answer with nothing in it', async () => {
        getMock.mockResolvedValueOnce({ data: {} });
        expect(await groupsOf({ isrc: 'GB2LD2310091' })).toEqual([]);

        getMock.mockRejectedValueOnce(new Error('503'));
        await expect(getReleasesOfSong(song({ isrc: 'GB2LD2310091' }))).rejects.toThrow('503');
    });
});
