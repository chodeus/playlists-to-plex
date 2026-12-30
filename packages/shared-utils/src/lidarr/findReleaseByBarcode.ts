import type { MusicBrainzReleaseSearchResponse } from '@spotify-to-plex/shared-types/musicbrainz/MusicBrainzReleaseSearchResponse';
import type { SpotifyEdition } from '../spotify/getSpotifyEdition';
import { onlyOneIsRemix, originalTitle } from '../music/albumBaseTitle';
import { musicBrainzGet } from './utils/musicBrainzGet';
import { creditedNames, validateMusicBrainzMatch } from './validateMusicBrainzMatch';

type Release = MusicBrainzReleaseSearchResponse['releases'][number];

/** The id of the release MusicBrainz has under the edition's barcode, when its artist and title are the edition's too, or a remix's title is its original's. */
export async function findReleaseByBarcode(edition: SpotifyEdition): Promise<string | undefined> {
    const { barcode, title, artists } = edition;
    // MusicBrainz keeps a barcode as it was entered, with leading zeros or without
    const spellings = new Set([barcode, ...[12, 13, 14].map(length => barcode.padStart(length, '0'))]);
    const query = `barcode:(${[...spellings].join(' OR ')})`;
    const { data } = await musicBrainzGet<MusicBrainzReleaseSearchResponse>(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(query)}&fmt=json`);

    // MusicBrainz can say only in its comment that "Run" is the "extended remixes"
    const original = originalTitle(title);
    const titles = onlyOneIsRemix(title, original) ? [title, original] : [title];

    // A pseudo-release is a translated title of another release, never one to import
    const isEdition = (release: Release) => release.status !== 'Pseudo-Release' && artists.some(artist => titles.some(name => validateMusicBrainzMatch(artist, name, creditedNames(release['artist-credit']), release.title, release['release-group']?.['secondary-types'])));
    const [best] = (data.releases ?? []).filter(isEdition).sort((a, b) => rank(a, edition) - rank(b, edition));

    return best?.id;
}

/** A CD can share the barcode, and so can a digital release with other tracks: Spotify's is digital, with its number of tracks. */
function rank(release: Release, { trackCount }: SpotifyEdition) {
    const digital = release.media?.every(medium => medium.format === 'Digital Media');

    return (release['track-count'] === trackCount ? 0 : 4) + (release.status === 'Official' ? 0 : 2) + (digital ? 0 : 1);
}
