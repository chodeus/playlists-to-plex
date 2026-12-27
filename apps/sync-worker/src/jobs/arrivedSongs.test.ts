import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATCH_FILTERS, DEFAULT_SEARCH_APPROACHES, DEFAULT_TEXT_PROCESSING } from '@spotify-to-plex/music-search/config/default-config';
import type { SavedItem } from '@spotify-to-plex/shared-types/spotify/SavedItem';
import { isSyncRunning, runExclusive } from '@spotify-to-plex/shared-utils/utils/syncLock';

type PlexSong = { key: string; title: string; artist: string; album: string };
const { plex, loadSpotifyData, putPlexPlaylist } = vi.hoisted(() => ({ plex: { songs: [] as PlexSong[], down: false, asked: [] as string[], onSearch: () => { /* set by a test */ } }, loadSpotifyData: vi.fn(), putPlexPlaylist: vi.fn() }));

// The search, the match rules, the saved matches and the state files are real; Plex answers its search as the real one does
vi.mock('@spotify-to-plex/http-client/AxiosRequest', () => ({ AxiosRequest: { get: vi.fn(async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    const query = searchParams.get('query')?.toLowerCase() ?? '';
    plex.asked.push(query);
    plex.onSearch();
    if (plex.down)
        throw new Error('connect ECONNREFUSED');

    if (pathname !== '/hubs/search')
        return { data: { MediaContainer: { size: 0 } } };

    const Metadata = plex.songs.filter(({ title }) => query.includes(title.toLowerCase().split(' ')[0]!)).map(({ key, title, artist, album }) => (
        { key, guid: `plex://track/${key}`, title, duration: 200_000, parentTitle: album, grandparentTitle: artist }
    ));

    return { data: { MediaContainer: { size: 1, Hub: [{ type: 'track', Metadata }] } } };
}) } }));
vi.mock('@spotify-to-plex/plex-helpers/utils/ensurePlexConnection', () => ({ ensurePlexConnection: vi.fn() }));
vi.mock('../utils/loadSpotifyData', () => ({ loadSpotifyData }));
vi.mock('../utils/putPlexTracks', () => ({ putPlexPlaylist }));
// The web app has no test runner, so its real /api/lidarr/imported handler runs here, on the real check
vi.mock('cronjob/arrivals', async () => import('./arrivals'));
vi.mock('@/helpers/errors/generateError', async () => import('../../../web/src/helpers/errors/generateError'));
vi.mock('../utils/findMissingTidalTracks', () => ({ findMissingTidalTracks: async () => [] }));

const { syncPlaylists } = await import('./playlists');
const { syncAlbums } = await import('./albums');
const { MAX_WAIT_MS, QUIET_MS } = await import('./arrivals');
const { default: lidarrImported } = await import('../../../web/pages/api/lidarr/imported');

const YESTERDAY = Date.now() - 24 * 60 * 60 * 1000;
// A Spotify id is 22 characters: a shorter one gets no Spotify link
const sp = (name: string) => name.padEnd(22, '0');
const songs: Record<string, string> = { rock: 'Anthem', dance: 'Midnight' };
const listed = (title: string) => ({ spotify_id: sp(title), artist_name: 'Band', track_name: title, album_name: 'Album', spotify_album_id: sp('album'), duration_ms: 200_000 });
const missing = (title: string) => ({ spotify: [sp(title)], tidal: [], lidarr: [{ artist_name: 'Band', album_name: 'Album', spotify_album_id: sp('album') }], slskd: [listed(title)] });
const playlist = (id: string): SavedItem => ({ type: 'spotify-playlist', id, title: id, uri: `spotify:playlist:${id}`, image: '', sync: true, sync_interval: '7' });
const inPlex = (title: string, artist = 'Band'): PlexSong => ({ key: '/library/metadata/1', title, artist, album: 'Album' });

let dir: string;
const write = (name: string, data: unknown) => { writeFileSync(join(dir, name), JSON.stringify(data)) };
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const loaded = () => loadSpotifyData.mock.calls.map(([uri]) => uri as string);
const stillMissing = () => Object.fromEntries(Object.entries(read('playlists_sync_state.json') as Record<string, { missing: { spotify: string[] } }>).map(([id, state]) => [id, state.missing.spotify]));

// Two playlists on a 7-day interval, last synced yesterday, each missing its one song
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'arrived-songs-'));
    process.env.STORAGE_DIR = dir;
    write('plex.json', { uri: 'http://plex.test:32400', token: 'token', id: 'machine' });
    // A missing config file is written back unawaited, after the test has removed the folder
    write('match-filters.json', DEFAULT_MATCH_FILTERS);
    write('text-processing.json', DEFAULT_TEXT_PROCESSING);
    write('search-approaches.json', DEFAULT_SEARCH_APPROACHES);
    write('spotify_saved_items.json', [playlist('rock'), playlist('dance')]);
    write('playlists_sync_state.json', { rock: { synced_at: YESTERDAY, missing: missing('Anthem') }, dance: { synced_at: YESTERDAY, missing: missing('Midnight') } });
    plex.songs = [];
    plex.down = false;
    plex.asked = [];
    plex.onSearch = () => { /* nothing */ };
    putPlexPlaylist.mockReset();
    loadSpotifyData.mockReset().mockImplementation(async (uri: string) => {
        const title = songs[uri.split(':')[2] ?? ''] ?? '';

        return { title: uri, image: '', tracks: [{ id: sp(title), title, album: 'Album', album_id: sp('album'), artists: ['Band'], duration_ms: 200_000 }] };
    });

    for (const method of ['log', 'warn', 'error'] as const)
        vi.spyOn(console, method).mockImplementation(() => { /* expected */ });
});
afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
});

describe('a playlist that is not due', () => {
    it('syncs once Plex has a song it misses, and only that playlist', async () => {
        plex.songs = [inPlex('Anthem')];

        await syncPlaylists(false);

        expect(loaded()).toEqual(['spotify:playlist:rock']);
        expect(putPlexPlaylist.mock.calls.map(([, id, , items]) => [id, items])).toEqual([['rock', [{ key: '/library/metadata/1', source: undefined }]]]);
        expect(stillMissing()).toEqual({ rock: [], dance: [sp('Midnight')] });
        expect(read('missing_tracks_slskd.json')).toEqual([listed('Midnight')]);
    });

    it.each([
        ['has none of the songs', () => { plex.songs = [] }],
        ["has only another artist's song of that name", () => { plex.songs = [inPlex('Anthem', 'Someone Else')] }],
        ['does not answer', () => { plex.down = true }]
    ])('stays as it is when Plex %s', async (_case, arrange) => {
        arrange();

        await syncPlaylists(false);

        expect(loaded()).toEqual([]);
        expect(read('playlists_sync_state.json').rock.synced_at).toBe(YESTERDAY);
        expect(stillMissing()).toEqual({ rock: [sp('Anthem')], dance: [sp('Midnight')] });
    });
});

describe('the search for songs that arrived', () => {
    const askedFor = () => ['one', 'two', 'three', 'four', 'five'].filter(title => plex.asked.some(query => query.includes(title)));
    const misses = (rock: string[], dance: string[]) => {
        const entry = (titles: string[]) => ({ synced_at: YESTERDAY, missing: { ...missing(''), slskd: titles.map(listed) } });
        write('playlists_sync_state.json', { rock: entry(rock), dance: entry(dance) });
    };

    it('ends for the whole run once Plex has not answered for three songs in a row', async () => {
        plex.down = true;
        misses(['one', 'two'], ['three', 'four', 'five']);

        await syncPlaylists(false);

        expect(askedFor()).toEqual(['one', 'two', 'three']);
    });

    it('goes on after songs that Plex answers for', async () => {
        misses(['one', 'two'], ['three', 'four', 'five']);

        await syncPlaylists(false);

        expect(askedFor()).toEqual(['one', 'two', 'three', 'four', 'five']);
    });

    it('asks once for a song that two playlists miss, and syncs both when it is there', async () => {
        misses(['one'], ['one']);
        await syncPlaylists(false);
        const once = plex.asked.length;
        plex.asked = [];
        misses(['one'], []);
        await syncPlaylists(false);
        expect(once).toBe(plex.asked.length);

        plex.songs = [inPlex('one')];
        misses(['one'], ['one']);
        await syncPlaylists(false);
        expect(loaded()).toEqual(['spotify:playlist:rock', 'spotify:playlist:dance']);
    });

    // Plex's title and artist are not quite Spotify's: only the album makes it a match
    it('finds a song by the album of its last sync, and so does the sync it starts, while Spotify gives no album', async () => {
        const artist = 'Swedish House Mafia';
        plex.songs = [{ ...inPlex('Anthem (Extended)', `${artist} vs. Knife Party`), album: 'Until Now' }];
        write('playlists_sync_state.json', { rock: { synced_at: YESTERDAY, missing: { ...missing('Anthem'), lidarr: [{ artist_name: artist, album_name: 'Until Now', spotify_album_id: sp('album') }], slskd: [{ ...listed('Anthem'), artist_name: artist, album_name: 'Until Now' }] } } });
        write('spotify_saved_items.json', [playlist('rock')]);
        loadSpotifyData.mockImplementation(async (uri: string) => (
            { title: uri, image: '', tracks: [{ id: sp('Anthem'), title: 'Anthem', album: 'Unknown Album', album_id: 'unknown', artists: [artist], duration_ms: 200_000 }] }
        ));

        await syncPlaylists(false);

        expect(loaded()).toEqual(['spotify:playlist:rock']);
        expect(stillMissing().rock).toEqual([]);
    });

    it('does not sync a playlist that was removed while it looked for its songs', async () => {
        plex.songs = [inPlex('Anthem')];
        plex.onSearch = () => { write('spotify_saved_items.json', [playlist('dance')]) };

        await syncPlaylists(false);

        expect(putPlexPlaylist).not.toHaveBeenCalled();
    });

    it('goes by an interval that was changed while the playlist before it synced', async () => {
        plex.songs = [inPlex('Anthem')];
        loadSpotifyData.mockImplementationOnce(async (uri: string) => {
            write('spotify_saved_items.json', [playlist('rock'), { ...playlist('dance'), sync_interval: '0' }]);

            return { title: uri, image: '', tracks: [] };
        });

        await syncPlaylists(false);

        expect(loaded()).toEqual(['spotify:playlist:rock', 'spotify:playlist:dance']);
    });

    it('finds a song that Plex has under its second artist', async () => {
        loadSpotifyData.mockImplementation(async (uri: string) => (
            { title: uri, image: '', tracks: [{ id: sp('Anthem'), title: 'Anthem', album: 'Album', album_id: sp('album'), artists: ['Band', 'Guest'], duration_ms: 200_000 }] }
        ));
        await syncPlaylists(true, playlist('rock'));
        loadSpotifyData.mockClear();
        plex.songs = [inPlex('Anthem', 'Guest')];

        await syncPlaylists(false);

        expect(loaded()).toEqual(['spotify:playlist:rock']);
        expect(stillMissing().rock).toEqual([]);
    });
});

describe('a message from Lidarr', { timeout: 30_000 }, () => {
    const LAST_RUN = { playlists: { type: 'playlists', status: 'error', start: YESTERDAY, end: YESTERDAY + 1, error: 'Spotify was down' } };
    const post = async (body: unknown) => {
        const answer = { status: 200, body: undefined as unknown };
        const res = {
            status(code: number) { answer.status = code;

                return res },
            json(data: unknown) { answer.body = data;

                return res },
            setHeader() { return res },
            end() { return res }
        };
        await lidarrImported({ method: 'POST', url: '/api/lidarr/imported', headers: {}, query: {}, body } as never, res as never);

        return answer;
    };
    // As Lidarr writes it, without the fields that nothing here reads
    const imported = (artist: string, ...titles: string[]) => ({
        eventType: 'Download', instanceName: 'Lidarr', applicationUrl: '', isUpgrade: false, artist: { id: 1, name: artist, path: '/music', mbId: 'x' },
        album: { id: 2, title: 'Album' }, tracks: titles.map((title, id) => ({ id, title, trackNumber: '1' })), trackFiles: []
    });
    const SLOW = { timeout: 10_000 };
    const settled = () => vi.waitFor(() => { expect([plex.asked.length > 0, isSyncRunning('playlists')]).toEqual([true, false]) }, SLOW);

    beforeEach(() => {
        write('sync_type_log.json', LAST_RUN);
        // An hour behind: a new lock file has the real time, and a clock ahead of that takes it for one left behind
        vi.useFakeTimers({ now: Date.now() - 3_600_000, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    });
    afterEach(() => { vi.useRealTimers() });

    it('syncs the playlist that misses an imported song, two minutes after the last import', async () => {
        plex.songs = [inPlex('Anthem')];
        await expect(post(imported('Someone', 'Elsewhere'))).resolves.toEqual({ status: 200, body: { ok: true } });
        await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
        await post(imported('Someone', 'Anthem (Radio Edit)'));
        expect(vi.getTimerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
        expect(plex.asked).toEqual([]);

        await vi.advanceTimersByTimeAsync(1);
        await settled();

        expect(loaded()).toEqual(['spotify:playlist:rock']);
        expect(stillMissing()).toEqual({ rock: [], dance: [sp('Midnight')] });
        // Neither the songs that it cannot be nor the last full run's result
        expect(plex.asked.filter(query => query.includes('midnight'))).toEqual([]);
        expect(read('sync_type_log.json')).toEqual(LAST_RUN);
    });

    it("looks for every missing song by the imported album's artist, whatever its title there", async () => {
        plex.songs = [inPlex('Midnight')];
        await post(imported('BAND', 'Another name'));
        await vi.advanceTimersByTimeAsync(QUIET_MS);
        await settled();

        expect(loaded()).toEqual(['spotify:playlist:dance']);
    });

    it.each([
        ["by the song's second artist", 'Anthem', ['Band', 'Guest'], imported('Guest', 'Another name')],
        ['by a title that starts with a bracket', '(Anthem)', ['Band'], imported('Various Artists', '(Anthem)')]
    ])('finds the playlist %s, and looks for no other', async (_case, title, artists, body) => {
        const misses = (song: object) => ({ synced_at: YESTERDAY, missing: { ...missing('Anthem'), slskd: [song] } });
        write('playlists_sync_state.json', { rock: misses({ ...listed(title), artists }), dance: misses(listed('(Midnight)')) });
        plex.songs = [inPlex(title)];
        await post(body);
        await vi.advanceTimersByTimeAsync(QUIET_MS);
        await settled();

        expect(loaded()).toEqual(['spotify:playlist:rock']);
        expect(plex.asked.filter(query => query.includes('midnight'))).toEqual([]);
    });

    it.each([['no list', 'Anthem'], ['odd entries', [undefined, { title: 5 }, {}]]])('goes by the artist when the tracks are %s', async (_case, tracks) => {
        plex.songs = [inPlex('Anthem')];
        await expect(post({ ...imported('Band'), tracks })).resolves.toEqual({ status: 200, body: { ok: true } });
        await vi.advanceTimersByTimeAsync(QUIET_MS);
        await settled();

        expect(loaded()).toEqual(['spotify:playlist:rock']);
    });

    it.each(['all', 'playlists', 'albums', 'users'])('waits for the %s sync to end', async lock => {
        plex.songs = [inPlex('Anthem')];
        let end = () => { /* set as the sync starts */ };
        const running = runExclusive(lock, () => new Promise<void>(resolve => { end = resolve }));
        await post(imported('Someone', 'Anthem'));
        await vi.advanceTimersByTimeAsync(QUIET_MS * 3);
        expect(plex.asked).toEqual([]);

        end();
        await running;
        await vi.advanceTimersByTimeAsync(QUIET_MS);
        await settled();
        expect(loaded()).toEqual(['spotify:playlist:rock']);
    });

    it('looks after 15 minutes while imports keep coming, and later for one that Plex may not list yet', async () => {
        await post(imported('Someone', 'Anthem'));

        for (let waited = 0; waited < MAX_WAIT_MS - 60_000; waited += 60_000) {
            await vi.advanceTimersByTimeAsync(60_000);
            await post(imported('Someone', 'Elsewhere'));
        }

        expect(plex.asked).toEqual([]);
        await vi.advanceTimersByTimeAsync(59_000);
        await post(imported('Someone', 'Midnight'));
        await vi.advanceTimersByTimeAsync(1000);
        await settled();
        expect(plex.asked.filter(query => query.includes('anthem'))).not.toEqual([]);
        expect(plex.asked.filter(query => query.includes('midnight'))).toEqual([]);

        await vi.advanceTimersByTimeAsync(QUIET_MS);
        await vi.waitFor(() => { expect(plex.asked.filter(query => query.includes('midnight'))).not.toEqual([]) }, SLOW);
        await settled();
    });

    it('looks for the songs of an import once, not again after the next one', async () => {
        for (const title of ['Anthem', 'Midnight']) {
            plex.asked = [];
            await post(imported('Someone', title));
            await vi.advanceTimersByTimeAsync(QUIET_MS);
            await settled();
        }

        expect(plex.asked.filter(query => query.includes('anthem'))).toEqual([]);
        expect(plex.asked.filter(query => query.includes('midnight'))).not.toEqual([]);
    });

    it('leaves a playlist whose interval has passed to the nightly run', async () => {
        const due = { synced_at: YESTERDAY - 30 * 24 * 60 * 60 * 1000 };
        write('playlists_sync_state.json', { rock: { ...due, missing: missing('Anthem') }, dance: { ...due, missing: missing('Midnight') } });
        await post(imported('Band', 'Anthem'));
        await vi.advanceTimersByTimeAsync(QUIET_MS);
        await settled();

        expect(loaded()).toEqual([]);
    });

    it.each([
        ['its test', { eventType: 'Test', artist: { name: 'Band' }, tracks: [] }],
        ['a grab', { ...imported('Band', 'Anthem'), eventType: 'Grab' }],
        ['an import with no artist', { eventType: 'Download' }],
        ['nothing', undefined]
    ])('only answers %s', async (_case, body) => {
        await expect(post(body)).resolves.toEqual({ status: 200, body: { ok: true } });

        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('a sync of one playlist', () => {
    const LAST_RUN = { playlists: { type: 'playlists', status: 'error', start: YESTERDAY, end: YESTERDAY + 1, error: 'Spotify was down' } };
    const errorOf = (id: string) => read('sync_log.json').playlists.find((log: { id: string }) => log.id === id)?.error;

    beforeEach(() => { write('sync_type_log.json', LAST_RUN) });

    it("leaves the others and the last full run's result as they are", async () => {
        plex.songs = [inPlex('Anthem'), inPlex('Midnight')];

        await syncPlaylists(true, playlist('dance'));

        expect(loaded()).toEqual(['spotify:playlist:dance']);
        expect(stillMissing()).toEqual({ rock: [sp('Anthem')], dance: [] });
        expect(read('missing_tracks_slskd.json')).toEqual([listed('Anthem')]);
        expect(read('sync_type_log.json')).toMatchObject(LAST_RUN);
    });

    it('holds back the nightly run until it ends, and ends a second start by hand at once', async () => {
        plex.songs = [inPlex('Anthem')];
        const load = loadSpotifyData.getMockImplementation()!;
        let answer = () => { /* set once the first sync asks for its songs */ };
        loadSpotifyData.mockImplementationOnce(async (uri: string) => {
            await new Promise<void>(resolve => { answer = resolve });

            return load(uri);
        });

        const byHand = syncPlaylists(true, playlist('dance'));
        await vi.waitFor(() => { expect(loaded()).toHaveLength(1) });
        const nightly = syncPlaylists(false);
        await syncPlaylists(true);
        expect(loaded()).toEqual(['spotify:playlist:dance']);

        answer();
        await Promise.all([byHand, nightly]);
        expect(loaded()).toEqual(['spotify:playlist:dance', 'spotify:playlist:rock']);
    });

    it('leaves that result as it is when the last playlist or album was removed before it started', async () => {
        const last = { ...LAST_RUN, albums: { ...LAST_RUN.playlists, type: 'albums' } };
        write('sync_type_log.json', last);
        write('spotify_saved_items.json', []);

        await syncPlaylists(true, playlist('dance'));
        await syncAlbums(true, { ...playlist('dance'), type: 'spotify-album' });

        expect(read('sync_type_log.json')).toEqual(last);
    });

    it('says on the playlist why it could not start', async () => {
        write('plex.json', {});

        await expect(syncPlaylists(true, playlist('dance'))).rejects.toThrow('No plex connection found');

        expect(errorOf('dance')).toBe('No plex connection found');
        expect(errorOf('rock')).toBeUndefined();
        expect(read('sync_type_log.json')).toMatchObject(LAST_RUN);
    });
});
