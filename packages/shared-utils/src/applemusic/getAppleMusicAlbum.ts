import axios from 'axios';
import { describeHttpError } from '@spotify-to-plex/http-client/describeHttpError';
import { text } from '../sources/text';
import { RELEASE_KIND } from './releaseKind';

// Apple's lookup answers with a list: an album in it carries its id as a number
type Result = { collectionId?: unknown; artistName?: unknown; collectionName?: unknown };

/** The artist Apple names for the album itself, and whether it calls it a single or an EP, asked of its lookup in each storefront in turn. `answered` is false when none names it and one did not answer: that one may have the album. */
export async function getAppleMusicAlbum(albumId: string, storefronts: string[]): Promise<{ artist?: string; single?: boolean; answered: boolean }> {
    let answered = true;

    for (const storefront of storefronts) {
        try {
            const { data } = await axios.get<{ results?: unknown } | null>(`https://itunes.apple.com/lookup?id=${albumId}&country=${storefront}`, { timeout: 10_000 });
            if (!Array.isArray(data?.results))
                throw new TypeError('its answer has no list of results');

            const results: Result[] = data.results;
            const album = results.find(result => String(result.collectionId) === albumId);
            const artist = text(album?.artistName);
            if (artist)
                return { artist, single: RELEASE_KIND.test(text(album?.collectionName)), answered: true };
        } catch (error: unknown) {
            answered = false;
            console.log(`Apple did not say what album ${albumId} is in its "${storefront}" storefront: ${describeHttpError(error)}`);
        }
    }

    return { answered };
}
