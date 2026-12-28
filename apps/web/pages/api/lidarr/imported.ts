import { generateError } from '@/helpers/errors/generateError';
import { checkArrivalsSoon } from 'cronjob/arrivals';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';

const router = createRouter<NextApiRequest, NextApiResponse>()
    // Lidarr's webhook: "Download" is its name for an import. Every other event, its test included, needs only the answer
    .post((req, res) => {
        const { eventType, artist, tracks } = req.body ?? {};
        if (eventType === 'Download' && typeof artist?.name === 'string') {
            const titles = (Array.isArray(tracks) ? tracks : []).map(track => track?.title).filter(title => typeof title === 'string');
            checkArrivalsSoon({ artist: artist.name, titles });
        }

        res.json({ ok: true });
    });

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Lidarr", err);
    }
});
