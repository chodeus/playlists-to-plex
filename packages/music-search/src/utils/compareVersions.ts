import { foldedWords } from "@spotify-to-plex/shared-utils/music/foldedWords";
import { getState } from "../functions/state/getState";

// "(radio edit)", "[live]", "{dub}" and the trailing " - Radio Edit" form Spotify uses; Plex tags also use "–" and "—"
const BRACKETED = /\(([^)]*)\)|\[([^\]]*)]|{([^}]*)}/g;
const DASH = /\s[–—-]\s/;
const TRAILING_DASH = new RegExp(`${DASH.source}(.+)$`);

// "(feat. X)", "(with X)", "(& X)" - a credit, not a version of the recording
const CREDIT = /^(?:feat|feats|featuring|ft|with|w)\b|^[&+]/;
// "From \"8 Mile\" Soundtrack" - provenance, not a version
const PROVENANCE = /^from\b/;
const YEAR = /\b(?:19|20)\d{2}\b/g;
const YEAR_ONLY = /^\s*(?:19|20)\d{2}\s*$/;
// Tags set a qualifier apart with an en or em dash or a colon as often as with " - "
const QUALIFIER_TAIL = new RegExp(String.raw`${DASH.source}(.+)$|:\s(.+)$`);
// "03 - Stronger" is a track number in a tag, not "Stronger" as a version
const TRACK_NUMBER = /^\s*\d+\s*$/;
// Acts get joined many ways - "A & B", "A x B", "A Vs. B" - and each side is a
// credit in its own right
const ACT_SEPARATOR = /\s*(?:&|\+|,|\/|\bvs\.?|\bversus\b|\bx\b)\s*/;

// Qualifiers that name no particular version. Longest first so "main mix" is
// removed whole rather than leaving a bare "mix" behind
const STRUCTURAL = ['digital album version', 'album version', 'bonus track', 'main mix', 'radio mix', 'main', 'deluxe', 'explicit', 'clean', 'mono', 'stereo', 'version'];

// plainWords() reads nothing, or only a stray "feat" or digit, of a name with such a letter
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;

// A fragment shorter than this carries no version meaning on its own
const MIN_QUALIFIER_LENGTH = 3;

function escapeForRegex(word: string) {
    return word.replace(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);
}

/**
 * Remove a noise word, but only where it stands as a whole word. Removing it as
 * a plain substring would eat the middle of real words - "main" out of
 * "Germaine", "clean" out of "cleaner" - and silently invent a version match
 */
function removeWord(text: string, word: string) {
    // Edges of any script: \b knows only ASCII, so it never finds a word like "リマスター"
    const pattern = new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}_])${escapeForRegex(word.toLowerCase())}(?![\p{L}\p{M}\p{N}_])`, 'gu');

    return text.replace(pattern, ' ');
}

/** A text without the given noise words, each removed only where it stands whole. */
export function withoutWords(text: string, words: string[]) {
    return words.reduce((result, word) => removeWord(result, word), text.toLowerCase());
}

/** ASCII words in lower case. Punctuation splits a word, or with an empty `gap` joins it: "Don't" is "don t" or "dont". */
function plainWords(text: string, gap = ' ') {
    return text
        .toLowerCase()
        .replace(/[^\d a-z]/g, gap)
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * The individual acts named in a credit string, so that
 * "Dimitri Vegas & Like Mike Vs.W&W" and its two credited artists reduce to the
 * same set of names
 */
function actNames(text: string) {
    return text
        .toLowerCase()
        .split(ACT_SEPARATOR)
        .map(part => foldedWords(part))
        .filter(part => part.length > 0);
}

/**
 * Whether a qualifier only names acts already credited on the track - a
 * collaborator in brackets is a credit, not a version, so "Desire (Sub Focus &
 * Dimension)" is the same recording as "Desire". Names are matched whole and
 * never by substring, which keeps "Culture Shock Remix" a version next to the
 * credited artist "Culture Shock".
 */
function isCredit(segment: string, credits: string[]) {
    const parts = actNames(segment);
    if (parts.length == 0)
        return false;

    const credited = creditedActs(credits);

    return credited.size > 0 && parts.every(part => credited.has(part));
}

function creditedActs(credits: string[]) {
    const credited = new Set<string>();

    for (const credit of credits) {
        for (const name of actNames(credit))
            credited.add(name);

        // The unsplit name too, so "Chase & Status" matches as the one act it is
        const whole = foldedWords(credit);
        if (whole)
            credited.add(whole);
    }

    return credited;
}

/** Whether an artist tag names a credited act whole: "Artist Tribute Band" does not name "Artist". */
export function sharesAnAct(artist: string, credits: string[]) {
    // Tags join acts with "and" or "feat." as often as "&": "Artist and Guest", "Artist feat. Guest"
    const joined = (name: string) => name.replace(/\s+(?:and|feat\.?|ft\.?|featuring)\s+/gi, ' & ');
    const credited = creditedActs(credits.map(joined));

    return [...creditedActs([joined(artist)])].some(name => credited.has(name));
}

/** The years in a text, less any beside a noise word: "2009 Remaster" dates the master, not the song. */
function songYears(text: string, filterOutWords: string[]): string[] {
    let result = text.toLowerCase();

    // A blank word would match beside every year and switch the rule off
    for (const word of filterOutWords.filter(filterWord => filterWord.trim())) {
        const escaped = escapeForRegex(word.toLowerCase());
        result = result.replace(new RegExp(String.raw`\b(?:19|20)\d{2}\s+${escaped}\b|\b${escaped}\s+(?:19|20)\d{2}\b`, 'g'), ' ');
    }

    return result.match(YEAR) ?? [];
}

/** The years in a title's name proper. "Bugatti 2013" is another song than "Bugatti". */
function titleYears(title: string, filterOutWords: string[]) {
    // A qualifier holding only a year dates no master, so "Bugatti (2013)" keeps its year
    const yearOnly = (inner?: string) => (inner && YEAR_ONLY.test(inner) ? ` ${inner} ` : ' ');
    const name = title
        .replace(BRACKETED, (_whole, round?: string, square?: string, curly?: string) => yearOnly(round ?? square ?? curly))
        .replace(QUALIFIER_TAIL, (_whole, dashed?: string, colon?: string) => yearOnly(dashed ?? colon));

    return songYears(name, filterOutWords);
}

/** Whether every year in each title's name appears somewhere in the other, qualifiers included. */
function yearsAgree(a: string, b: string, filterOutWords: string[]) {
    const appearsIn = (title: string) => (year: string) => songYears(title, filterOutWords).includes(year);

    return titleYears(a, filterOutWords).every(appearsIn(b)) && titleYears(b, filterOutWords).every(appearsIn(a));
}

/** The text in each pair of brackets, and the title without them. */
function splitBrackets(title: string) {
    const brackets = [...title.matchAll(BRACKETED)].map(match => match[1] ?? match[2] ?? match[3] ?? '');

    return { name: title.replace(BRACKETED, ' '), brackets };
}

/** A title's name apart from its qualifiers: what stands in brackets, and behind a dash. */
function splitTitle(title: string) {
    const { name, brackets } = splitBrackets(title);
    const trailing = TRAILING_DASH.exec(name);
    // What precedes the dash being a track number makes this a tag, not a version
    if (!trailing?.[1] || TRACK_NUMBER.test(name.slice(0, trailing.index)))
        return { name, qualifiers: brackets };

    return { name: name.slice(0, trailing.index), qualifiers: [...brackets, trailing[1]] };
}

/** Whether a text has all the words, their punctuation read as a space or as nothing: "Don't" is in "Dont" and in "Don-t". */
function hasWordsOf(text: string, words: string) {
    const spellings = (value: string) => [plainWords(value), plainWords(value, '')].map(spelling => spelling.split(' ').filter(Boolean));
    const present = new Set(spellings(text).flat());

    return spellings(words).some(spelling => spelling.every(word => present.has(word)));
}

/**
 * Whether a title states the version outside a qualifier. "The Island, Pt. II:
 * Dusk" and "Feel for You VIP" name the same version as "(Dusk)" and "- VIP",
 * they just do not bracket it.
 */
function titleStatesVersion(title: string, version: string) {
    return !!version && hasWordsOf(splitTitle(title).name, version);
}

/**
 * Whether a title's whole name only stands in the brackets of another name:
 * "Don't Go" in "Breathe (Don't Go)". Not behind a dash, where a tag puts the
 * song's own name: "Artist - Don't Go", "A1 - Don't Go".
 */
function isInBracketsOfAnotherName(title: string, other: string, filterOutWords: string[]) {
    const { name: otherName, brackets } = splitBrackets(other);
    const name = withoutWords(splitTitle(title).name, filterOutWords);

    // A name in another script says nothing here: its brackets hold the same name in Latin letters
    const isReadable = (text: string) => !!plainWords(text) && !OTHER_SCRIPT.test(text);

    return isReadable(name) && isReadable(otherName) && hasWordsOf(brackets.join(' '), name) && !hasWordsOf(otherName, name);
}

/** A title without its qualifiers: "Song (Radio Edit)" and "Song - Radio Edit" are both "song". */
export function titleName(title: string) {
    // A qualifier too short to name a version stays, or "Suite - I" and "Suite - II" become one name
    const isShort = (qualifier = '') => plainWords(qualifier).length < MIN_QUALIFIER_LENGTH;
    const parts = title
        .replace(BRACKETED, (whole: string, round?: string, square?: string, curly?: string) => (isShort(round ?? square ?? curly) ? whole : ' '))
        .split(DASH);

    // From the end, so "Suite - I - Radio Edit" keeps its "I"
    while (parts.length > 1 && !isShort(parts.at(-1)))
        parts.pop();

    // Letters of any script count, so "(ライブ)" keeps its edit apart from the plain title
    return foldedWords(parts.join(' ').replace(/&/g, ' and '));
}

/**
 * The version qualifier of a title - "acoustic", "jauz remix", "uk edit" - or ''
 * when the title names no particular version. Credits, provenance and words the
 * user treats as noise are not version distinctions.
 */
export function extractVersion(title: string, filterOutWords: string[], credits: string[] = []): string {
    const meaningful = splitTitle(title).qualifiers
        .map(segment => segment.toLowerCase().trim())
        .filter(segment => !CREDIT.test(segment) && !PROVENANCE.test(segment) && !isCredit(segment, credits))
        .map(segment => {
            let result = segment;

            for (const word of [...filterOutWords, ...STRUCTURAL])
                result = removeWord(result, word);

            return plainWords(result.replace(YEAR, ' '), '');
        })
        .filter(segment => segment.length >= MIN_QUALIFIER_LENGTH);

    return meaningful.join(' ');
}

/**
 * Whether two titles name the same version. Duration cannot separate two
 * different remixes of equal length, so this compares what the titles claim.
 * `credits` are the acts credited on the track being looked for, which is what
 * tells a collaborator apart from a remixer. Only ever the wanted track's own
 * credits: the candidate is what is on trial here, so letting its artist tag
 * vouch for a qualifier lets "Return of the Mack (Mark Morrison vs. Bad
 * Royale)" pass as a credit. Takes its noise words as an argument - callers
 * outside a search have no music-search state set yet. Without `sameLength`,
 * "Breathe (Don't Go)" is not "Don't Go".
 */
export function versionsMatch(a: string, b: string, filterOutWords: string[], credits: string[] = [], sameLength = true) {
    const versionA = extractVersion(a, filterOutWords, credits);
    const versionB = extractVersion(b, filterOutWords, credits);

    const isAnotherSong = !sameLength && (isInBracketsOfAnotherName(a, b, filterOutWords) || isInBracketsOfAnotherName(b, a, filterOutWords));

    // Only one side bracketing the version is not a disagreement about it
    const match = !isAnotherSong && yearsAgree(a, b, filterOutWords) && (versionA === versionB
        || (!versionB && titleStatesVersion(b, versionA))
        || (!versionA && titleStatesVersion(a, versionB)));

    // One side naming a version the other does not is the mismatch worth
    // catching: "Language" offered for "Language - UK Edit"
    const contains = !!versionA && !!versionB && (versionA.includes(versionB) || versionB.includes(versionA));

    return { match, contains, similarity: match ? 1 : 0 };
}

export function compareVersions(a?: string, b?: string, credits: string[] = [], sameLength = true) {
    if (!a || !b)
        return { match: false, contains: false, similarity: 0 };

    return versionsMatch(a, b, getState().musicSearchConfig?.textProcessing?.filterOutWords ?? [], credits, sameLength);
}
