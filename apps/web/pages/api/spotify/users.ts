import { generateError } from '@/helpers/errors/generateError';
import { getStorageDir } from "@spotify-to-plex/shared-utils/utils/getStorageDir";
import { SpotifyCredentials } from '@spotify-to-plex/shared-types/spotify/SpotifyCredentials';
import { SpotifyUser } from '@spotify-to-plex/shared-types/spotify/SpotifyUser';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createRouter } from 'next-connect';
import { existsSync, readFileSync } from 'node:fs';
import { writeJsonFileAtomic } from '@spotify-to-plex/shared-utils/utils/writeJsonFileAtomic';
import { join } from 'node:path';
import { findPickableHomeUser } from '@spotify-to-plex/plex-helpers/utils/plexSettingsFor';
import { describeHttpError } from '@spotify-to-plex/http-client/describeHttpError';

export type GetSpotifyUserResponse = SpotifyUser

// null takes the day away
const isPastDay = (value: unknown) => value === null || (typeof value === 'number' && value > 0 && value <= Date.now());

function applySettings(user: SpotifyUser, { sync, label, recent_context, connected_at }: { sync?: unknown, label?: unknown, recent_context?: unknown, connected_at?: number | null }) {
    if (typeof sync === 'boolean')
        user.sync = sync;

    if (typeof recent_context === 'boolean')
        user.recentContext = recent_context;

    if (typeof label === 'string')
        user.label = label;

    if (connected_at !== undefined)
        user.connected_at = connected_at ?? undefined;
}

const router = createRouter<NextApiRequest, NextApiResponse>()
    .get(
        async (_req, res) => {

            const credentialsPath = join(getStorageDir(), 'spotify.json')
            // No failure: the page would say that the accounts could not be read
            if (!existsSync(credentialsPath))
                return res.status(200).json([])

            const users: SpotifyCredentials[] = JSON.parse(readFileSync(credentialsPath, 'utf8'))

            return res.status(200).json(users.map(item => item.user))
        }
    )
    .put(
        async (req, res) => {

            const credentialsPath = join(getStorageDir(), 'spotify.json')
            if (!existsSync(credentialsPath))
                return res.status(400).json({ error: "No users are currently connected." })

            const { id, plex_home_user, connected_at } = req.body;

            if (connected_at !== undefined && !isPastDay(connected_at))
                return res.status(400).json({ error: "The day the account was connected must be today or earlier." })

            if (plex_home_user !== undefined && plex_home_user !== null && typeof plex_home_user !== 'string')
                return res.status(400).json({ error: "plex_home_user must be a Home user's uuid, or null for the owner." })

            // Asked before the file is read: a token refresh written meanwhile must not be overwritten
            let homeUser: Awaited<ReturnType<typeof findPickableHomeUser>>
            try {
                homeUser = typeof plex_home_user === 'string' ? await findPickableHomeUser(plex_home_user) : undefined
            } catch (error) {
                console.error(`Error fetching Plex Home users: ${describeHttpError(error)}`);

                return res.status(502).json({ error: 'Plex Home users could not be loaded' })
            }

            if (typeof plex_home_user === 'string' && !homeUser)
                return res.status(400).json({ error: "That Plex Home user can't be picked: it isn't in this Plex Home, or it's the owner or has a PIN." })

            const credentials: SpotifyCredentials[] = JSON.parse(readFileSync(credentialsPath, 'utf8'))
            const credential = credentials.find(item => item.user.id === id)
            if (!credential)
                return res.status(404).json({ error: "User is not found." })

            const { user } = credential;

            applySettings(user, req.body);

            // null goes back to the owner's account
            if (plex_home_user === null)
                delete user.plex_home_user;
            else if (homeUser)
                user.plex_home_user = { uuid: homeUser.uuid, title: homeUser.title };

            // Change the imtes
            writeJsonFileAtomic(credentialsPath, credentials)

            return res.status(200).json(credentials.map(item => item.user))
        }
    )
    .delete(
        async (req, res) => {

            const credentialsPath = join(getStorageDir(), 'spotify.json')
            if (!existsSync(credentialsPath))
                return res.status(400).json({ error: `No users are currently connected.` })

            const { id } = req.query
            if (typeof id !== 'string')
                return res.status(400).json({ error: `ID expected but none found` })

            let users: SpotifyCredentials[] = JSON.parse(readFileSync(credentialsPath, 'utf8'))
            if (!users.some(item => item.user.id === id))
                return res.status(400).json({ error: `User not found` })


            // Change the imtes
            users = users.filter(item => item.user.id !== id)
            writeJsonFileAtomic(credentialsPath, users)

            // The same shape as GET: the page keeps this as its user list
            return res.status(200).json(users.map(item => item.user))

        }

    )

export default router.handler({
    onError: (err: unknown, req: NextApiRequest, res: NextApiResponse) => {
        generateError(req, res, "Spotify import", err);
    },
});


