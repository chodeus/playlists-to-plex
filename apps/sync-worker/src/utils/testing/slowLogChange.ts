// Another job: a process of its own that is in the middle of changing a log when the test changes it too
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeNestedSyncLogs } from '../changeNestedSyncLogs';
import { changeSyncType } from '../changeSyncType';

const flag = (name: string) => join(process.env.STORAGE_DIR!, name);
const pause = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) };

function untilAsked() {
    writeFileSync(flag('changing'), '');

    for (let waited = 0; !existsSync(flag('asked')) && waited < 20_000; waited += 5)
        pause(5);

    // Long enough for the test's own change to end, if it does not wait for this one
    pause(100);
}

if (process.argv[2] === 'runs')
    changeSyncType('mqtt', () => {
        untilAsked();

        return { type: 'mqtt', start: 1, status: 'running' };
    });
else
    changeNestedSyncLogs('mqtt', () => {
        untilAsked();

        return [{ id: 'm1', title: 'Published', start: 1 }];
    });
