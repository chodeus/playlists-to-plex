import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runExclusive } from '@spotify-to-plex/shared-utils/utils/syncLock';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The web app has no test runner, so its real /api/sync/status handler runs here
vi.mock('@/helpers/errors/generateError', async () => import('../../../web/src/helpers/errors/generateError'));
vi.mock('@/helpers/runningParts', async () => import('../../../web/src/helpers/runningParts'));

// The real one, with something that happens right before a read
let beforeRead: (() => void) | undefined;
vi.mock('@spotify-to-plex/plex-config/utils/fileUtils', async original => {
    const real = await original<typeof import('@spotify-to-plex/plex-config/utils/fileUtils')>();

    return {
        ...real,
        readJSON: async (file: string) => {
            beforeRead?.();

            return real.readJSON(file);
        }
    };
});

let dir: string;
const runs = (playlists: string, albums: string) => {
    const log = (type: string, status: string) => ({ [type]: { type, start: 5, status } });
    writeFileSync(join(dir, 'sync_type_log.json'), JSON.stringify({ ...log('playlists', playlists), ...log('albums', albums) }));
};

async function problem() {
    const { default: handler } = await import('../../../web/pages/api/sync/status');
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() };
    await handler({ method: 'GET', url: '/api/sync/status', headers: {} } as never, res as never);

    return res.json.mock.calls[0]?.[0].problem;
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sync-status-'));
    vi.stubEnv('STORAGE_DIR', dir);
});
afterEach(() => {
    beforeRead = undefined;
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
});

it('says that a run which was cut off failed, and nothing while it still runs', async () => {
    runs('running', 'success');
    expect(await runExclusive('playlists', problem)).toBeUndefined();
    expect(await problem()).toBe('Sync failed: Playlists');

    runs('running', 'error');
    expect(await runExclusive('playlists', problem)).toBe('Sync failed: Albums');
    expect(await problem()).toBe('Sync failed: Playlists and 1 more');
});

it('says nothing of a run that starts or ends while the logs are read', async () => {
    runs('success', 'success');
    let end = () => { /* set by the run */ };
    let run: Promise<unknown> | undefined;
    beforeRead = () => {
        run ??= runExclusive('playlists', async () => new Promise<void>(resolve => { end = resolve }));
        runs('running', 'success');
    };
    expect(await problem()).toBeUndefined();

    beforeRead = end;
    expect(await problem()).toBeUndefined();
    await run;
    beforeRead = undefined;
    expect(await problem()).toBe('Sync failed: Playlists');
});

it('says nothing before a first run, or after runs that went to their end', async () => {
    expect(await problem()).toBeUndefined();
    runs('success', 'success');
    expect(await problem()).toBeUndefined();
});
