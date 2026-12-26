import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runExclusive } from '@spotify-to-plex/shared-utils/utils/syncLock';

// The web app has no test runner, so its real /api/saved-items/sync handler runs here, on the real list and locks
const { syncAlbums, syncPlaylists } = vi.hoisted(() => ({ syncAlbums: vi.fn(), syncPlaylists: vi.fn() }));
vi.mock('cronjob/albums', () => ({ syncAlbums }));
vi.mock('cronjob/playlists', () => ({ syncPlaylists }));
vi.mock('@/helpers/errors/generateError', async () => import('../../../web/src/helpers/errors/generateError'));
vi.mock('@/helpers/playlistCard', async () => import('../../../web/src/helpers/playlistCard'));
const { default: handler } = await import('../../../web/pages/api/saved-items/sync');

const PLAYLIST = { type: 'spotify-playlist', id: 'p1', title: 'Mix', uri: 'spotify:playlist:p1', image: '', sync: true };
const ALBUM = { ...PLAYLIST, type: 'spotify-album', id: 'a1', uri: 'spotify:album:a1' };
let dir: string;

async function start(id: string) {
    let status = 200;
    let body: unknown;
    const res = {
        status(code: number) { status = code;

            return res },
        json(data: unknown) { body = data;

            return res },
        setHeader() { return res },
        end() { return res }
    };
    await handler({ method: 'POST', url: `/api/saved-items/sync?id=${id}`, headers: {}, query: { id } } as never, res as never);

    return { status, body };
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sync-item-'));
    vi.stubEnv('STORAGE_DIR', dir);
    // The locks live in the temp directory
    vi.stubEnv('TMPDIR', dir);
    writeFileSync(join(dir, 'spotify_saved_items.json'), JSON.stringify([PLAYLIST, ALBUM, { ...PLAYLIST, id: 'off', sync: false }, { ...PLAYLIST, type: 'plex-media', id: 'plex' }]));
    syncAlbums.mockReset().mockResolvedValue(undefined);
    syncPlaylists.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
});

describe('/api/saved-items/sync', () => {
    it.each([['playlist', PLAYLIST, syncPlaylists, syncAlbums], ['album', ALBUM, syncAlbums, syncPlaylists]] as const)('syncs one %s, whatever its interval', async (_kind, item, sync, other) => {
        await expect(start(item.id)).resolves.toEqual({ status: 200, body: { ok: true } });

        expect(sync.mock.calls).toEqual([[true, item]]);
        expect(other).not.toHaveBeenCalled();
    });

    it.each([['an unknown id', 'gone'], ['one with automatic sync off', 'off'], ['an item for Home Assistant', 'plex']])('refuses %s', async (_case, id) => {
        await expect(start(id)).resolves.toEqual({ status: 404, body: { error: 'No playlist or album with this id is kept in sync.' } });
        expect(syncPlaylists).not.toHaveBeenCalled();
    });

    it.each(['playlists', 'all'])('says that another sync is running while %s runs', async lock => {
        await runExclusive(lock, async () => {
            await expect(start('p1')).resolves.toEqual({ status: 409, body: { error: 'Another sync is running. Wait for it to finish, then start this one again.' } });
        });
        expect(syncPlaylists).not.toHaveBeenCalled();
    });

    it('syncs a playlist while the albums sync runs', async () => {
        await runExclusive('albums', async () => {
            await expect(start('p1')).resolves.toMatchObject({ status: 200 });
        });
        expect(syncPlaylists).toHaveBeenCalledTimes(1);
    });
});
