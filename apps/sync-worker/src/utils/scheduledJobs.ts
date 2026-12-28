import type { ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getLidarrSettings } from "@spotify-to-plex/plex-config/functions/getLidarrSettings";
import { getSlskdSettings } from "@spotify-to-plex/plex-config/functions/getSlskdSettings";
import { getStorageDir } from "@spotify-to-plex/shared-utils/utils/getStorageDir";
import { STALE_MS } from "@spotify-to-plex/shared-utils/utils/syncLock";
import { writeJsonFileAtomic } from "@spotify-to-plex/shared-utils/utils/writeJsonFileAtomic";
import { runScript } from "./runScript";

type Job = {
    name: string;
    script: 'sync' | 'sync:lidarr' | 'sync:slskd';
    notify: 'notify' | 'notify:lidarr' | 'notify:slskd';
    /** Whether a second run minutes after the first does no harm. */
    repeatable: boolean;
    settings?: () => Promise<{ enabled: boolean; auto_sync: boolean }>;
};

/** What the scheduler runs once a day. */
export const JOBS = {
    main: { name: 'Main', script: 'sync', notify: 'notify', repeatable: true },
    lidarr: { name: 'Lidarr', script: 'sync:lidarr', notify: 'notify:lidarr', repeatable: true, settings: getLidarrSettings },
    // It would download again what the first run got and Plex does not list yet
    slskd: { name: 'SLSKD', script: 'sync:slskd', notify: 'notify:slskd', repeatable: false, settings: getSlskdSettings }
} satisfies Record<string, Job>;

// A killed run's lock counts as held for this long
export const AGAIN_MS = STALE_MS;

// The jobs whose end the scheduler did not see, because it stopped first. "again" is the run that makes up for a cut-off one
const MARKS_FILE = 'scheduled_runs.json';
type Run = 'first' | 'again';
type Marks = Partial<Record<Job['script'], Run>>;

function readMarks(): Marks {
    const path = join(getStorageDir(), MARKS_FILE);
    if (!existsSync(path))
        return {};

    try {
        return { ...JSON.parse(readFileSync(path, 'utf8')) as Marks };
    } catch (error) {
        // Costs no more than waiting for the next scheduled run
        console.error(`Error reading ${MARKS_FILE}:`, error);

        return {};
    }
}

function mark(script: Job['script'], run?: Run) {
    try {
        writeJsonFileAtomic(join(getStorageDir(), MARKS_FILE), { ...readMarks(), [script]: run }, 2);
    } catch (error) {
        // The job matters more than its mark
        console.error(`Error writing ${MARKS_FILE}:`, error);
    }
}

async function isSwitchedOn({ name, settings }: Job) {
    if (!settings)
        return true;

    const { enabled, auto_sync } = await settings();
    if (!enabled)
        console.log(`ℹ️ ${name} integration is not enabled. Skipping sync.`);
    else if (!auto_sync)
        console.log(`ℹ️ ${name} automatic synchronization is not enabled. Skipping sync.`);

    return enabled && auto_sync;
}

function tell({ notify }: Job) {
    try {
        runScript(notify).on('error', error => { console.error('❌ Failed to start the notification process:', error) });
    } catch (error) {
        console.error('❌ Failed to start the notification process:', error);
    }
}

const planned = new Map<Job['script'], NodeJS.Timeout>();
const running = new Map<ChildProcess, { script: Job['script']; run: Run }>();

/** Leaves a job marked as its newest run that still goes on, or not at all: a run that started late can overlap the next. */
function settleMark(script: Job['script']) {
    mark(script, [...running.values()].filter(other => other.script === script).at(-1)?.run);
}

/** Runs a job unless it is switched off, and tells Discord after every exit: a run that ended with an error is told too. */
export async function runJob(job: Job, run: Run = 'first') {
    const { name, script } = job;
    clearTimeout(planned.get(script));
    console.log(`\n📅 ${name} sync due at ${new Date().toISOString()}`);

    const notStarted = (error: unknown) => {
        settleMark(script);
        console.error(`❌ Failed to start the ${name} sync:`, error);
    };

    try {
        if (!await isSwitchedOn(job)) {
            settleMark(script);

            return;
        }

        mark(script, run);
        const child = runScript(script);
        running.set(child, { script, run });
        child.on('exit', code => {
            running.delete(child);
            settleMark(script);
            if (code === 0)
                console.log(`✅ ${name} sync ended at ${new Date().toISOString()}`);
            else
                console.error(`❌ ${name} sync failed with exit code ${code} at ${new Date().toISOString()}`);

            tell(job);
        });
        child.on('error', error => {
            running.delete(child);
            notStarted(error);
        });
    } catch (error) {
        notStarted(error);
    }
}

/** For the scheduler's start: a job that was cut off runs again soon, but only once. After that, or when it is not repeatable, it is only told. */
export function recoverCutOffJobs() {
    const marks = readMarks();

    for (const job of Object.values<Job>(JOBS)) {
        const { name, script, repeatable } = job;
        const cutOff = marks[script];
        if (!cutOff)
            continue;

        const again = repeatable && cutOff !== 'again';
        console.log(`⏯️  The last ${name} sync was cut off. ${again ? `It runs again in ${AGAIN_MS / 60_000} minutes` : 'It waits for its next scheduled run'}`);
        planned.set(script, setTimeout(() => {
            if (again) {
                runJob(job, 'again');

                return;
            }

            mark(script);
            tell(job);
        }, AGAIN_MS));
    }
}
