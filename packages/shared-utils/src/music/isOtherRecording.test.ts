import { describe, expect, it } from 'vitest';
import { areOtherEditions, isOtherRecording, sameNumberedTitle } from './isOtherRecording';

describe('isOtherRecording', () => {
    it.each([
        ['Cola (Robin Schulz remix)', 'Cola'],
        ['Yosemite (instrumental mix)', 'Yosemite'],
        ['Cola - Robin Schulz Remix', 'Cola'],
        ['Dream Bigger (Extended Mix)', 'Dream Bigger'],
        ['Everafter (Extended Remixes)', 'Everafter'],
        ['Ritual (extended remixes)', 'Ritual (remixes)'],
        ['Hero (The Mixes - Danish DJ Special Edition)', 'Hero'],
        // A kept year bracket counts as another recording
        ['Fame (2009)', 'Fame'],
        ['ダンス (リミックス)', 'ダンス'],
        // A K-pop single's "Japanese Version" is usually sung in Japanese: a recording of its own
        ['Kick It (Japanese Version)', 'Kick It']
    ])('"%s" in the group "%s" is another recording', (release, group) => {
        expect(isOtherRecording(release, group)).toBe(true);
    });

    it.each([
        ['Cola', 'Cola'],
        ['COLA', 'Cola'],
        ['Hooked (Deluxe Edition)', 'Hooked'],
        ['True Colours (20th Anniversary Edition + Remixes)', 'True Colours'],
        ['In Utero - 20th Anniversary Remaster', 'In Utero'],
        ['Words (feat. Zara Larsson)', 'Words'],
        ['Back to Black', 'Back to Black (Deluxe Edition)'],
        // MusicBrainz may spell a release and its group with different apostrophes or accents
        ['Don’t Stop', "Don't Stop"],
        ['Beyonce', 'Beyoncé'],
        ['Rock & Roll', 'Rock and Roll'],
        ['Three Dollar Bill, Y’all $', 'Three Dollar Bill, Yall$'],
        ["Rock'n'Roll", "Rock 'n' Roll"],
        ['Beyonce\u0301’s', 'Beyoncés']
    ])('"%s" in the group "%s" is the same recording', (release, group) => {
        expect(isOtherRecording(release, group)).toBe(false);
    });
});

describe('sameNumberedTitle', () => {
    it.each([
        ['White Wedding, Pt. 1', 'White Wedding (Part 1)', true],
        ['White Wedding, Pt. 1', 'White Wedding, Pt. 2', false],
        ["New Wave Hits Of The 80's, Vol. Two", 'New Wave Hits of the 80s Volume 2', true],
        ["Rock 'n' Roll Love Songs", 'Rock & Roll Love Songs', true],
        ['New Wave Hits Of The 80s', 'New Wave Club Hits of the 80s', false],
        // Tuesday and Invasion, which both start as "second" does
        ['Вторник', 'Вторжение', false],
        // Labels are set aside, as for sameBaseTitle
        ['White Wedding', 'White Wedding (feat. Steve Stevens) - 2001 Remaster', true],
        ['Cola', 'Cola (Robin Schulz remix)', false]
    ])('"%s" and "%s": %s', (a, b, same) => {
        expect(sameNumberedTitle(a, b)).toBe(same);
    });
});

describe('areOtherEditions', () => {
    it.each([
        ['Album: Diamond Edition', 'Album: Ruby Edition', true],
        ['Album: Diamond Edition', 'Album (The Diamond Edition)', false],
        ['Album: Diamond Edition (Japanese Edition)', 'Album: Diamond Edition', false],
        ['Album (Lover’s Edition)', 'Album (Lovers Edition)', false],
        ['Album (Black & White Edition)', 'Album (Black and White Edition)', false],
        ["Album (Rock'n'Roll Edition)", "Album (Rock 'n' Roll Edition)", false],
        // One of the two gives its edition no name
        ['Album (Tour Edition)', 'Album', false],
        ['Album (Tour Edition)', 'Album (Deluxe Edition)', false]
    ])('"%s" and "%s": %s', (a, b, other) => {
        expect(areOtherEditions(a, b)).toBe(other);
        expect(areOtherEditions(b, a)).toBe(other);
    });
});
