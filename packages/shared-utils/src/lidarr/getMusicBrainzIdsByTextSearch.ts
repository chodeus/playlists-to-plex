import { MusicBrainzTextSearchResponse } from '@spotify-to-plex/shared-types/musicbrainz/MusicBrainzTextSearchResponse';
import { MusicBrainzReleaseSearchResponse } from '@spotify-to-plex/shared-types/musicbrainz/MusicBrainzReleaseSearchResponse';
import { MusicBrainzLookup } from '@spotify-to-plex/shared-types/musicbrainz/MusicBrainzLookup';
import { albumBaseTitle, onlyOneIsRemix } from '../music/albumBaseTitle';
import { areOtherEditions, needsThisRelease, sameBaseTitle, sameFullTitle, sameNumberedTitle } from '../music/isOtherRecording';
import { musicBrainzGet } from './utils/musicBrainzGet';
import { creditedNames, validateMusicBrainzMatch } from './validateMusicBrainzMatch';

// Enough candidates to get past a stronger-scoring wrong answer. The right
// release group is regularly not the top hit: searching "Billy Idol New Wave
// Hits Of The 80s" ranks the self-titled "Billy Idol" first
const SEARCH_LIMIT = 10;

/** A release group or release from a search, in the shape the match reads. */
type Candidate = {
    releaseGroupId: string;
    // Releases only: the release, its status and its group's title
    releaseId?: string;
    status?: string | null;
    groupTitle?: string;
    title: string;
    credits: MusicBrainzTextSearchResponse['release-groups'][number]['artist-credit'];
    // "Album", "Single" or "EP", and none for a group MusicBrainz has no type for
    primaryType?: string | null;
    secondaryTypes?: string[];
};

/** Whether the store calls the album a single or an EP; undefined when it does not say. */
export type AskSingle = () => Promise<boolean | undefined>;

// Lucene syntax characters, which would otherwise change what the query means
function escapeLucene(value: string) {
    return value.replace(/[!"#$%&'()*+:;<=>?@[\\\]^{|}~-]/g, String.raw`\$&`);
}

function searchUrl(entity: 'release-group' | 'release', query: string) {
    return `https://musicbrainz.org/ws/2/${entity}/?query=${encodeURIComponent(query)}&fmt=json&limit=${SEARCH_LIMIT}`;
}

const fromGroup = (group: MusicBrainzTextSearchResponse['release-groups'][number]): Candidate => ({
    releaseGroupId: group.id,
    title: group.title,
    credits: group['artist-credit'],
    primaryType: group['primary-type'],
    secondaryTypes: group['secondary-types']
});

async function searchReleaseGroups(query: string): Promise<Candidate[]> {
    const { data } = await musicBrainzGet<MusicBrainzTextSearchResponse>(searchUrl('release-group', query));

    return (data['release-groups'] ?? []).map(fromGroup);
}

async function searchReleases(query: string): Promise<Candidate[]> {
    const { data } = await musicBrainzGet<MusicBrainzReleaseSearchResponse>(searchUrl('release', query));

    return (data.releases ?? []).map(release => ({
        releaseGroupId: release['release-group']?.id,
        releaseId: release.id,
        status: release.status ?? null,
        groupTitle: release['release-group']?.title,
        title: release.title,
        credits: release['artist-credit'],
        primaryType: release['release-group']?.['primary-type'],
        secondaryTypes: release['release-group']?.['secondary-types']
    }));
}

function isAlbum(candidate: Candidate, artistName: string, albumName: string) {
    if (!candidate.releaseGroupId || !candidate.credits?.[0]?.artist?.id)
        return false;

    const title = candidate.title || '';
    // A "Japanese Edition" filed under the plain album still leads to that album
    if ([title, candidate.groupTitle ?? title].every(name => areOtherEditions(name, albumName)))
        return false;

    // A long title is near enough to its remix's, and a remix is never the original
    if (onlyOneIsRemix(title, albumName))
        return false;

    const names = creditedNames(candidate.credits);
    // All compilations by several artists share this one, so a near title is another one: "New Wave Hits Of The 80s" is not "New Wave Club Hits of the 80s"
    if (names.includes('Various Artists') && !sameNumberedTitle(title, albumName))
        return false;

    return validateMusicBrainzMatch(artistName, albumName, names, title, candidate.secondaryTypes ?? []);
}

/** Whether the group passes for an album of this title, whichever artist the album is listed under. */
export async function passesForTitle(releaseGroupId: string, albumName: string) {
    const { data } = await musicBrainzGet<MusicBrainzTextSearchResponse['release-groups'][number]>(`https://musicbrainz.org/ws/2/release-group/${releaseGroupId}?inc=artist-credits&fmt=json`);
    const group = fromGroup(data);

    return isAlbum(group, creditedNames(group.credits ?? [])[0] ?? '', albumName);
}

const artistIds = ({ credits = [] }: Candidate) => credits.map(credit => credit.artist?.id);

/** Of candidates no title tells apart, the first of the store's kind: "Meteora" is an album and, before it in MusicBrainz's list, a single. */
async function ofStoreKind(tied: Candidate[], askSingle: AskSingle) {
    const singles = tied.filter(candidate => candidate.primaryType !== 'Album');
    if (singles.length === 0 || singles.length === tied.length)
        return tied[0];

    const single = await askSingle();

    return single === undefined ? tied[0] : tied.find(candidate => singles.includes(candidate) === single);
}

/** The best candidate that is the album and its rank: an exact title before a near one, then an Official release; 0 is an exact group or Official release. Within a rank, the album's full title goes first, then the artist of that exact name, then the store's kind of release. */
async function bestMatch(candidates: Candidate[], artistName: string, albumName: string, askSingle: AskSingle): Promise<{ found: MusicBrainzLookup; rank: number } | undefined> {
    const albums = candidates.filter(candidate => isAlbum(candidate, artistName, albumName));
    // "Anastácia" is another singer than "Anastacia", with an album under her own name too
    const ofThatName = new Set(albums.filter(({ credits }) => creditedNames(credits).some(name => name.toLowerCase() === artistName.toLowerCase())).flatMap(artistIds));
    const isOtherArtist = (candidate: Candidate) => Number(!artistIds(candidate).some(id => ofThatName.has(id)));
    const rankOf = (candidate: Candidate) => (sameBaseTitle(candidate.title, albumName) ? 0 : 2) + (candidate.releaseId && candidate.status !== 'Official' ? 1 : 0);
    // "Meteora (20th Anniversary Edition)" is an album beside "Meteora"
    const isOtherTitle = (candidate: Candidate) => Number(!sameFullTitle(candidate.title, albumName));
    const order = (a: Candidate, b: Candidate) => rankOf(a) - rankOf(b) || isOtherTitle(a) - isOtherTitle(b) || isOtherArtist(a) - isOtherArtist(b);
    const [first, ...others] = albums.sort(order);
    if (!first)
        return undefined;

    const best = await ofStoreKind([first, ...others.filter(other => order(first, other) === 0 && sameBaseTitle(first.title, other.title))], askSingle);
    const artistId = best?.credits?.[0]?.artist?.id;
    if (!best || !artistId)
        return undefined;

    const rank = rankOf(best);
    // An edition (its group's own title) or a pseudo-release (a translated one): any release of the group will do
    if (!best.releaseId || !needsThisRelease(best, best.groupTitle ?? best.title))
        return { found: { status: 'found', releaseGroupId: best.releaseGroupId, artistId }, rank };

    return { found: { status: 'found', releaseGroupId: best.releaseGroupId, artistId, releaseId: best.releaseId, releaseRequired: true }, rank };
}

/**
 * Get MusicBrainz IDs using text search (fallback method)
 * Uses artist and album names to search MusicBrainz, and asks the store only when an album and a group of another type share the title
 */
export async function getMusicBrainzIdsByTextSearch(artistName: string, albumName: string, askSingle: AskSingle): Promise<MusicBrainzLookup> {
    // Fielded first so the words land in the right fields; the loose query is a second chance.
    // Labels stay out: no release group is titled "Bugatti (Explicit Version)"
    const albumTitle = albumBaseTitle(albumName);
    const fielded = (field: string) => `artist:"${escapeLucene(artistName)}" AND ${field}:"${escapeLucene(albumTitle)}"`;
    const loose = `${artistName} ${albumTitle}`;
    // Releases last: MusicBrainz may file a remix or instrumental single as a release in the original single's group, under the original's title
    const searches: [(query: string) => Promise<Candidate[]>, string][] = [
        [searchReleaseGroups, fielded('releasegroup')],
        [searchReleaseGroups, loose],
        [searchReleases, fielded('release')],
        [searchReleases, loose]
    ];

    let kept: { found: MusicBrainzLookup; rank: number } | undefined;

    for (const [search, query] of searches) {
        let candidates;
        try {
            candidates = await search(query);
        } catch (_e: unknown) {
            // A MusicBrainz that errored told us nothing - saying "not found"
            // here would cache an outage as a permanent miss
            return { status: 'unavailable' };
        }

        const match = await bestMatch(candidates, artistName, albumName, askSingle);
        // Anything but an exact group or Official release waits on the later searches: one may hold it, such as a remix filed as a release
        if (match?.rank === 0)
            return match.found;

        if (match && (!kept || match.rank < kept.rank))
            kept = match;
    }

    return kept?.found ?? { status: 'not-found' };
}
