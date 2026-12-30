import { albumBaseTitle, albumEdition } from '../music/albumBaseTitle';
import { compareTitles } from '../music/compareTitles';
import { hasWords } from '../music/foldedWords';
import { sameBaseTitle } from '../music/isOtherRecording';
import { titleNumbers, wordsWithDigits } from '../music/titleNumbers';

// "Use Your Illusion I" and "II" are one letter apart, which no similarity threshold can see
function numbersIn(title: string) {
    const numbers = titleNumbers(title);

    return numbers.sort().join(' ');
}

const THRESHOLD = 0.8;
const similar = (a: string, b: string, needed = THRESHOLD) => compareTitles(a, b).similarity >= needed;

// Every compilation has this artist, so only the title tells "New Wave Hits Of The 80s" from "New Wave Club Hits of the 80s"
const VARIOUS_ARTISTS = 'Various Artists';

type Credit = { name?: string; artist?: { name?: string } };

/** Every name a MusicBrainz artist credit goes by: as credited there, and the artist's own. */
export function creditedNames(credits: Credit[] = []) {
    return credits.flatMap(credit => [credit.name, credit.artist?.name]).filter((name): name is string => !!name);
}

/** Whether a MusicBrainz release group is the album, judging artist and album each on their own. */
export function validateMusicBrainzMatch(artistName: string, albumName: string, mbArtistNames: string[], mbAlbumName: string, mbSecondaryTypes: string[] = []) {
    // Any credited name will do: collaborators come in any order, and a renamed act is credited under either name
    const artistMatches = mbArtistNames.some(name => similar(artistName, name));
    const album = albumEdition(albumName);
    const mbAlbum = albumBaseTitle(mbAlbumName);

    // MusicBrainz marks a live album with the Live type rather than "(Live)" in its title
    if (album.live && !mbSecondaryTypes.includes('Live'))
        return false;

    // The same title with "&" for "and" scores under the threshold once "&" is dropped; "+" and "=" both fold to nothing
    const sameTitle = hasWords(album.base) && hasWords(mbAlbum) && (sameBaseTitle(album.base, mbAlbum) || wordsWithDigits(album.base) === wordsWithDigits(mbAlbum));

    return artistMatches && numbersIn(album.base) === numbersIn(mbAlbum) && (sameTitle || similar(album.base, mbAlbum, mbArtistNames.includes(VARIOUS_ARTISTS) ? 1 : THRESHOLD));
}
