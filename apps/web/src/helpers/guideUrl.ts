const REPOSITORY = 'https://github.com/chodeus/playlists-to-plex';
const GUIDE = 'https://chodeus.github.io/playlists-to-plex';
const COMMIT = process.env.NEXT_PUBLIC_SOURCE_COMMIT;

/** The code this app was built from, or the repository when the build was not given its commit. */
export const SOURCE_URL = COMMIT ? `${REPOSITORY}/tree/${COMMIT}` : REPOSITORY;

/** From nightly, not from the guide's website: main, which that is built from, has these steps only from 2.0.0 on. */
export const MOVING_URL = `${REPOSITORY}/blob/nightly/docs/installation.md#moving-from-the-old-name`;

/** A page of the guide's website: "integrations/lidarr", or "matching#fine-tune" for a part of one. */
export function guideUrl(page: string) {
    return `${GUIDE}/${page}`;
}
