import { generateError } from '@/helpers/errors/generateError';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';
import { existsSync, readFileSync } from 'node:fs';

// Only the copy of the image at its old address has this file: the old-name job in docker-publish.yml adds it
const MOVED_TO = '/app/moved-to';

/** image: the address to change the container to, when it runs the copy at the old one. */
export type GetMovedToResponse = { image?: string };

const router = createRouter<NextApiRequest, NextApiResponse<GetMovedToResponse>>()
    .get((_req, res) => {
        res.json(existsSync(MOVED_TO) ? { image: readFileSync(MOVED_TO, 'utf8').trim() } : {});
    });

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Image address", err);
    }
});
