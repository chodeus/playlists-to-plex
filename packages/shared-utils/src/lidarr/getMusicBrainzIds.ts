import axios from 'axios';
import { MusicBrainzLookup } from '@spotify-to-plex/shared-types/musicbrainz/MusicBrainzLookup';
import { getMusicBrainzCache, isRecentMiss, type MusicBrainzAlbumCache } from '../cache/getMusicBrainzCache';
import { musicBrainzGet } from './utils/musicBrainzGet';
import { findReleaseByBarcode } from './findReleaseByBarcode';
import { getMusicBrainzIdsByTextSearch, passesForTitle } from './getMusicBrainzIdsByTextSearch';
import { onlyOneIsRemix } from '../music/albumBaseTitle';
import { needsThisRelease } from '../music/isOtherRecording';
import { getAppleMusicAlbum } from '../applemusic/getAppleMusicAlbum';
import { isAppleMusicId, isMusicBrainzId, isSpotifyId } from '../sources/ids';
import { savedAppleMusicStorefronts } from '../sources/savedAppleMusicStorefronts';
import { getSpotifyEdition } from '../spotify/getSpotifyEdition';

// MusicBrainz files an Apple Music album under addresses of each storefront's own: the Harmony link asks for this one
const DEFAULT_STOREFRONT = 'us';
const appleMusicStorefronts = () => [...new Set([DEFAULT_STOREFRONT, ...savedAppleMusicStorefronts()])];
// MusicBrainz's Various Artists: the artist it credits a compilation of several artists' tracks to
const VARIOUS_ARTISTS = '89ad4ac3-39f7-470e-963a-56509c546377';

/** A URL MusicBrainz has on file, with the releases linked to it */
type MusicBrainzUrl = {
    id: string;
    resource: string;
    relations: {
        type: string;
        'type-id': string;
        direction: string;
        'target-type': string;
        ended?: boolean;
        release?: {
            id: string;
            title: string;
            disambiguation: string;
            status: string | null;
            'status-id': string | null;
            date: string;
            country: string;
            barcode: string | null;
            packaging: string | null;
            'packaging-id': string | null;
        };
    }[];
};

/** Response from MusicBrainz URL API: for one address the URL itself, for several the ones on file */
type MusicBrainzUrlResponse = MusicBrainzUrl | { urls: MusicBrainzUrl[] };

/**
 * Response from MusicBrainz Release API
 */
type MusicBrainzReleaseResponse = {
    id: string;
    title: string;
    status?: string | null;
    'release-group': {
        id: string;
        title: string;
        'primary-type': string;
        'primary-type-id': string;
        'secondary-types': string[];
        'secondary-type-ids': string[];
        disambiguation: string;
        'first-release-date': string;
    };
    'artist-credit': {
        artist: {
            id: string;
            name: string;
            'sort-name': string;
        };
    }[];
};

/** The addresses MusicBrainz can hold the album under: Spotify's, or Apple Music's and then the iTunes Store's older ones, in the US storefront and in each saved Apple Music playlist's; none for any other id. */
function storeAddresses(albumId: unknown): string[] {
    if (isSpotifyId(albumId))
        return [`https://open.spotify.com/album/${albumId}`];

    if (!isAppleMusicId(albumId))
        return [];

    const storefronts = appleMusicStorefronts();

    return [...storefronts.map(storefront => `https://music.apple.com/${storefront}/album/${albumId}`), ...storefronts.map(storefront => `https://itunes.apple.com/${storefront}/album/id${albumId}`)];
}

/** Resolves the album through the store addresses MusicBrainz holds for it: none on file is no verdict on whether it has the release group under its name. */
function lookupByStoreUrl(addresses: string[], storeTitle?: string): Promise<MusicBrainzLookup> {
    return answered(async () => {
        if (addresses.length === 0)
            return { status: 'not-found' };

        const urlApiUrl = `https://musicbrainz.org/ws/2/url?${addresses.map(address => `resource=${address}`).join('&')}&fmt=json&inc=release-rels`;
        const { data } = await musicBrainzGet<MusicBrainzUrlResponse>(urlApiUrl);
        // The ones on file come in an order of MusicBrainz's own
        const urls = 'urls' in data ? addresses.flatMap(address => data.urls.filter(url => url.resource === address)) : [data];

        const linked = urls.flatMap(url => url.relations ?? []).filter(rel => rel.direction === 'backward' && rel['target-type'] === 'release' && rel.release);
        // A link that has ended no longer leads to its release: one that has not goes first
        const releaseId = (linked.find(rel => !rel.ended) ?? linked[0])?.release?.id;

        return releaseId ? lookupRelease(releaseId, storeTitle) : { status: 'not-found' };
    });
}

/** The release as MusicBrainz has it now: its id, group and artist, and whether no other release of the group will do, by its title or by the store's. */
async function lookupRelease(askedId: string, storeTitle?: string): Promise<MusicBrainzLookup> {
    const releaseApiUrl = `https://musicbrainz.org/ws/2/release/${askedId}?inc=release-groups+artist-credits&fmt=json`;
    const releaseResponse = await musicBrainzGet<MusicBrainzReleaseResponse>(releaseApiUrl);

    // MusicBrainz's own id for it, the one Lidarr lists: the asked id can be an older one, or in another case
    const { id: releaseId, 'release-group': releaseGroup, 'artist-credit': credits } = releaseResponse.data;
    const artistId = credits?.[0]?.artist?.id;
    if (!releaseGroup?.id || !artistId)
        return { status: 'not-found' };

    const isRemix = storeTitle !== undefined && onlyOneIsRemix(storeTitle, releaseGroup.title);

    return { status: 'found', releaseGroupId: releaseGroup.id, artistId, releaseId, releaseRequired: isRemix || needsThisRelease(releaseResponse.data, releaseGroup.title) };
}

/** What a lookup found, and Spotify's word on whether the album is a single. Not `complete` when Spotify or Apple did not answer, or the album came without names: a search that needed them was never made. */
type Asked = { found: MusicBrainzLookup; complete: boolean; single?: boolean };

/** By the barcode Spotify has for the album: MusicBrainz can hold that edition with no link to Spotify. */
async function lookupByBarcode(albumId: string): Promise<Asked> {
    const { edition, single, answered: complete } = await getSpotifyEdition(albumId);
    if (!edition)
        return { found: { status: 'not-found' }, complete, single };

    const found = await answered(async () => {
        const releaseId = await findReleaseByBarcode(edition);

        return releaseId ? lookupRelease(releaseId, edition.title) : { status: 'not-found' };
    });

    return { found, complete, single };
}

/** Asks by the id itself: a Spotify or Apple Music id through the album's addresses there and then Spotify's barcode, a MusicBrainz release id as that release. */
async function lookupByAlbumId(albumId: string, storeTitle?: string): Promise<Asked> {
    const found = isMusicBrainzId(albumId) ? await lookupRequiredRelease(albumId, storeTitle) : await lookupByStoreUrl(storeAddresses(albumId), storeTitle);

    return found.status === 'not-found' && isSpotifyId(albumId) ? lookupByBarcode(albumId) : { found, complete: true };
}

/** By the listing's names; an Apple Music album these miss is asked for once more under the artist Apple names for the album itself, when that is another. */
async function lookupByNames(albumId: string, artistName: string, albumName: string, single?: boolean): Promise<Asked> {
    if (!isAppleMusicId(albumId))
        return { found: await getMusicBrainzIdsByTextSearch(artistName, albumName, async () => single), complete: true };

    let asked: ReturnType<typeof getAppleMusicAlbum> | undefined;
    const askApple = () => {
        asked ??= getAppleMusicAlbum(albumId, appleMusicStorefronts());

        return asked;
    };
    const askSingle = async () => {
        const { single: isSingle } = await askApple();

        return isSingle;
    };

    const found = await getMusicBrainzIdsByTextSearch(artistName, albumName, askSingle);
    if (found.status !== 'not-found' && !asked)
        return { found, complete: true };

    const apple = await askApple();
    if (found.status !== 'not-found')
        return { found, complete: apple.answered };

    if (!apple.artist || apple.artist.toLowerCase() === artistName.toLowerCase())
        return { found, complete: apple.answered };

    const byAlbumArtist = await getMusicBrainzIdsByTextSearch(apple.artist, albumName, askSingle);
    // Under Various Artists the title alone decides, and another compilation of that title would fit as well
    const byTitleAlone = byAlbumArtist.status === 'found' && byAlbumArtist.artistId === VARIOUS_ARTISTS;

    return { found: byTitleAlone ? found : byAlbumArtist, complete: true };
}

async function answered(ask: () => Promise<MusicBrainzLookup>): Promise<MusicBrainzLookup> {
    try {
        return await ask();
    } catch (error: unknown) {
        // A 404 is the ordinary case for a lookup by one address: it is not on file. A refusal (403) says nothing
        return axios.isAxiosError(error) && error.response?.status !== 404 ? { status: 'unavailable' } : { status: 'not-found' };
    }
}

export type GetMusicBrainzIdsOptions = {
    /** Bypass a recent cached miss, e.g. for an album just imported with Harmony. */
    recheckMiss?: boolean;
    /** The MusicBrainz release another source listed the album by: asked when the album's own id finds nothing. */
    otherReleaseId?: string;
};

/** Asks MusicBrainz which release and group the album has now, and caches that; keeps the entry when it cannot say. */
export async function recheckMusicBrainzRelease(spotifyAlbumId: string, albumName: string) {
    const cached = getMusicBrainzCache().get(spotifyAlbumId);
    if (!cached?.musicbrainz_release_id)
        return;

    const asked = await lookupAgain(spotifyAlbumId, cached.musicbrainz_release_id, albumName);
    if (asked.found.status === 'found')
        cacheAnswer(spotifyAlbumId, asked);
}

/** The album's MusicBrainz release group and artist: from the cache, else by its id or barcode, else by the release another source listed it by, else by its names. */
export async function getMusicBrainzIds(spotifyAlbumId: string, artistName?: string, albumName?: string, options: GetMusicBrainzIdsOptions = {}): Promise<MusicBrainzLookup> {
    const cache = getMusicBrainzCache();

    const cached = cache.get(spotifyAlbumId);
    const ask = () => lookup(spotifyAlbumId, artistName, albumName, options.otherReleaseId);
    if (cached && isSettled(cached, options))
        return fromCache(cached);

    if (cached) {
        const releaseId = cached.musicbrainz_release_id;

        return releaseId ? markRelease(cached, await lookupAgain(spotifyAlbumId, releaseId, albumName)) : replaceEntry(cached, await ask(), albumName);
    }

    if (!options.recheckMiss && cache.hasRecentMiss(spotifyAlbumId))
        return { status: 'not-found' };

    return cacheAnswer(spotifyAlbumId, await ask());
}

/** The whole lookup, with no cache: by the album's id or barcode, else by the other source's release, else by its names. */
async function lookup(albumId: string, artistName?: string, albumName?: string, otherReleaseId?: string): Promise<Asked> {
    const { found: own, complete, single } = await lookupByAlbumId(albumId, albumName);
    const other = own.status === 'not-found' && otherReleaseId ? await lookupByAlbumId(otherReleaseId, albumName) : undefined;
    const direct = other?.found ?? own;
    if (direct.status !== 'not-found')
        return { found: direct, complete };

    // The lookup by id finding nothing is not the answer, and the norm for a Spotify
    // id - only the name search can say the release group is genuinely absent
    if (!artistName || !albumName)
        return { found: direct, complete: false };

    const byNames = await lookupByNames(albumId, artistName, albumName, single);

    return { found: byNames.found, complete: complete && byNames.complete };
}

type Found = Extract<MusicBrainzLookup, { status: 'found' }>;

const isStoreId = (albumId: unknown) => isSpotifyId(albumId) || isAppleMusicId(albumId);

/** By a release no store named: kept only when no other will do, since only a store's edition is one to pin. */
async function lookupRequiredRelease(releaseId: string, storeTitle?: string): Promise<MusicBrainzLookup> {
    const found = await answered(() => lookupRelease(releaseId, storeTitle));

    return found.status === 'found' && !found.releaseRequired ? { status: 'found', releaseGroupId: found.releaseGroupId, artistId: found.artistId } : found;
}

/** By the album's id or barcode, else by the release it is cached with: a name search would not say whether that is another recording. */
async function lookupAgain(albumId: string, releaseId: string, storeTitle?: string): Promise<Asked> {
    const asked = await lookupByAlbumId(albumId, storeTitle);
    if (asked.found.status !== 'not-found')
        return asked;

    return { found: await lookupRequiredRelease(releaseId, storeTitle), complete: asked.complete };
}

function fromCache(cached: MusicBrainzAlbumCache): Found {
    return {
        status: 'found',
        releaseGroupId: cached.musicbrainz_release_group_id,
        artistId: cached.musicbrainz_artist_id,
        releaseId: cached.musicbrainz_release_id ?? undefined,
        releaseRequired: !!cached.musicbrainz_release_required
    };
}

/** Whether the album can be sent from its entry while MusicBrainz is busy: not from one cached before its release, or that release's flag, was kept. */
export function answersInOutage(cached: MusicBrainzAlbumCache) {
    return cached.musicbrainz_release_id === null || (cached.musicbrainz_release_id !== undefined && cached.musicbrainz_release_required !== undefined);
}

/** Whether the entry still answers for the album: a store's album without its release is asked for again in time, as a miss is. */
function isSettled(cached: MusicBrainzAlbumCache, { recheckMiss }: GetMusicBrainzIdsOptions) {
    if (cached.musicbrainz_release_id !== null || !isStoreId(cached.spotify_album_id))
        return answersInOutage(cached);

    return !recheckMiss && !!cached.edition_asked && isRecentMiss(cached.cached_at);
}

function cacheEntry(spotifyAlbumId: string, found: Found): Omit<MusicBrainzAlbumCache, 'cached_at'> {
    return {
        spotify_album_id: spotifyAlbumId,
        musicbrainz_release_group_id: found.releaseGroupId,
        musicbrainz_artist_id: found.artistId,
        musicbrainz_release_id: found.releaseId ?? null,
        musicbrainz_release_required: !!found.releaseRequired,
        edition_asked: true
    };
}

/** Caches a complete answer under the album's id; after any other, the next run asks again. */
function cacheAnswer(albumId: string, { found, complete }: Asked): MusicBrainzLookup {
    // Read again: another job or the web app can have saved an album during the lookup
    const cache = getMusicBrainzCache();
    if (complete && found.status === 'found')
        cache.add(cacheEntry(albumId, found));
    else if (complete && found.status === 'not-found')
        cache.addMiss(albumId);

    return found;
}

/** An entry cached before its release's flag was kept: MusicBrainz says whether only that release will do. */
function markRelease(cached: MusicBrainzAlbumCache, { found, complete }: Asked): MusicBrainzLookup {
    // Left for the next run: a release with no flag cannot say whether it must be pinned
    if (found.status === 'unavailable')
        return found;

    return cacheAnswer(cached.spotify_album_id, { found: found.status === 'found' ? found : fromCache(cached), complete });
}

/** What a new lookup makes of an entry without a release. One that finds nothing can have asked by another listing's names, so the entry goes only when its title is not the album's: an earlier version took near ones. */
async function replaceEntry(cached: MusicBrainzAlbumCache, { found, complete }: Asked, albumName = ''): Promise<MusicBrainzLookup> {
    const answer = complete && found.status === 'not-found'
        ? await answered(async () => (await passesForTitle(cached.musicbrainz_release_group_id, albumName) ? fromCache(cached) : found))
        : found;

    if (answer.status === 'unavailable')
        return cached.musicbrainz_release_id === null ? { ...fromCache(cached), unconfirmed: true } : answer;

    // Without the store's word the names can lead to the album's single
    if (!complete)
        return fromCache(cached);

    if (answer.status === 'not-found')
        getMusicBrainzCache().drop(cached);

    return cacheAnswer(cached.spotify_album_id, { found: answer, complete });
}
