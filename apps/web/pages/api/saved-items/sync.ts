import { generateError } from '@/helpers/errors/generateError';
import { syncRhythm } from '@/helpers/playlistCard';
import { describeHttpError } from '@spotify-to-plex/http-client/describeHttpError';
import { readJSON } from '@spotify-to-plex/plex-config/utils/fileUtils';
import type { SavedItem } from '@spotify-to-plex/shared-types/spotify/SavedItem';
import { isSyncRunning } from '@spotify-to-plex/shared-utils/utils/syncLock';
import { syncAlbums } from 'cronjob/albums';
import { syncPlaylists } from 'cronjob/playlists';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';

const router = createRouter<NextApiRequest, NextApiResponse>()
    // Starts the sync of one item, whatever its interval; its log says how it went
    .post(async (req, res) => {
        const { id } = req.query;
        const items = await readJSON<SavedItem[]>('spotify_saved_items.json');
        const item = items?.find(saved => saved.id === id);
        if (!item || !syncRhythm(item))
            return res.status(404).json({ error: 'No playlist or album with this id is kept in sync.' });

        const [type, sync] = item.type === 'spotify-album' ? ['albums', syncAlbums] as const : ['playlists', syncPlaylists] as const;
        // The full sync holds no single sync's lock between its steps
        if (isSyncRunning(type) || isSyncRunning('all'))
            return res.status(409).json({ error: 'Another sync is running. Wait for it to finish, then start this one again.' });

        sync(true, item).catch((error: unknown) => {
            console.error(`Sync of one of the ${type} failed: ${describeHttpError(error)}`);
        });

        res.json({ ok: true });
    });

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Sync", err);
    }
});
