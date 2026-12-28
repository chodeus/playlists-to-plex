import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import type { syncLidarr } from './lidarr';

// Only HTTP is faked: storage, the MusicBrainz cache and the unmapped list are the real ones
vi.mock('axios', () => ({
    default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), isAxiosError: (error: { isAxiosError?: boolean }) => error?.isAxiosError === true }
}));
const getMock = axios.get as unknown as Mock;

let dir: string;

// After one lookup gives up, calls fail at once for two minutes: without a wait, every album
// after it is logged "unavailable"
describe('syncLidarr when MusicBrainz gives up on a lookup', () => {
    const albumNames = ['A', 'B', 'C', 'D', 'E'];
    const busy = () => Object.assign(new Error('busy'), { isAxiosError: true, response: { status: 503, headers: {} } });
    const logged = () => Object.values(JSON.parse(readFileSync(join(dir, 'lidarr_sync_log.json'), 'utf8')) as Record<string, { error?: string }>);
    let syncLidarrFresh: typeof syncLidarr;
    // Busy from its first call for a second longer than a lookup keeps asking, so that lookup gives up
    const outage = () => {
        let since: number | undefined;

        return () => {
            since ??= Date.now();
            if (Date.now() - since < 61_000)
                throw busy();
        };
    };
    // Steps the clock until the run ends: one long jump can pass while the run reads a file, before it sets its next timer
    const finish = async (run: Promise<unknown>) => {
        const state = { done: false };
        const ended = run.finally(() => { state.done = true });
        while (!state.done)
            await vi.advanceTimersByTimeAsync(1000);

        await ended;
    };

    beforeEach(async () => {
        dir = mkdtempSync(join(tmpdir(), 'lidarr-job-'));
        process.env.STORAGE_DIR = dir;
        process.env.LIDARR_API_KEY = 'key';
        writeFileSync(join(dir, 'lidarr.json'), JSON.stringify({ enabled: true, url: 'http://lidarr.test', root_folder_path: '/m', quality_profile_id: 1, metadata_profile_id: 1, auto_sync: true }));
        // None mapped yet, so each album needs MusicBrainz
        writeFileSync(join(dir, 'missing_albums_lidarr.json'), JSON.stringify(albumNames.map((name, i) => (
            { artist_name: 'Artist', album_name: name, spotify_album_id: `${i}aawyAB9vmqN3uQ7FjRGTy` }
        ))));
        getMock.mockReset();
        vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
        // The MusicBrainz client keeps its outage state in the module: each test starts with none
        vi.resetModules();
        ({ syncLidarr: syncLidarrFresh } = await import('./lidarr'));
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it('waits the outage out and looks the rest of the list up', async () => {
        const failWhileBusy = outage();
        // Then answering "nothing by that name"
        getMock.mockImplementation(async () => {
            failWhileBusy();

            return { data: {} };
        });

        await finish(syncLidarrFresh());

        expect(logged().map(log => log.error)).toEqual(albumNames.map(() => 'No MusicBrainz entry found'));
    });

    it("waits it out for an album whose release it asks for again too, and finds the rest of the list's releases", async () => {
        const ids = albumNames.map((_, i) => `${i}aawyAB9vmqN3uQ7FjRGTy`);
        writeFileSync(join(dir, 'album_musicbrainz_links.json'), JSON.stringify(ids.map(id => ({ spotify_album_id: id, musicbrainz_release_group_id: 'rg-old', musicbrainz_artist_id: 'ar', musicbrainz_release_id: null, musicbrainz_release_required: false, cached_at: 1 }))));
        const failWhileBusy = outage();
        getMock.mockImplementation(async (url: string) => {
            failWhileBusy();

            const [id] = /\daawyAB9vmqN3uQ7FjRGTy/.exec(url) ?? [];
            if (url.includes('/ws/2/url'))
                return { data: { relations: [{ direction: 'backward', 'target-type': 'release', release: { id: `rel-${id}` } }] } };

            if (url.includes('/ws/2/release/'))
                return { data: { id: `rel-${id}`, title: 'A', 'release-group': { id: `rg-${id}`, title: 'A' }, 'artist-credit': [{ artist: { id: 'ar' } }] } };

            return { data: [] };
        });

        await finish(syncLidarrFresh());

        const links = JSON.parse(readFileSync(join(dir, 'album_musicbrainz_links.json'), 'utf8')) as { musicbrainz_release_id: string }[];
        expect(links.map(link => link.musicbrainz_release_id)).toEqual(ids.map(id => `rel-${id}`));
    });

    // It is last on the list. Cached before the release's flag was kept, it is not sent while MusicBrainz is busy either
    it.each([
        ['MusicBrainz has not placed yet', []],
        ['cached with a release but no flag for it', [{ musicbrainz_release_id: 'rel' }]]
    ])('asks for an album %s before it asks again for the others', async (_name, link) => {
        const ids = albumNames.map((_, i) => `${i}aawyAB9vmqN3uQ7FjRGTy`);
        writeFileSync(join(dir, 'album_musicbrainz_links.json'), JSON.stringify([
            ...ids.slice(0, -1).map(id => ({ spotify_album_id: id, musicbrainz_release_id: null })),
            ...link.map(entry => ({ spotify_album_id: ids[4], ...entry }))
        ].map(entry => ({ ...entry, musicbrainz_release_group_id: 'rg', musicbrainz_artist_id: 'ar', cached_at: 1 }))));
        getMock.mockImplementation(async (url: string) => ({ data: url.includes('lidarr.test') ? [] : {} }));

        await finish(syncLidarrFresh());

        const asked = getMock.mock.calls.flatMap(([url]) => /url\?.*(\daawyAB9vmqN3uQ7FjRGTy)/.exec(String(url))?.[1] ?? []);
        expect(asked).toEqual([ids[4], ...ids.slice(0, 4)]);
    });

    it('stops waiting when MusicBrainz stays down', async () => {
        getMock.mockImplementation(async () => { throw busy() });

        await finish(syncLidarrFresh());

        expect(logged().map(log => log.error)).toEqual(albumNames.map(() => 'MusicBrainz unavailable, retrying next sync'));
    });

    it('does not take an album answered from the cache for MusicBrainz being back', async () => {
        const ids = Array.from({ length: 16 }, (_, i) => `${String.fromCodePoint(97 + i)}aawyAB9vmqN3uQ7FjRGTy`);
        writeFileSync(join(dir, 'missing_albums_lidarr.json'), JSON.stringify(ids.map((id, i) => (
            { artist_name: 'Artist', album_name: `Album ${i}`, spotify_album_id: id }
        ))));
        // Every other album is a recent miss, answered without asking MusicBrainz
        writeFileSync(join(dir, 'album_musicbrainz_misses.json'), JSON.stringify(
            ids.filter((_, i) => i % 2 === 1).map(id => ({ spotify_album_id: id, cached_at: Date.now() }))
        ));
        getMock.mockImplementation(async () => { throw busy() });
        const log = vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });

        await finish(syncLidarrFresh());

        // Eight albums need MusicBrainz, and the run waits for five of them
        expect(log.mock.calls.filter(([line]) => String(line).startsWith('MusicBrainz unavailable, asking again'))).toHaveLength(5);
    });

    // Each album's first lookup meets a busy MusicBrainz, which answers once the album has waited
    const anOutagePerAlbum = (ids: string[]) => {
        writeFileSync(join(dir, 'missing_albums_lidarr.json'), JSON.stringify(ids.map((id, i) => (
            { artist_name: 'Artist', album_name: `Album ${i}`, spotify_album_id: id }
        ))));
        const outages = new Map(ids.map(id => [id, outage()]));
        getMock.mockImplementation(async (url: string) => {
            const [id] = /[a-z\d]{2}awyAB9vmqN3uQ7FjRGTy/.exec(url) ?? [];
            if (id)
                outages.get(id)?.();

            return { data: {} };
        });

        return vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
    };
    const waitsLogged = (log: ReturnType<typeof anOutagePerAlbum>) => log.mock.calls.filter(([line]) => String(line).startsWith('MusicBrainz unavailable, asking again')).length;

    it('waits out more than five outages when MusicBrainz answers between them', async () => {
        const ids = Array.from({ length: 7 }, (_, i) => `${i}aawyAB9vmqN3uQ7FjRGTy`);
        const log = anOutagePerAlbum(ids);

        await finish(syncLidarrFresh());

        expect(logged().map(entry => entry.error)).toEqual(ids.map(() => 'No MusicBrainz entry found'));
        expect(waitsLogged(log)).toBe(7);
    });

    it('goes on waiting while MusicBrainz answers an address and refuses the search after it', async () => {
        const ids = Array.from({ length: 8 }, (_, i) => `${i}aawyAB9vmqN3uQ7FjRGTy`);
        writeFileSync(join(dir, 'missing_albums_lidarr.json'), JSON.stringify(ids.map((id, i) => (
            { artist_name: 'Artist', album_name: `Album ${i}`, spotify_album_id: id }
        ))));
        // The first five albums' searches are refused throughout, their addresses answered
        getMock.mockImplementation(async (url: string) => {
            if (!url.includes('/ws/2/url') && /Album\W+(?:20)?[0-4]\b/.test(url))
                throw busy();

            return { data: {} };
        });

        await finish(syncLidarrFresh());

        expect(logged().map(log => log.error)).toEqual(ids.map((_, i) => i < 5 ? 'MusicBrainz unavailable, retrying next sync' : 'No MusicBrainz entry found'));
    });

    // The only request of a recheck when Spotify names no barcode
    it('takes a 404 for an address MusicBrainz does not have as an answer', async () => {
        const ids = Array.from({ length: 7 }, (_, i) => `0${i}awyAB9vmqN3uQ7FjRGTy`);
        const log = anOutagePerAlbum(ids);
        writeFileSync(join(dir, 'album_musicbrainz_links.json'), JSON.stringify(ids.map(id => ({ spotify_album_id: id, musicbrainz_release_group_id: 'rg', musicbrainz_artist_id: 'ar', musicbrainz_release_id: null, cached_at: 1 }))));
        const answer = getMock.getMockImplementation();
        getMock.mockImplementation(async (url: string) => {
            await answer?.(url);
            if (url.includes('/ws/2/url'))
                throw Object.assign(new Error('not found'), { isAxiosError: true, response: { status: 404, headers: {} } });

            return { data: [] };
        });

        await finish(syncLidarrFresh());

        expect(waitsLogged(log)).toBe(7);
    });

    it('does not take a waited album answered from the cache for MusicBrainz being back', async () => {
        const ids = Array.from({ length: 7 }, (_, i) => `${i}aawyAB9vmqN3uQ7FjRGTy`);
        writeFileSync(join(dir, 'missing_albums_lidarr.json'), JSON.stringify(ids.map((id, i) => (
            { artist_name: 'Artist', album_name: `Album ${i}`, spotify_album_id: id }
        ))));
        getMock.mockImplementation(async () => { throw busy() });
        const misses: { spotify_album_id: string; cached_at: number }[] = [];
        // While each album waits, something else (a manual send) records that MusicBrainz has nothing for it
        const log = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
            const [, album] = /^MusicBrainz unavailable, asking again.*Album (\d)$/.exec(String(line)) ?? [];
            if (album === undefined)
                return;

            misses.push({ spotify_album_id: ids[Number(album)] ?? '', cached_at: Date.now() });
            writeFileSync(join(dir, 'album_musicbrainz_misses.json'), JSON.stringify(misses));
        });

        await finish(syncLidarrFresh());

        expect(waitsLogged(log)).toBe(5);
        expect(logged().map(entry => entry.error)).toEqual([...ids.slice(0, 5).map(() => 'No MusicBrainz entry found'), ...ids.slice(5).map(() => 'MusicBrainz unavailable, retrying next sync')]);
    });

    it('stops waiting after thirty outages in one run', async () => {
        const ids = Array.from({ length: 32 }, (_, i) => `${String(i).padStart(2, '0')}awyAB9vmqN3uQ7FjRGTy`);
        const log = anOutagePerAlbum(ids);

        await finish(syncLidarrFresh());

        expect(waitsLogged(log)).toBe(30);
        expect(logged().map(entry => entry.error)).toEqual([...ids.slice(0, 30).map(() => 'No MusicBrainz entry found'), ...ids.slice(30).map(() => 'MusicBrainz unavailable, retrying next sync')]);
    }, 60_000);

    it('keeps its waits for an outage when MusicBrainz refuses a search outright', async () => {
        const ids = Array.from({ length: 6 }, (_, i) => `${i}aawyAB9vmqN3uQ7FjRGTy`);
        writeFileSync(join(dir, 'missing_albums_lidarr.json'), JSON.stringify(ids.map((id, i) => (
            { artist_name: 'Artist', album_name: `Album ${i}`, spotify_album_id: id }
        ))));
        const failWhileBusy = outage();
        let refusing = true;
        // Five searches refused with a 403, which starts no outage; then the last album's lookup meets one
        getMock.mockImplementation(async (url: string) => {
            if (url.includes(ids[5] ?? '')) {
                refusing = false;
                failWhileBusy();
            }

            if (refusing && url.includes('/release-group/'))
                throw Object.assign(new Error('refused'), { isAxiosError: true, response: { status: 403, headers: {} } });

            return { data: {} };
        });
        const log = vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });

        await finish(syncLidarrFresh());

        expect(logged().map(log => log.error)).toEqual([...ids.slice(0, 5).map(() => 'MusicBrainz unavailable, retrying next sync'), 'No MusicBrainz entry found']);
        expect(log.mock.calls.filter(([line]) => String(line).startsWith('MusicBrainz unavailable, asking again')).map(([line]) => line))
            .toEqual(['MusicBrainz unavailable, asking again in 120s: Artist - Album 5']);
    });
});
