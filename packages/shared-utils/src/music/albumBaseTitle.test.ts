import { describe, expect, it } from 'vitest';
import { albumBaseTitle, albumEdition, editionNames, onlyOneIsRemix, originalTitle } from './albumBaseTitle';

describe('albumBaseTitle', () => {
    // Album names from Lidarr "no MusicBrainz mapping" misses on a live install
    it.each([
        ['Bugatti (Explicit Version)', 'Bugatti'],
        ['Feeding The Wolves (Deluxe Version)', 'Feeding The Wolves'],
        ['LONG.LIVE.A$AP (Deluxe Version)', 'LONG.LIVE.A$AP'],
        ['Take Over Control (feat. Eva Simons) [Radio Edit]', 'Take Over Control'],
        ['Words (feat. Zara Larsson)', 'Words'],
        ['Blink-182 (Bonus Track Version)', 'Blink-182'],
        ['Days Gone By (Never Enough Edition)', 'Days Gone By'],
        ['Sempiternal (Expanded Edition)', 'Sempiternal'],
        ['The Poison (20th Anniversary Edition)', 'The Poison'],
        ['Strictly Dirty South (DJ Edition - Unmixed)', 'Strictly Dirty South']
    ])('drops the edition label from "%s"', (title, base) => {
        expect(albumBaseTitle(title)).toBe(base);
    });

    // Labels after a dash or a colon, trailing, nested, or with other edition words
    it.each([
        ['In Utero - 20th Anniversary Remaster', 'In Utero'],
        ['Bleach: Deluxe Edition', 'Bleach'],
        ['Pure Heroine (Extended)', 'Pure Heroine'],
        ['Thriller 25 Super Deluxe Edition', 'Thriller 25'],
        ['Back to Black (Deluxe Edition) – 2008 Remaster', 'Back to Black'],
        ['Album (Deluxe Edition [Remastered])', 'Album'],
        ['Guardians of the Galaxy Vol. 2: Awesome Mix Vol. 2 (Original Motion Picture Soundtrack)', 'Guardians of the Galaxy Vol. 2: Awesome Mix Vol. 2'],
        ['Fame - OST', 'Fame'],
        ['Fame (OST)', 'Fame'],
        ['Fame OST', 'Fame'],
        ['Fame - Original OST', 'Fame'],
        ['Fame (Official OST)', 'Fame'],
        ['Concrete Jungle [THE OST]', 'Concrete Jungle'],
        ['Zelda: Ocarina of Time OST', 'Zelda: Ocarina of Time'],
        ['Room of Swords - Season 1 OST', 'Room of Swords - Season 1'],
        ['Fame OST (Deluxe Edition)', 'Fame']
    ])('drops the label from "%s"', (title, base) => {
        expect(albumBaseTitle(title)).toBe(base);
    });

    // A remix is another release group, even with an edition word in its bracket
    it('keeps a remix qualifier', () => {
        expect(albumBaseTitle('Cinema (Skrillex Remix)')).toBe('Cinema (Skrillex Remix)');
        expect(albumBaseTitle('Rather Be (Clean Bandit Remix)')).toBe('Rather Be (Clean Bandit Remix)');
    });

    // Releases MusicBrainz files in the group of the original, or as a group beside it
    it.each([
        'Moments (Extended Mixes)',
        'Everafter (Extended Remixes)',
        'Lean On (Remixes Extended)',
        'Gold Dust (10th Anniversary Remixes)',
        'Flux: Extended Mixes'
    ])('keeps the remixes in "%s"', title => {
        expect(albumBaseTitle(title)).toBe(title);
    });

    it.each([
        ['True Colours (20th Anniversary Edition + Remixes)', 'True Colours'],
        ['Innerspeaker (10 Year Anniversary Edition / Alternate Mixes)', 'Innerspeaker'],
        ['Invaders Must Die (Remixes and Bonus Tracks)', 'Invaders Must Die'],
        ['Experience: Expanded (Remixes & B-Sides)', 'Experience'],
        ['Bigger Than All of Us (Album & Extended Mixes)', 'Bigger Than All of Us']
    ])('drops the label of an album with remixes added from "%s"', (title, base) => {
        expect(albumBaseTitle(title)).toBe(base);
    });

    // MusicBrainz marks a live album with the Live type, not "(Live)" in the title
    it('drops a live label and says it was there', () => {
        expect(albumEdition('Unplugged (Live)')).toEqual({ base: 'Unplugged', live: true });
        expect(albumEdition('Album (Live / Deluxe Edition)')).toEqual({ base: 'Album', live: true });
        expect(albumEdition('Graduation (Deluxe Edition)')).toEqual({ base: 'Graduation', live: false });
    });

    it('keeps a live qualifier that names more than the edition, and "Live" in the title itself', () => {
        expect(albumEdition('Songs (Live at the Anniversary Party)')).toEqual({ base: 'Songs (Live at the Anniversary Party)', live: false });
        expect(albumEdition('Live Through This')).toEqual({ base: 'Live Through This', live: false });
        expect(albumEdition('Звезда (Live в Москве)')).toEqual({ base: 'Звезда (Live в Москве)', live: false });
    });

    // Both sides of the match lose their labels, so a number or a name cut here would make two albums one
    it('keeps a number or non-Latin text, which no label is made of', () => {
        expect(albumBaseTitle('Album - 2')).toBe('Album - 2');
        expect(albumBaseTitle('Album (2)')).toBe('Album (2)');
        expect(albumBaseTitle('Back to Black – 2008')).toBe('Back to Black – 2008');
        expect(albumBaseTitle('Кино - Группа крови')).toBe('Кино - Группа крови');
        expect(albumBaseTitle('Группа крови (Звезда)')).toBe('Группа крови (Звезда)');
    });

    it('keeps the part of a soundtrack told by its number, and "Ost", the German word for east', () => {
        expect(albumBaseTitle('Goblin (OST Part 1)')).toBe('Goblin (OST Part 1)');
        expect(albumBaseTitle('Goblin - OST 2')).toBe('Goblin - OST 2');
        expect(albumBaseTitle('Goblin OST Part 1')).toBe('Goblin OST Part 1');
        expect(albumBaseTitle('Goblin (Part 1 OST)')).toBe('Goblin (Part 1 OST)');
        expect(albumBaseTitle('Goblin - Pt. 1 OST')).toBe('Goblin - Pt. 1');
        expect(albumBaseTitle('Goblin (Season 1 OST)')).toBe('Goblin (Season 1 OST)');
        expect(albumBaseTitle('Goblin (Season 1 Soundtrack)')).toBe('Goblin (Season 1 Soundtrack)');
        expect(albumBaseTitle('Berlin (Ost)')).toBe('Berlin (Ost)');
        expect(albumBaseTitle('Berlin Ost')).toBe('Berlin Ost');
    });

    it('keeps a title that is nothing but a label', () => {
        expect(albumBaseTitle('(Deluxe Edition)')).toBe('(Deluxe Edition)');
        expect(albumBaseTitle('OST')).toBe('OST');
    });
});

describe('editionNames', () => {
    it.each([
        ['Queen of Clubs Trilogy: Diamond Edition', ['diamond']],
        ['Queen of Clubs Trilogy: Diamond Edition (Radio Edits)', ['diamond']],
        ['Queen of Clubs Trilogy: Diamond Edition (Japanese Edition)', ['japanese', 'diamond']],
        ['Midnights (The Full Moon Edition)', ['full moon']],
        ['Greatest Hits (Limited Tour Edition)', ['tour']],
        ['Man of Steel (Original Motion Picture Soundtrack / Japanese Edition)', ['japanese']],
        ['Words (feat. New Edition) [Legacy Edition]', ['legacy']]
    ])('"%s" names %j', (title, names) => {
        expect(editionNames(title)).toEqual(names);
    });

    it.each([
        'Goodbye (Super Deluxe Edition)',
        'Meteora (20th Anniversary Edition)',
        'White Pony (20 Year Anniversary Edition)',
        'Born This Way (Tenth Anniversary Edition)',
        'Engel (Expanded and Remastered Edition)',
        'Phobia (Collector’s Edition)',
        'Man of Steel (Music From The Motion Picture, Deluxe Edition)',
        'Words (feat. New Edition)',
        'Meteora'
    ])('"%s" names none', title => {
        expect(editionNames(title)).toEqual([]);
    });
});

describe('originalTitle', () => {
    it.each([
        ['Everafter (Extended Remixes)', 'Everafter'],
        ['Cola (Robin Schulz Remix)', 'Cola'],
        ['Flux: Extended Mixes', 'Flux'],
        ['Queen II (2026 Mix)', 'Queen II'],
        ['Anastacia (Live) [Extended Remixes]', 'Anastacia (Live)'],
        ['Piercing the Quiet Remixed (Deluxe Edition)', 'Piercing the Quiet Remixed (Deluxe Edition)'],
        ['Goblin (OST Part 1)', 'Goblin (OST Part 1)'],
        ['Meteora', 'Meteora']
    ])('of "%s" is "%s"', (title, original) => {
        expect(originalTitle(title)).toBe(original);
    });
});

describe('onlyOneIsRemix', () => {
    it.each([
        ['Party Rock Anthem (Remixes)', 'Party Rock Anthem', true],
        ['Someone Who Needs Me (Club Mix)', 'Someone Who Needs Me', true],
        ['HiROQUEST: Genesis Remixed', 'HiROQUEST: Genesis', true],
        ['Party Rock Anthem (Remixes)', 'Party Rock Anthem: The Remixes', false],
        // The album itself, mixed into one or with more on it
        ['NO.SLEEP 05 (DJ Mix)', 'NO.SLEEP 05', false],
        ['Confessions on a Dance Floor (Non-Stop Mix)', 'Confessions on a Dance Floor', false],
        ['A State of Trance 2017 (Mixed by Armin van Buuren)', 'A State of Trance 2017', false],
        ['True Colours (20th Anniversary Edition + Remixes)', 'True Colours', false],
        ['Queen II (2026 Mix)', 'Queen II', false],
        ["Can't Tell Me Nothing (The Official Mix-Tape)", "Can't Tell Me Nothing: The Official Mixtape", false],
        // The song as it is known
        ['Enjoy the Silence (Single Mix)', 'Enjoy the Silence', false],
        ['Wicked Game (Original Mix)', 'Wicked Game', false],
        ['Feels Like We Only Go Backwards (Radio Mix)', 'Feels Like We Only Go Backwards', false]
    ])('"%s" and "%s": %s', (a, b, only) => {
        expect(onlyOneIsRemix(a, b)).toBe(only);
        expect(onlyOneIsRemix(b, a)).toBe(only);
    });
});
