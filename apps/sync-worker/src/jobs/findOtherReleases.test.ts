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
type Album = { id: number; group: string; title: string; tracks: Track[]; anyReleaseOk: boolean; release: string };

const track = (title: string, hasFile: boolean, foreignRecordingId = `rec-${title}`, duration = 252_000): Track => ({ title, duration, hasFile, foreignRecordingId });
const song = (id: string, name: string, albumId: string, isrc: string, duration_ms = 252_000) => ({ spotify_id: id, artist_name: 'Artist', track_name: name, album_name: 'Any', spotify_album_id: albumId, duration_ms, isrc });
const release = (title: string, tracks = 10, types: string[] = []) => ({ id: `rel-${title}`, title, status: 'Official', 'track-count': tracks, 'release-group': { id: `rg-${title}`, title, 'secondary-types': types } });
const recording = (id: string, ...releases: object[]) => ({ recordings: [{ id, length: 252_000, 'artist-credit': [{ artist: { id: 'ar' } }], releases }] });

let dir: string;
let library: Map<string, Album>;
let searches: string[];
let asked: string[];
let recordings: Record<string, object | Error>;

const write = (name: string, data: unknown) => { writeFileSync(join(dir, name), JSON.stringify(data)) };
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const inLidarr = (title: string, tracks: Track[], extra: Partial<Album> = {}) => {
    library.set(`rg-${title}`, { id: library.size + 1, group: `rg-${title}`, title, tracks, anyReleaseOk: true, release: title, ...extra });
};

/** The albums of the playlists' missing songs; one with a group is in MusicBrainz, any other is not. */
const missing = (albums: { id: string; name: string; group?: string }[], songs: object[]) => {
    write('missing_tracks_lidarr.json', albums.map(({ id, name }) => ({ artist_name: 'Artist', album_name: name, spotify_album_id: id })));
    write('album_musicbrainz_links.json', albums.filter(({ group }) => group).map(({ id, group }) => ({ spotify_album_id: id, musicbrainz_release_group_id: group, musicbrainz_artist_id: 'ar', musicbrainz_release_id: null, edition_asked: true, cached_at: Date.now() })));
    write('playlists_sync_state.json', { p1: { synced_at: 1, missing: { spotify: [], tidal: [], lidarr: [], slskd: songs } } });
};

const albumOf = ({ id, group, title, tracks, anyReleaseOk, release: selected }: Album) => ({
    id, foreignAlbumId: group, title, monitored: true, artistId: 1, anyReleaseOk,
    releases: [{ id: 1, foreignReleaseId: `rel-${selected}`, title: selected, monitored: true }],
    statistics: { trackFileCount: tracks.filter(({ hasFile }) => hasFile).length, totalTrackCount: tracks.length }
});

const refused = () => Object.assign(new Error('Request failed with status code 400'), { isAxiosError: true, response: { status: 400, headers: {} } });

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
        asked = [];
        recordings = { [WEDDING]: recording('rec-Wedding', release('Billy Idol'), release('Haunted Hits', 5, ['Compilation'])) };
        (axios.get as unknown as Mock).mockImplementation(answer);
        (axios.put as unknown as Mock).mockResolvedValue({ data: {} });
        (axios.post as unknown as Mock).mockImplementation(async (url: string, body: any) => {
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
        ['by its title', track('White Wedding', true, 'rec-other'), []],
        ['by its recording', track('Weisse Hochzeit', true, 'rec-Wedding'), [WEDDING]]
    ])('sends nothing when the complete album has the song, known %s', async (_case, own, questions) => {
        inLidarr('Club Hits', [own]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual([]);
        expect(asked).toEqual(questions);
    });

    // The title alone is not the song: "Ring My Bell" is 3 minutes on one album and 8 on the other
    it("looks further when the complete album has the song's title at another length", async () => {
        inLidarr('Club Hits', [track('White Wedding', true, 'rec-Wedding', 482_000)]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Billy Idol']);
    });

    it('passes over a release that Lidarr has complete without the song', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        inLidarr('Billy Idol', [track('Hot in the City', true)]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual(['Haunted Hits']);
    });

    it('sends nothing when Lidarr has the song on another release, which Plex then does not match', async () => {
        inLidarr('Club Hits', [track('Rapture', true)]);
        inLidarr('Billy Idol', [track('White Wedding (Part 1)', true, 'rec-Wedding'), track('Hot in the City', false)]);
        missing([theHits], [wedding]);

        await run();

        expect(searches).toEqual([]);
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
