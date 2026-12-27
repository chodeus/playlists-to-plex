import { createHash, randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getStorageDir } from './getStorageDir';

/**
 * One run of each sync at a time: a lock file in the temp directory the web server and the scheduler
 * share, per storage directory so separate installs never meet. A lock a restart left is cleared: see STALE_MS.
 */
function lockPath(name: string) {
    const storage = createHash('sha256')
        .update(resolve(getStorageDir()))
        .digest('hex')
        .slice(0, 12);
    const dir = join(tmpdir(), 'spotify-to-plex-locks', storage);
    mkdirSync(dir, { recursive: true });

    return join(dir, `${name}.lock`);
}

type Holder = { pid: number; token: string };

function readHolder(path: string): Holder | undefined {
    let text: string;
    try {
        text = readFileSync(path, 'utf8');
    } catch (error) {
        // Only a lock that is gone has no holder: any other read failure leaves a live one unproven
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
            return undefined;

        throw error;
    }

    try {
        const holder = JSON.parse(text) as Partial<Holder>;

        return typeof holder.pid === 'number' && typeof holder.token === 'string' ? { pid: holder.pid, token: holder.token } : undefined;
    } catch {
        // Half-written: its age decides, see MID_WRITE_MS
        return undefined;
    }
}

// A lock it cannot read is not the token's, so the caller leaves it alone
function hasToken(path: string, token: string | undefined) {
    try {
        return readHolder(path)?.token === token;
    } catch {
        return false;
    }
}

function isAlive(pid: number) {
    try {
        process.kill(pid, 0);

        return true;
    } catch (error) {
        // EPERM: the process exists, it is just not ours to signal
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

// An unreadable lock this young is a holder still writing it; an older one, a holder that died doing so
const MID_WRITE_MS = 60_000;

// A holder touches its lock this often. A restarted container hands the same pids out again, so a
// live pid alone does not prove the holder lives: a lock untouched for STALE_MS was left behind
const HEARTBEAT_MS = 30_000;
export const STALE_MS = 5 * 60_000;

function ageMs(path: string) {
    try {
        return Date.now() - statSync(path).mtimeMs;
    } catch {
        return Number.POSITIVE_INFINITY;
    }
}

function isHeld(holder: Holder | undefined, age: number) {
    return !!holder && isAlive(holder.pid) && age < STALE_MS;
}

/** Whether a run of this sync holds its lock now. A lock left by a process that has since died does not count. */
export function isSyncRunning(name: string) {
    const path = lockPath(name);

    return isHeld(readHolder(path), ageMs(path));
}

// Moved aside before it is deleted: a lock another run took after this one judged it stale goes back
function clearStale(path: string, judged: Holder | undefined) {
    const aside = `${path}.${randomUUID()}`;
    try {
        renameSync(path, aside);
    } catch (error) {
        // Another run cleared it first
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
            return;

        throw error;
    }

    try {
        if (!hasToken(aside, judged?.token))
            linkSync(aside, path);
    } catch (error) {
        // EEXIST: yet another run took the lock meanwhile, and holds it now
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
            throw error;
    } finally {
        rmSync(aside, { force: true });
    }
}

function acquire(name: string): (() => void) | undefined {
    const path = lockPath(name);
    const token = randomUUID();

    // Twice at most: the second try follows a lock that was just released, or cleared because its holder died
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            // wx fails when the file exists, so of two runs starting together only one creates it
            writeFileSync(path, JSON.stringify({ pid: process.pid, token } satisfies Holder), { flag: 'wx' });
            const ours = () => hasToken(path, token);
            const heartbeat = setInterval(() => {
                // A throw in a timer would end the process: a touch that fails just leaves the lock to age
                try {
                    if (ours())
                        utimesSync(path, new Date(), new Date());
                } catch { /* gone or unwritable */ }
            }, HEARTBEAT_MS);
            heartbeat.unref();

            return () => {
                clearInterval(heartbeat);
                // Only our own: a lock another run took after this one's was cleared stays
                if (ours())
                    rmSync(path, { force: true });
            };
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
                throw error;

            const holder = readHolder(path);
            const age = ageMs(path);
            // Released since the failed create. Clearing now could move aside a lock that was taken since
            if (age === Number.POSITIVE_INFINITY)
                continue;

            if (holder ? isHeld(holder, age) : age < MID_WRITE_MS)
                return undefined;

            clearStale(path, holder);
        }
    }

    return undefined;
}

/** How long a scheduled run waits for one started by hand: its next turn is a day away. */
export const SCHEDULED_WAIT_MS = 30 * 60_000;

/**
 * Runs the sync unless a run of it is still going after waitMs; that one is left to finish and this
 * returns undefined without starting. The lock is released however the run ends.
 */
export async function runExclusive<T>(name: string, run: () => Promise<T>, waitMs = 0): Promise<T | undefined> {
    const release = acquire(name) ?? (waitMs > 0 ? await waitForLock(name, waitMs) : undefined);
    if (!release) {
        console.log(`The ${name} sync is already running; not starting another`);

        return undefined;
    }

    try {
        return await run();
    } finally {
        release();
    }
}

const WAIT_POLL_MS = 250;

/** Takes the lock, waiting while another run holds it; undefined when still held after waitMs */
export async function waitForLock(name: string, waitMs: number) {
    const deadline = Date.now() + waitMs;

    for (;;) {
        const release = acquire(name);
        if (release || Date.now() >= deadline)
            return release;

        await new Promise(resolve => { setTimeout(resolve, WAIT_POLL_MS) });
    }
}

const CHANGE_TRIES = 100;
const CHANGE_PAUSE_MS = 5;
const pause = new Int32Array(new SharedArrayBuffer(4));

/** Runs a change of a file that several processes read and write back whole, one at a time. After half a second it goes on without the lock: a sync must not stop for its log. */
export function changeAlone(name: string, change: () => void) {
    let release: (() => void) | undefined;

    try {
        release = acquire(name);

        for (let tries = 1; !release && tries < CHANGE_TRIES; tries++) {
            Atomics.wait(pause, 0, 0, CHANGE_PAUSE_MS);
            release = acquire(name);
        }
    } catch { /* the lock cannot be made, on a full disk say */ }

    try {
        change();
    } finally {
        release?.();
    }
}
