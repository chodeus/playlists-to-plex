import { albumBaseTitle, editionNames } from './albumBaseTitle';
import { foldedWords, withoutApostrophes } from './foldedWords';
import { wordsWithDigits } from './titleNumbers';

function sameWords(a: string, b: string, read: (title: string) => string) {
    const folded = (title: string) => foldedWords(read(title).replace(/&/g, ' and '));

    // An apostrophe splits its word or joins it: "Rock'n'Roll" is "Rock 'n' Roll", and "Y'all" is "Yall"
    return folded(a) === folded(b) || folded(withoutApostrophes(a)) === folded(withoutApostrophes(b));
}

/** Whether two album titles match, edition labels included, once case, accents and punctuation are set aside, "&" read as "and". */
export function sameFullTitle(a: string, b: string) {
    return sameWords(a, b, title => title);
}

/** Whether two album titles match as `sameFullTitle` has it, with their edition labels set aside too. */
export function sameBaseTitle(a: string, b: string) {
    return sameWords(a, b, albumBaseTitle);
}

/** Whether two titles match as `sameBaseTitle` has it, or once their numbers are written alike: "Hits, Vol. Two" is "Hits Volume 2". */
export function sameNumberedTitle(a: string, b: string) {
    return sameBaseTitle(a, b) || wordsWithDigits(albumBaseTitle(a)) === wordsWithDigits(albumBaseTitle(b));
}

/** Whether a release is another recording than its group's title, such as a remix in the original single's group ("Fame (2009)" counts). */
export function isOtherRecording(releaseTitle: string, groupTitle: string) {
    return !sameBaseTitle(releaseTitle, groupTitle);
}

/** Whether no other release of its group will do: another recording, and not a pseudo-release (a translated title). */
export function needsThisRelease(release: { title: string; status?: string | null }, groupTitle: string) {
    return release.status !== 'Pseudo-Release' && isOtherRecording(release.title, groupTitle);
}

/** Whether two album titles that differ both name an edition, and none the same: "Diamond Edition" and "Ruby Edition" are two albums. */
export function areOtherEditions(a: string, b: string) {
    if (sameFullTitle(a, b))
        return false;

    const [names, others] = [editionNames(a), editionNames(b)];

    return names.length > 0 && others.length > 0 && !names.some(name => others.includes(name));
}
