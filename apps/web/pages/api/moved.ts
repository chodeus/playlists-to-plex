import { generateError } from '@/helpers/errors/generateError';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';
import { existsSync } from 'node:fs';

/** moved: whether this is the copy of the image at its old address. Only that one has the file, from the old-name job in docker-publish.yml. */
export type GetMovedResponse = { moved: boolean };

const router = createRouter<NextApiRequest, NextApiResponse<GetMovedResponse>>()
    .get((_req, res) => {
        res.json({ moved: existsSync('/app/moved') });
    });

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Image address", err);
    }
});
