import { once } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AGAIN_MS, JOBS, recoverCutOffJobs, runJob } from './scheduledJobs';

let dir: string;
// What a job waits for: the read of its settings, then its script
const waits: Promise<unknown>[] = [];

// The real one, on a package with the scripts of the test
vi.mock('./runScript', async original => {
    const { runScript } = await original<typeof import('./runScript')>();

    return {
        runScript: (name: string) => {
            const child = runScript(name, dir);
            waits.push(once(child, 'exit'));

            return child;
        }
    };
});

vi.mock('@spotify-to-plex/plex-config/functions/getLidarrSettings', async original => {
    const { getLidarrSettings } = await original<typeof import('@spotify-to-plex/plex-config/functions/getLidarrSettings')>();

    return {
        getLidarrSettings: () => {
            const settings = getLidarrSettings();
            waits.push(settings);

            return settings;
        }
    };
});

const MARKS = 'scheduled_runs.json';
const marks = (file = MARKS) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
const write = (file: string, data: unknown) => { writeFileSync(join(dir, file), JSON.stringify(data)) };

/** Each job's script says that it ran, and ends with this exit code. */
function scripts(code = 0) {
    const names = Object.values(JOBS).flatMap(({ script, notify }) => [script, notify]);
    write('package.json', { scripts: Object.fromEntries(names.map(name => [name, `cp ${MARKS} seen-${name}.json; echo ${name} >> ran.txt; exit ${code}`])) });
}

/** Leaves the marks as they were while the script ran: a stop of the container ends the scheduler with it. */
const cutOff = (script: string) => { copyFileSync(join(dir, `seen-${script}.json`), join(dir, MARKS)) };

/** The scripts that ran since the last call, after the last of them ended. */
async function ran() {
    // One that ends starts the next
    for (let i = 0; i < waits.length; i++) {
        await waits[i];
        await new Promise(resolve => { setImmediate(resolve) });
    }

    waits.length = 0;
    const file = join(dir, 'ran.txt');
    const names = existsSync(file) ? readFileSync(file, 'utf8').trim()
        .split('\n') : [];
    rmSync(file, { force: true });

    return names;
}

/** What runs once the scheduler starts anew, up to so long after. */
async function ranAfterStart(ms = AGAIN_MS) {
    recoverCutOffJobs();
    await vi.advanceTimersByTimeAsync(ms);

    return ran();
}

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'scheduled-jobs-'));
    vi.stubEnv('STORAGE_DIR', dir);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
    vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });
    scripts();
    write('lidarr.json', { enabled: true, auto_sync: true });
    write('slskd.json', { enabled: true, auto_sync: true });
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
});

it.each(Object.values(JOBS))('marks the $name job while it runs, and has nothing to run again after it ended', async job => {
    await runJob(job);
    expect(await ran()).toEqual([job.script, job.notify]);
    expect(marks(`seen-${job.script}.json`)).toEqual({ [job.script]: 'first' });
    expect(marks()).toEqual({});

    expect(await ranAfterStart()).toEqual([]);
});

it('tells a job that ended with an error, and does not run it again', async () => {
    scripts(1);
    await runJob(JOBS.main);
    expect(await ran()).toEqual(['sync', 'notify']);
    expect(marks()).toEqual({});
});

it.each([['main', 'sync', 'notify'], ['lidarr', 'sync:lidarr', 'notify:lidarr']] as const)('runs a cut-off %s job again five minutes after the start, once, and then only tells it', async (name, script, notify) => {
    await runJob(JOBS[name]);
    await ran();
    cutOff(script);

    expect(await ranAfterStart(AGAIN_MS - 1)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await ran()).toEqual([script, notify]);
    expect(marks()).toEqual({});
    cutOff(script);

    expect(await ranAfterStart()).toEqual([notify]);
    expect(await ranAfterStart()).toEqual([]);
});

it('only tells a cut-off SLSKD run, which would download its songs again', async () => {
    write(MARKS, { 'sync:slskd': 'first' });
    expect(await ranAfterStart()).toEqual(['notify:slskd']);
    expect(marks()).toEqual({});
});

it('leaves the second run out when the scheduled one starts first', async () => {
    write(MARKS, { sync: 'first' });
    recoverCutOffJobs();
    await runJob(JOBS.main);
    expect(await ran()).toEqual(['sync', 'notify']);
    await vi.advanceTimersByTimeAsync(AGAIN_MS);
    expect(await ran()).toEqual([]);
});

it.each([{ enabled: false, auto_sync: true }, { enabled: true, auto_sync: false }])('forgets a cut-off Lidarr job that was switched off since: %o', async settings => {
    write('lidarr.json', settings);
    write(MARKS, { 'sync:lidarr': 'first' });
    expect(await ranAfterStart()).toEqual([]);
    expect(marks()).toEqual({});
});

it('keeps the marks of the other jobs', async () => {
    write(MARKS, { 'sync:slskd': 'first' });
    await runJob(JOBS.main);
    await ran();
    expect(marks('seen-sync.json')).toEqual({ 'sync:slskd': 'first', sync: 'first' });
    expect(marks()).toEqual({ 'sync:slskd': 'first' });
});

/** A script that goes on until the test writes this file, or removes the directory. */
const until = (end: string) => `while [ -f package.json ] && [ ! -f ${end} ]; do sleep 0.01; done`;

it.each([[0, 1, 'first'], [1, 0, 'again']] as const)('marks the run that still goes on when two overlap, run %i ended first', async (first, last, left) => {
    for (const [i, run] of (['again', 'first'] as const).entries()) {
        write('package.json', { scripts: { sync: until(`end-${i}`), notify: 'true' } });
        await runJob(JOBS.main, run);
    }

    write(`end-${first}`, '');
    await waits[first];
    expect(marks()).toEqual({ sync: left });

    write(`end-${last}`, '');
    await waits[last];
    expect(marks()).toEqual({});
    await ran();
});

it('keeps the mark of a Lidarr run that still goes on when its automatic sync is switched off', async () => {
    write('package.json', { scripts: { 'sync:lidarr': until('end'), 'notify:lidarr': 'true' } });
    await runJob(JOBS.lidarr);
    write('lidarr.json', { enabled: true, auto_sync: false });
    await runJob(JOBS.lidarr);
    expect(marks()).toEqual({ 'sync:lidarr': 'first' });

    write('end', '');
    await ran();
    expect(marks()).toEqual({});
});

it.each(['{broken', 'null'])('starts with a marks file it cannot use: %s', async text => {
    writeFileSync(join(dir, MARKS), text);
    expect(await ranAfterStart()).toEqual([]);
});

it('runs a job also when its mark cannot be saved', async () => {
    mkdirSync(join(dir, MARKS));
    await runJob(JOBS.main);
    expect(await ran()).toEqual(['sync', 'notify']);
});

it('goes on when a script is missing', async () => {
    write('package.json', { scripts: {} });
    await expect(runJob(JOBS.main)).resolves.toBeUndefined();
    expect(marks()).toEqual({});
    write(MARKS, { 'sync:slskd': 'first' });
    expect(await ranAfterStart()).toEqual([]);
});
