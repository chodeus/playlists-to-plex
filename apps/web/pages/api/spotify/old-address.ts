import { generateError } from '@/helpers/errors/generateError';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';

/** old: whether the sign-in still goes over the website from before the app was renamed. */
export type GetOldAddressResponse = { old: boolean };

const OLD_SITE = 'https://chodeus.github.io/spotify-to-plex/';

const router = createRouter<NextApiRequest, NextApiResponse<GetOldAddressResponse>>()
    .get((_req, res) => {
        res.json({ old: !!process.env.SPOTIFY_API_REDIRECT_URI?.trim().startsWith(OLD_SITE) });
    });

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Spotify sign-in address", err);
    }
});
