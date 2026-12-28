import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearSyncTypeLogs } from './clearSyncTypeLogs';
import { completeSyncType } from './completeSyncType';
import { errorSyncType } from './errorSyncType';
import { forgetSyncType } from './forgetSyncType';
import { getNestedSyncLogsForType } from './getNestedSyncLogsForType';
import { startSyncType } from './startSyncType';
import { updateSyncTypeProgress } from './updateSyncTypeProgress';

const WORKER_DIR = resolve(import.meta.dirname, '../..');
// It maps the workspace packages to their source, as vitest.config.ts does here
const TSCONFIG = resolve(WORKER_DIR, '../../tsconfig.json');

let dir: string;
const read = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8'));

/** Makes the change while a job in another process is in the middle of its own. */
async function whileAnotherChanges(log: 'runs' | 'items', change: () => void) {
    const other = spawn(join(WORKER_DIR, 'node_modules', '.bin', 'tsx'), ['--tsconfig', TSCONFIG, join(import.meta.dirname, 'testing', 'slowLogChange.ts'), log], { stdio: 'inherit' });
    const ended = once(other, 'exit');
    await vi.waitFor(() => { expect(existsSync(join(dir, 'changing'))).toBe(true) }, { timeout: 20_000, interval: 5 });
    writeFileSync(join(dir, 'asked'), '');
    change();
    expect(await ended).toEqual([0, null]);
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'run-logs-'));
    vi.stubEnv('STORAGE_DIR', dir);
});
afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
});

it('keeps the end of a run while a job in another process writes its own', async () => {
    startSyncType('lidarr');
    await whileAnotherChanges('runs', () => { completeSyncType('lidarr') });

    expect(read('sync_type_log.json')).toMatchObject({ lidarr: { status: 'success' }, mqtt: { status: 'running' } });
}, 30_000);

it('keeps the end of an item while a job in another process writes its own', async () => {
    const { putLog, logComplete } = getNestedSyncLogsForType('playlists');
    const item = putLog('p1', 'Late Night Jazz');
    await whileAnotherChanges('items', () => { logComplete(item, { songs: 3, found: 2 }) });

    expect(read('sync_log.json')).toMatchObject({ playlists: [{ id: 'p1', end: expect.any(Number), found: 2 }], mqtt: [{ id: 'm1' }] });
}, 30_000);

it('saves each step of a run', () => {
    startSyncType('albums');
    updateSyncTypeProgress('albums', 2, 5);
    expect(read('sync_type_log.json').albums).toEqual({ type: 'albums', start: expect.any(Number), status: 'running', progress: { current: 2, total: 5 } });

    errorSyncType('albums', 'No plex connection found');
    expect(read('sync_type_log.json').albums).toMatchObject({ status: 'error', end: expect.any(Number), error: 'No plex connection found' });

    startSyncType('albums');
    completeSyncType('albums');
    expect(read('sync_type_log.json').albums).toEqual({ type: 'albums', start: expect.any(Number), end: expect.any(Number), status: 'success' });

    forgetSyncType('albums');
    expect(read('sync_type_log.json')).toEqual({});
});

it('gives a part its own list in a saved log from before that part existed', () => {
    const album = { id: 'a1', title: 'Blue', start: 1, end: 2 };
    writeFileSync(join(dir, 'sync_log.json'), JSON.stringify({ users: [], albums: [album], playlists: [], lidarr: [], mqtt: [] }));
    clearSyncTypeLogs('slskd');
    getNestedSyncLogsForType('slskd').putLog('slskd-sync', 'SLSKD Sync');

    expect(read('sync_log.json')).toMatchObject({ albums: [album], slskd: [{ id: 'slskd-sync' }] });
});

it('makes no entry for a run that has none, after its log was cleared say', () => {
    updateSyncTypeProgress('users', 1, 2);
    completeSyncType('users');
    errorSyncType('users', 'refused');
    expect(read('sync_type_log.json')).toEqual({});
});
