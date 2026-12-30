import { foldedWords } from './foldedWords';

const EDITION = 'edition|deluxe|expanded|extended|explicit|clean|remaster(?:ed)?|bonus tracks?|anniversary|radio edit|soundtrack|motion picture|original score';
// A word that makes a bracket or a dash suffix an edition label rather than part of the title
const EDITION_WORD = new RegExp(String.raw`\b(?:${EDITION})\b`, 'i');
const LABEL_WORDS = `${EDITION}|live|super|special|limited|collector'?s|version`;
const LABEL_WORD = new RegExp(String.raw`\b(?:${LABEL_WORDS})\b`, 'i');
// What else a label may hold: "Super Deluxe", "20th Anniversary", "Live / Deluxe Edition"; never other letters, in any script
const LABEL_FILLER = new RegExp(String.raw`\b(?:${LABEL_WORDS}|\d+(?:st|nd|rd|th)?)\b|[\s\p{P}\p{S}]+`, 'giu');
const CREDIT = /^\s*(?:feat\.?|featuring|ft\.|with)\s/i;
// A remix, a mix, a part, a volume or a season is another release group, whatever edition its label names
const OTHER_RELEASE = /\b(?:(?:re)?mix|part|pt|vol(?:ume)?|season)\b/i;
const LIVE = /\blive\b/i;
// A bracket with no bracket inside, so "(Deluxe Edition [Remastered])" goes from the inside out
const INNER_BRACKET = /(\s*)([([])([^()[\]]*)([)\]])/g;
// Non-global twin for the existence check: test() on a /g regex carries lastIndex between calls.
const HAS_INNER_BRACKET = new RegExp(INNER_BRACKET.source);
const SUFFIX = /^(.*\S)(?:\s[–—-]\s|:\s)(.+)$/;
const TRAILING_LABEL = /\s+(?:(?:super|special|limited|expanded|\d+(?:st|nd|rd|th))\s+)*(?:deluxe(?:\s+edition)?|edition)$/i;
// At the end and in capitals: "OST Part 1" is not "OST Part 2", and "Ost" is German for east
const SOUNDTRACK = /(?:^|\s+)OST\s*$/;
// What a label may say besides "OST": in "Zelda: Ocarina of Time OST" the words before it are title
const SOUNDTRACK_FILLER = /^(?:the|original|official)?$/i;
// Stand-ins for a bracket that stays, so the loop moves on to its parent
const HIDDEN: Record<string, string> = { '(': '\uE000', ')': '\uE001', '[': '\uE002', ']': '\uE003' };

// A bare number or name is title: "Album - 2" and "Album - 3" must not both become "Album"
const onlyLabelWords = (segment: string) => LABEL_WORD.test(segment) && !segment.replace(LABEL_FILLER, '').trim();

const onlySoundtrack = (segment: string) => SOUNDTRACK.test(segment) && SOUNDTRACK_FILLER.test(segment.replace(SOUNDTRACK, '').trim());

/** Whether a bracket or suffix names an edition of the album rather than part of its title. */
function isLabel(segment: string) {
    if (CREDIT.test(segment))
        return true;

    if (OTHER_RELEASE.test(segment))
        return false;

    // "(Live)" is a label; "(Live at the Anniversary Party)" is a title
    if (LIVE.test(segment))
        return onlyLabelWords(segment);

    return EDITION_WORD.test(segment) || onlySoundtrack(segment) || onlyLabelWords(segment);
}

/** What a label calls its edition: "diamond" for "The Diamond Edition (Radio Edits)", empty for "Deluxe Edition". */
function nameIn(label: string) {
    const [, before = ''] = /^(.*?)\bedition\b/i.exec(label) ?? [];

    return foldedWords(before.replace(LABEL_FILLER, ' ')).replace(/^the /, '');
}

/** An album title without the edition labels Spotify adds, the name one gives its edition, and whether one said "live" (MusicBrainz marks that by type). */
export function albumEdition(title: string) {
    let base = title;
    let live = false;
    let name: string | undefined;
    const dropped = (segment: string) => {
        const label = isLabel(segment);
        live ||= label && LIVE.test(segment);
        name ||= (label && nameIn(segment)) || undefined;

        return label;
    };

    while (HAS_INNER_BRACKET.test(base)) {
        base = base.replace(INNER_BRACKET, (_whole, space: string, open: string, inner: string, close: string) =>
            (dropped(inner) ? '' : `${space}${HIDDEN[open]}${inner}${HIDDEN[close]}`));
    }

    base = base.replace(/[\uE000-\uE003]/g, hidden => Object.keys(HIDDEN).find(bracket => HIDDEN[bracket] === hidden) ?? '');

    for (let suffix = SUFFIX.exec(base); suffix?.[1] && suffix[2] && dropped(suffix[2]); suffix = SUFFIX.exec(base))
        [, base] = suffix;

    base = base.replace(TRAILING_LABEL, '').trim();
    base = base.replace(SOUNDTRACK, '');

    return { base: base || title, live, name };
}

/** An album title without its edition labels, for matching against MusicBrainz release groups. */
export function albumBaseTitle(title: string) {
    return albumEdition(title).base;
}
