import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';

// Only HTTP is faked: storage, the MusicBrainz cache and the unmapped list are the real ones
vi.mock('axios', () => ({
    default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), isAxiosError: (error: { isAxiosError?: boolean }) => error?.isAxiosError === true }
}));

const { syncLidarr } = await import('./lidarr');

const [HITS, SINGLE] = ['4KBAfihzXfKTlGVFeftkVZ', '59gXCMfpvxJkU8A2t49M2C'];
const [WEDDING, OUT_LOUD] = ['USCH30100008', 'GB2LD2310091'];

type Track = { title: string; duration: number; hasFile: boolean; foreignRecordingId: string };
type Album = { id: number; group: string; title: string; tracks: Track[]; anyReleaseOk: boolean; release: string; others: string[] };

const track = (title: string, hasFile: boolean, foreignRecordingId = `rec-${title}`, duration = 252_000): Track => ({ title, duration, hasFile, foreignRecordingId });
const song = (id: string, name: string, albumId: string, isrc: string, duration_ms = 252_000) => ({ spotify_id: id, artist_name: 'Artist', track_name: name, album_name: 'Any', spotify_album_id: albumId, duration_ms, isrc });
const release = (title: string, tracks = 10, types: string[] = []) => ({ id: `rel-${title}`, title, status: 'Official', 'track-count': tracks, 'release-group': { id: `rg-${title}`, title, 'secondary-types': types } });
const recording = (id: string, ...releases: object[]) => ({ recordings: [{ id, title: 'As MusicBrainz has it', length: 252_000, 'artist-credit': [{ name: 'Artist', artist: { id: 'ar', name: 'Artist' } }], releases }] });

let dir: string;
let library: Map<string, Album>;
let searches: string[];
let commands: string[];
let asked: string[];
let recordings: Record<string, object | Error>;

const write = (name: string, data: unknown) => { writeFileSync(join(dir, name), JSON.stringify(data)) };
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const inLidarr = (title: string, tracks: Track[], extra: Partial<Album> = {}) => {
    library.set(`rg-${title}`, { id: library.size + 1, group: `rg-${title}`, title, tracks, anyReleaseOk: true, release: title, others: [], ...extra });
};

/** The albums of the playlists' missing songs; one with a group is in MusicBrainz, any other is not. */
const missing = (albums: { id: string; name: string; group?: string }[], songs: object[]) => {
    write('missing_tracks_lidarr.json', albums.map(({ id, name }) => ({ artist_name: 'Artist', album_name: name, spotify_album_id: id })));
    write('album_musicbrainz_links.json', albums.filter(({ group }) => group).map(({ id, group }) => ({ spotify_album_id: id, musicbrainz_release_group_id: group, musicbrainz_artist_id: 'ar', musicbrainz_release_id: null, edition_asked: true, cached_at: Date.now() })));
    write('playlists_sync_state.json', { p1: { synced_at: 1, missing: { spotify: [], tidal: [], lidarr: [], slskd: songs } } });
};

const albumOf = ({ id, group, title, tracks, anyReleaseOk, release: selected, others }: Album) => ({
    id, foreignAlbumId: group, title, monitored: true, artistId: 1, anyReleaseOk,
    releases: [selected, ...others].map((name, i) => ({ id: i + 1, foreignReleaseId: `rel-${name}`, title: name, monitored: i === 0 })),
    statistics: { trackFileCount: tracks.filter(({ hasFile }) => hasFile).length, totalTrackCount: tracks.length }
});

const refused = (status = 400) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, headers: {} } });

/** What MusicBrainz and Lidarr answer. Lidarr's metadata has every release group asked for. */
async function answer(address: string) {
    const url = new URL(address);
    if (url.hostname === 'musicbrainz.org' && url.pathname.endsWith('/recording')) {
        const isrc = (url.searchParams.get('query') ?? '').replace('isrc:', '');
        asked.push(isrc);
        const found = recordings[isrc] ?? { recordings: [] };
        if (found instanceof Error)
            throw found;

        return { data: found };
    }

    if (url.hostname === 'musicbrainz.org' && url.pathname.endsWith('/url'))
        throw Object.assign(new Error('Request failed with status code 404'), { isAxiosError: true, response: { status: 404, headers: {} } });

    if (url.hostname === 'musicbrainz.org')
        return { data: { releases: [], 'release-groups': [] } };

    if (url.pathname.endsWith('/command'))
        return { data: [] };

    if (url.pathname.endsWith('/track'))
        return { data: [...library.values()].find(({ id }) => id === Number(url.searchParams.get('albumId')))?.tracks };

    const group = url.searchParams.get('term')?.replace('lidarr:', '') ?? url.searchParams.get('foreignAlbumId') ?? '';
    const album = library.get(group);
    if (!url.pathname.endsWith('/lookup'))
        return { data: album ? [albumOf(album)] : [] };

    const title = group.replace('rg-', '');
    if (title === 'Broken')
        throw refused();

    return { data: [{ ...(album ? albumOf(album) : { id: 0, foreignAlbumId: group, title, releases: [{ foreignReleaseId: `rel-${title}` }] }), artist: { foreignArtistId: 'ar', artistName: 'Artist' } }] };
}

async function run() {
    const state = { done: false };
    const ended = syncLidarr().finally(() => { state.done = true });
    while (!state.done)
        await vi.advanceTimersByTimeAsync(1000);

    await ended;
}

const logged = () => Object.values(read('lidarr_sync_log.json') as Record<string, { album_name: string; status: string; for_song?: string }>).map(({ album_name, status, for_song }) => ({ album_name, status, for_song }));

describe('syncLidarr with a song that its album cannot bring', () => {
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'lidarr-other-'));
        vi.stubEnv('STORAGE_DIR', dir);
        vi.stubEnv('LIDARR_API_KEY', 'key');
        write('lidarr.json', { enabled: true, url: 'http://lidarr.test', root_folder_path: '/m', quality_profile_id: 1, metadata_profile_id: 1, auto_sync: true });
        library = new Map();
        searches = [];
        commands = [];
        asked = [];
        recordings = { [WEDDING]: recording('rec-Wedding', release('Billy Idol'), release('Haunted Hits', 5, ['Compilation'])) };
        (axios.get as unknown as Mock).mockImplementation(answer);
        (axios.put as unknown as Mock).mockResolvedValue({ data: {} });
        (axios.post as unknown as Mock).mockImplementation(async (url: string, body: any) => {
            commands.push(body.name ?? `add ${body.title}`);
            if (url.endsWith('/album'))
                inLidarr(body.title, [track('Not yet', false)]);

            if (body.name === 'AlbumSearch')
                searches.push([...library.values()].find(({ id }) => id === body.albumIds[0])?.title ?? '');

            return { data: {} };
        });
        vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
        vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
        rmSync(dir, { recursive: true, force: true });
    });

    const theHits = { id: HITS, name: 'Club Hits', group: 'rg-Club Hits' };
    const wedding = song('s1', 'White Wedding', HITS, WEDDING);

    it("sends the artist's own album when the song's album is complete without it, and says which song it is for", async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
        expect(logged()).toEqual([{ album_name: 'Club Hits', status: 'success', for_song: undefined }, { album_name: 'Billy Idol', status: 'success', for_song: 'White Wedding' }]);
    });

    it('sends another release when MusicBrainz lacks the album, which stays on the "Not in MusicBrainz" list', async () => {
        recordings[OUT_LOUD] = recording('rec-Loud', release('Easy', 3));
        missing([{ id: SINGLE, name: 'Out Loud' }], [song('s2', 'Out Loud', SINGLE, OUT_LOUD)]);

        await run();

        expect(searches).toEqual(['Easy']);
        expect(logged()).toEqual([{ album_name: 'Out Loud', status: 'not_found', for_song: undefined }, { album_name: 'Easy', status: 'success', for_song: 'Out Loud' }]);
        expect(Object.values(read('lidarr_unmapped_albums.json'))).toMatchObject([{ album_name: 'Out Loud', attempts: 1 }]);
    });

    it('sends another release when Lidarr holds the album to its remix, which stays listed', async () => {
        inLidarr('Club Hits', [track('White Wedding (Remix)', false, 'rec-remix', 400_000)], { anyReleaseOk: false, release: 'White Wedding (Remix)' });
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
        expect(Object.values(read('lidarr_unmapped_albums.json'))).toMatchObject([{ album_name: 'Club Hits', stage: 'shared_album' }]);
    });

    it.each([
        ['by its title', 'White Wedding', track('White Wedding', true, 'rec-other'), []],
        ['by its title without a label', 'White Wedding, Pt. 1 - 2001 Remaster', track('White Wedding (Part 1)', true, 'rec-other'), []],
        ['by its recording', 'White Wedding', track('Weisse Hochzeit', true, 'rec-Wedding'), [WEDDING]]
    ])('sends nothing when the complete album has the song, known %s', async (_case, name, own, questions) => {
        inLidarr('Club Hits', [own]);
        missing([theHits], [song('s1', name, HITS, WEDDING)]);

        await run();

        expect(searches).toEqual([]);
        expect(asked).toEqual(questions);
    });

    // "Ring My Bell" is 3 minutes on one album and 8 on the other
    it.each([
        ['at another length', 'White Wedding', track('White Wedding', true, 'rec-Wedding', 482_000)],
        ['live', 'White Wedding', track('White Wedding (Live)', true, 'rec-live')],
        ['not live, as the song is', 'White Wedding - Live', track('White Wedding', true, 'rec-studio')]
    ])("looks further when the complete album has the song's title %s", async (_case, name, own) => {
        inLidarr('Club Hits', [own]);
        missing([theHits], [song('s1', name, HITS, WEDDING)]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
    });

    it('looks further when the version that Lidarr keeps lists the song without a file of it', async () => {
        inLidarr('Club Hits', [track('White Wedding', false, 'rec-Wedding'), track('White Wedding (Remix)', false, 'rec-remix', 400_000)], { anyReleaseOk: false, release: 'White Wedding (Remix)' });
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
    });

    it('asks nothing when the run searches the album of the song', async () => {
        inLidarr('Club Hits', [track('Rapture', true), track('White Wedding', false)]);
        missing([theHits], [wedding]);

        await run();

        expect(asked).toEqual([]);
        expect(searches).toEqual(['Club Hits']);
    });

    // Lidarr's searches hold up its refreshes for minutes, so an album added after one would not load in time
    it('adds the release for a song before the first search of the run', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits, { id: SINGLE, name: 'Easy', group: 'rg-Easy' }], [wedding]);

        await run();

        expect(commands.filter(name => name !== 'RefreshAlbum')).toEqual(['add Easy', 'add Billy Idol', 'AlbumSearch', 'AlbumSearch']);
    });

    // Its loaded tracks are the selected release's
    it.each([
        ['has Lidarr select the release with the song', 'without it', 'Hot in the City', ['Billy Idol']],
        ['leaves the release that Lidarr selected', 'with the song', 'White Wedding', []]
    ])('%s on an album it has another release of, %s', async (_case, _has, listed, selected) => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        inLidarr('Billy Idol', [track(listed, false)], { release: 'Billy Idol (US)', others: ['Billy Idol'] });
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
        const puts = (axios.put as unknown as Mock).mock.calls as [string, { releases: { title: string; monitored: boolean }[] }][];
        expect(puts.flatMap(([, sent]) => sent.releases.filter(({ monitored }) => monitored).map(({ title }) => title))).toEqual(selected);
    });

    it('passes over a release that Lidarr has complete without the song', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        inLidarr('Billy Idol', [track('Hot in the City', true)]);
        missing([theHits, { id: SINGLE, name: 'Billy Idol', group: 'rg-Billy Idol' }], [wedding]);

        await run();

        expect(searches).toEqual(['Haunted Hits']);
    });

    it('sends nothing when Lidarr has the song on another release, which Plex then does not match', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        // Twice on the album, and only the second has a file
        inLidarr('Billy Idol', [track('White Wedding', false, 'rec-Wedding'), track('White Wedding (Part 1)', true, 'rec-Wedding')]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual([]);
    });

    // The second release is the lesser choice, so the first alone would not show it
    it.each([
        ['Lidarr has a file of the song', true, []],
        ['the run searches it already', false, ['Billy Idol']]
    ])('sends no second release when, on another one, %s', async (_case, hasFile, sent) => {
        recordings[WEDDING] = recording('rec-Wedding', release('Wedding Single', 2), release('Billy Idol'));
        inLidarr('Club Hits', [track('Rapture', true)]);
        inLidarr('Billy Idol', [track('White Wedding', hasFile, 'rec-Wedding'), track('Hot in the City', hasFile)]);
        missing([theHits, { id: SINGLE, name: 'Billy Idol', group: 'rg-Billy Idol' }], [wedding]);

        await run();

        expect(searches).toEqual(sent);
    });

    // Lidarr holds one release per album
    it.each([
        ['for another song', [theHits], [wedding]],
        ['for a playlist', [theHits, { id: SINGLE, name: 'Mixes', group: 'rg-Mixes' }], []]
    ])('passes over an album that the run searches for another release of it %s', async (_case, albums, songs) => {
        const [yell, mixes] = ['USCH38300011', { id: 'rg-Mixes', title: 'Mixes' }];
        recordings[WEDDING] = recording('rec-Wedding', { ...release('Mixes'), title: 'Wedding Mixes', 'release-group': mixes });
        recordings[yell] = recording('rec-Yell', { ...release('Yell Mixes'), 'release-group': mixes }, release('Haunted Hits', 5, ['Compilation']));
        inLidarr('Club Hits', [track('Rapture', true)]);
        inLidarr('Mixes', [track('White Wedding', false)], { others: ['Yell Mixes'] });
        missing(albums, [...songs, song('s3', 'Rebel Yell', HITS, yell)]);

        await run();

        expect(searches.toSorted()).toEqual(['Haunted Hits', 'Mixes']);
    });

    it('sends the album for the song when the run has to refuse it for its own playlist entry', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits, { id: SINGLE, name: 'Billy Idol Remixes', group: 'rg-Billy Idol' }], [wedding]);
        write('album_musicbrainz_links.json', (read('album_musicbrainz_links.json') as { spotify_album_id: string }[])
            .map(link => (link.spotify_album_id === SINGLE ? { ...link, musicbrainz_release_id: 'rel-unlisted', musicbrainz_release_required: true } : link)));

        await run();

        expect(searches).toEqual(['Billy Idol']);
    });

    it('asks Lidarr for five releases of a song at most', async () => {
        const unlisted = Array.from({ length: 5 }, (_, i) => ({ ...release(`Single ${i}`, i), title: 'Remixes' }));
        recordings[WEDDING] = recording('rec-Wedding', ...unlisted.map(single => ({ ...single, id: 'rel-unlisted' })), { ...release('Sixth', 9), title: 'More Remixes', id: 'rel-Sixth' });
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [wedding]);

        await run();
        expect(searches).toEqual([]);

        recordings[WEDDING] = recording('rec-Wedding', ...unlisted.slice(1).map(single => ({ ...single, id: 'rel-unlisted' })), { ...release('Sixth', 9), title: 'More Remixes', id: 'rel-Sixth' });
        await run();
        expect(searches).toEqual(['Sixth']);
    });

    it("asks nothing for a song whose album is searched, when another Spotify album of that name is not in MusicBrainz", async () => {
        inLidarr('Club Hits', [track('Rapture', true), track('White Wedding', false)]);
        missing([theHits, { id: SINGLE, name: 'Club Hits' }], [{ ...wedding, album_name: 'Club Hits' }]);

        await run();

        expect(asked).toEqual([]);
        expect(searches).toEqual(['Club Hits']);
    });

    // The lists keep one id of an album, and a song keeps its own listing's
    it('looks for a song that ListenBrainz lists under another release of the album', async () => {
        const [listed, other, id] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'] as const;
        recordings[`rid:${id}`] = recording(id, release('Billy Idol'));
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([{ id: listed, name: 'Club Hits', group: 'rg-Club Hits' }], [{ ...song(id, 'White Wedding', other, ''), artist_name: 'Artist feat. Guest', album_name: 'Club Hits' }]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
    });

    // In the second case the lists keep the album's Spotify id, with the release that the song is listed under
    it.each([[0], [1]])("does not take another act's album of the same name for the song's own album, listed %d more times", async times => {
        const [own, other] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] as const;
        const listed = [own, SINGLE].slice(0, times + 1).map(id => ({ id, name: 'Greatest Hits', group: 'rg-Greatest Hits' }));
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([{ id: other, name: 'Greatest Hits', group: 'rg-Club Hits' }, ...listed], [{ ...song('s1', 'White Wedding', own, WEDDING), album_name: 'Greatest Hits' }]);
        write('missing_tracks_lidarr.json', (read('missing_tracks_lidarr.json') as { spotify_album_id: string }[]).map(album => ({ ...album, artist_name: album.spotify_album_id === other ? 'Another Act' : 'Artist' })));

        await run();

        expect(searches).toEqual(['Greatest Hits']);
    });

    it("goes by the album's name for a song listed without an album id", async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [{ ...wedding, spotify_album_id: undefined }]);
        await run();
        expect(asked).toEqual([]);

        missing([theHits], [{ ...wedding, spotify_album_id: undefined, album_name: 'Club Hits' }]);
        await run();
        expect(searches).toEqual(['Billy Idol']);
    });

    it("looks further when Lidarr does not have the release that the song's own album requires", async () => {
        inLidarr('Club Hits', [track('White Wedding', false)]);
        missing([theHits], [wedding]);
        write('album_musicbrainz_links.json', (read('album_musicbrainz_links.json') as object[]).map(link => ({ ...link, musicbrainz_release_id: 'rel-unlisted', musicbrainz_release_required: true })));

        await run();

        expect(searches).toEqual(['Billy Idol']);
    });

    it('looks once for a song on several playlists, by a listing with an ISRC', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [wedding]);
        const { p1 } = read('playlists_sync_state.json');
        const without = { ...p1, missing: { ...p1.missing, slskd: [{ ...wedding, isrc: undefined }] } };
        write('playlists_sync_state.json', { p0: without, p1, p2: p1, p3: without });

        await run();

        expect(asked).toEqual([WEDDING]);
        expect(searches).toEqual(['Billy Idol']);
    });

    // Busy for longer than one question keeps asking, so the first song's gives up
    it('waits a MusicBrainz outage out, and then finds the release', async () => {
        const answers = recordings[WEDDING] ?? {};
        recordings[WEDDING] = refused(503);
        setTimeout(() => { recordings[WEDDING] = answers }, 100_000);
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
        expect(console.error).not.toHaveBeenCalled();
    });

    it('searches an album once for two songs, and not again when the run already did for another song', async () => {
        const other = 'USCH38300011';
        recordings[other] = recording('rec-Yell', release('Billy Idol'));
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [wedding, song('s3', 'Rebel Yell', HITS, other)]);

        await run();
        expect(searches).toEqual(['Billy Idol']);

        searches = [];
        missing([theHits, { id: SINGLE, name: 'Billy Idol', group: 'rg-Billy Idol' }], [wedding]);
        await run();
        expect(searches).toEqual(['Billy Idol']);
    });

    // Such a release has to be pinned, and Lidarr cannot select one it does not list
    it.each([
        ['sends a release that is not its group\'s title', 'rel-Mixes', 'Mixes'],
        ["passes over it when Lidarr's metadata does not list it", 'rel-unlisted', 'Haunted Hits']
    ])('%s', async (_case, id, sent) => {
        recordings[WEDDING] = recording('rec-Wedding', { ...release('Mixes'), id, title: 'White Wedding (Shotgun Mix)' }, release('Haunted Hits', 5, ['Compilation']));
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual([sent]);
    });

    it("looks for no song of a saved album: there the album itself is wanted", async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], []);
        write('albums_sync_state.json', { [HITS]: { synced_at: 1, missing: { spotify: [], tidal: [], lidarr: [], slskd: [wedding] } } });
        write('missing_albums_slskd.json', [wedding]);

        await run();

        expect(asked).toEqual([]);
        expect(searches).toEqual([]);
    });

    it.each([
        ['MusicBrainz', refused()],
        ['Lidarr', recording('rec-Loud', release('Broken'))]
    ])('goes on to the next song when %s refuses the question for one, and logs that', async (_case, found) => {
        recordings[OUT_LOUD] = found;
        inLidarr('Club Hits', [track('Rapture', true)]);
        missing([theHits], [song('s2', 'Out Loud', HITS, OUT_LOUD), wedding]);

        await run();

        expect(console.error).toHaveBeenCalledExactlyOnceWith('Could not look for "Out Loud" on another release: Request failed with status code 400');
        expect(asked).toEqual([OUT_LOUD, WEDDING]);
        expect(searches).toEqual(['Billy Idol']);
        expect(read('sync_type_log.json').lidarr).toMatchObject({ status: 'success' });
    });
});
