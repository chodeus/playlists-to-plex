import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATCH_FILTERS, DEFAULT_SEARCH_APPROACHES, DEFAULT_TEXT_PROCESSING } from '@spotify-to-plex/music-search/config/default-config';
import type { SavedItem } from '@spotify-to-plex/shared-types/spotify/SavedItem';

type PlexSong = { key: string; title: string; artist: string; album: string };
const { plex, loadSpotifyData, putPlexPlaylist } = vi.hoisted(() => ({ plex: { songs: [] as PlexSong[], down: false }, loadSpotifyData: vi.fn(), putPlexPlaylist: vi.fn() }));

// The search, the match rules, the saved matches and the state files are real; Plex answers its search as the real one does
vi.mock('@spotify-to-plex/http-client/AxiosRequest', () => ({ AxiosRequest: { get: vi.fn(async (url: string) => {
    if (plex.down)
        throw new Error('connect ECONNREFUSED');

    const { pathname, searchParams } = new URL(url);
    if (pathname !== '/hubs/search')
        return { data: { MediaContainer: { size: 0 } } };

    const query = searchParams.get('query')?.toLowerCase() ?? '';
    const Metadata = plex.songs.filter(({ title }) => query.includes(title.toLowerCase())).map(({ key, title, artist, album }) => (
        { key, guid: `plex://track/${key}`, title, duration: 200_000, parentTitle: album, grandparentTitle: artist }
    ));

    return { data: { MediaContainer: { size: 1, Hub: [{ type: 'track', Metadata }] } } };
}) } }));
vi.mock('@spotify-to-plex/plex-helpers/utils/ensurePlexConnection', () => ({ ensurePlexConnection: vi.fn() }));
vi.mock('../utils/loadSpotifyData', () => ({ loadSpotifyData }));
vi.mock('../utils/putPlexTracks', () => ({ putPlexPlaylist }));
vi.mock('../utils/findMissingTidalTracks', () => ({ findMissingTidalTracks: async () => [] }));

const { syncPlaylists } = await import('./playlists');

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

    it('says on the playlist why it could not start', async () => {
        write('plex.json', {});

        await expect(syncPlaylists(true, playlist('dance'))).rejects.toThrow('No plex connection found');

        expect(errorOf('dance')).toBe('No plex connection found');
        expect(errorOf('rock')).toBeUndefined();
        expect(read('sync_type_log.json')).toMatchObject(LAST_RUN);
    });
});
