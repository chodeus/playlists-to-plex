import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { syncPlaylists } from '../jobs/playlists';
import { plex, resetPlex } from './testing/fakePlexLibrary';

vi.mock('@spotify-to-plex/http-client/plexTvClient', () => ({ plexTvClient: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@spotify-to-plex/http-client/AxiosRequest', async () => {
    const { fakeAxiosRequest } = await import('./testing/fakePlexLibrary');

    return { AxiosRequest: fakeAxiosRequest };
});
const { loadSpotifyData } = vi.hoisted(() => ({ loadSpotifyData: vi.fn() }));
vi.mock('./loadSpotifyData', () => ({ loadSpotifyData }));
// Every song is in Plex, under the number in its id
vi.mock('./getCachedPlexTracks', () => ({
    getCachedPlexTracks: async (_config: unknown, { tracks }: { tracks: { id: string }[] }) => ({
        result: tracks.map(({ id }) => ({ id, title: id, artist: 'A', album: 'B', result: [{ id: `/library/metadata/${id.slice(1)}` }] })),
        add: vi.fn(), markChecked: vi.fn(), recheck: [], standIns: new Map<string, string>()
    })
}));

const DAY = 24 * 60 * 60 * 1000;
const SONGS = ['t1', 't2', 't3'];

let dir: string;
const write = (name: string, data: unknown) => { writeFileSync(join(dir, name), JSON.stringify(data)) };
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const save = (rest: object = {}) => {
    write('spotify_saved_items.json', [{ type: 'spotify-playlist', id: 'p1', title: 'Mix', uri: 'spotify:playlist:p1', image: '', sync: true, sync_interval: '1', monthly_when_complete: true, ...rest }]);
};
const list = (ids: string[]) => ({ title: 'Mix', image: '', tracks: ids.map(id => ({ id, title: id, album: 'B', album_id: 'b', artists: ['A'] })) });

/** Whether the nightly run two days after the last completed sync syncs the playlist. */
async function syncsTwoDaysOn() {
    const { p1 } = read('playlists_sync_state.json');
    write('playlists_sync_state.json', { p1: { ...p1, synced_at: Date.now() - 2 * DAY } });
    loadSpotifyData.mockClear();
    await syncPlaylists(false);

    return loadSpotifyData.mock.calls.length > 0;
}

beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'monthly-sync-'));
    process.env.STORAGE_DIR = dir;
    resetPlex();
    write('plex.json', { id: 'machine', uri: 'http://plex.test:32400', token: 'owner-account', serverToken: 'owner-server' });
    loadSpotifyData.mockReset().mockImplementation(async () => list(SONGS));
    vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
    vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });
    save();
    await syncPlaylists(true);
});

afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
});

it('a complete playlist waits past its own days', async () => {
    expect(await syncsTwoDaysOn()).toBe(false);
});

it.each([
    ['title', { title: 'Renamed' }, { titles: ['Renamed'], collections: 0 }],
    ['Plex target', { plex_target: 'both' }, { titles: ['Mix'], collections: 1 }]
])('a new %s reaches Plex after its own days, then it is monthly again', async (_name, change, inPlex) => {
    save(change);

    expect(await syncsTwoDaysOn()).toBe(true);
    expect({ titles: [...plex.playlistTitles.values()], collections: plex.collections.size }).toEqual(inPlex);
    expect(await syncsTwoDaysOn()).toBe(false);
});

it('a sync that emptied the playlist and then failed is made good after its own days', async () => {
    loadSpotifyData.mockImplementation(async () => list([...SONGS, 't4']));
    plex.fail = (method, path) => method === 'PUT' && path.includes('/items');
    await syncPlaylists(true);
    expect([...plex.playlists.values()]).toEqual([[]]);
    plex.fail = undefined;

    expect(await syncsTwoDaysOn()).toBe(true);
    expect([...plex.playlists.values()][0]).toHaveLength(4);
    expect(await syncsTwoDaysOn()).toBe(false);
});

it('a sync that the container stopped halfway is made good after its own days', async () => {
    loadSpotifyData.mockImplementation(async () => list([...SONGS, 't4']));
    let halfway: unknown;
    plex.fail = (method, path) => {
        if (method === 'PUT' && path.includes('/items'))
            halfway ??= read('playlists_sync_state.json');

        return false;
    };
    await syncPlaylists(true);
    plex.fail = undefined;
    write('playlists_sync_state.json', halfway);

    expect(await syncsTwoDaysOn()).toBe(true);
    expect(await syncsTwoDaysOn()).toBe(false);
});

it('a playlist whose source gave no data is read again after its own days', async () => {
    loadSpotifyData.mockResolvedValueOnce(undefined);
    await syncPlaylists(true);

    expect(await syncsTwoDaysOn()).toBe(true);
    expect(await syncsTwoDaysOn()).toBe(false);
});
