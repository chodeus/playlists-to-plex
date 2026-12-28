import { generateError } from '@/helpers/errors/generateError';
import { runningParts } from '@/helpers/runningParts';
import { markCutShort, syncProblem } from '@spotify-to-plex/shared-utils/sync/syncProblem';
import { isSyncRunning } from '@spotify-to-plex/shared-utils/utils/syncLock';
import { readJSON } from '@spotify-to-plex/plex-config/utils/fileUtils';
import type { SyncLogCollection, SyncType, SyncTypeLogCollection } from '@spotify-to-plex/shared-types/common/sync';
import type { SavedItem } from '@spotify-to-plex/shared-types/spotify/SavedItem';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';

const router = createRouter<NextApiRequest, NextApiResponse<{ problem?: string }>>()
    .get(async (_req, res) => {
        const running = runningParts();
        const [runs, logs, savedItems] = await Promise.all([
            readJSON<SyncTypeLogCollection>('sync_type_log.json'),
            readJSON<SyncLogCollection>('sync_log.json'),
            readJSON<SavedItem[]>('spotify_saved_items.json')
        ]);

        // Asked again, for a run that started while the logs were read
        const isRunning = (type: SyncType) => running.includes(type) || isSyncRunning(type);

        res.status(200).json({ problem: syncProblem(markCutShort(runs, isRunning), logs, savedItems ?? []) });
    });

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Sync status", err);
    }
});
