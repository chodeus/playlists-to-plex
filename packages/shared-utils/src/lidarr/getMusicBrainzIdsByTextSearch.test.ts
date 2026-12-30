import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { musicBrainzGet } from './utils/musicBrainzGet';
import { getMusicBrainzIdsByTextSearch } from './getMusicBrainzIdsByTextSearch';

vi.mock('./utils/musicBrainzGet', () => ({ musicBrainzGet: vi.fn() }));

const getMock = musicBrainzGet as unknown as Mock;

// MusicBrainz's answers recorded live, keyed by entity and query, cut to the fields the search reads
const answers: Record<string, unknown> = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/musicBrainzTextSearch.json'), 'utf8'));

const searchOf = (url: string) => {
    const { pathname, searchParams } = new URL(url);

    return `${pathname.split('/')[3]} ${searchParams.get('query')}`;
};
const asked = () => getMock.mock.calls.map(([url]) => searchOf(url as string));

const COLA_GROUP = String.raw`release-group artist:"CAMELPHAT" AND releasegroup:"Cola \(Robin Schulz Remix\)"`;
const COLA_GROUP_LOOSE = 'release-group CAMELPHAT Cola (Robin Schulz Remix)';
const COLA_RELEASE = String.raw`release artist:"CAMELPHAT" AND release:"Cola \(Robin Schulz Remix\)"`;

describe('getMusicBrainzIdsByTextSearch', () => {
    beforeEach(() => {
        getMock.mockReset();
        getMock.mockImplementation(async (url: string) => {
            const search = searchOf(url);
            if (!Object.hasOwn(answers, search))
                throw new Error(`No answer recorded for ${search}`);

            return { data: answers[search] };
        });
    });

    it("finds a remix single filed as a release in the original single's group, and requires that release", async () => {
        expect(await getMusicBrainzIdsByTextSearch('CAMELPHAT', 'Cola (Robin Schulz Remix)')).toEqual({
            status: 'found',
            releaseGroupId: '052bc99d-9c66-4942-a40a-d1ce4e66ddd7',
            artistId: '61314ff2-7b52-4296-a0b8-af61dc08bdd1',
            releaseId: '50a3a428-4ceb-42e3-876f-e13dae0a5ec5',
            releaseRequired: true
        });
        expect(asked()).toEqual([COLA_GROUP, COLA_GROUP_LOOSE, COLA_RELEASE]);
    });

    // MusicBrainz credits "Axwell Λ Ingrosso", which the fielded artist phrase does not reach
    it('finds the release through the loose query when the fielded one misses', async () => {
        expect(await getMusicBrainzIdsByTextSearch(String.raw`Axwell /\ Ingrosso`, 'Dream Bigger (Instrumental)')).toEqual({
            status: 'found',
            releaseGroupId: '3e4a194e-076b-4c94-883e-d4f25e80d66a',
            artistId: '00323ee1-05b6-4cf6-98c4-94f0701645d3',
            releaseId: '2ee3fc30-0e68-4425-9ff2-53973ecfa982',
            releaseRequired: true
        });
        expect(asked()).toEqual([
            String.raw`release-group artist:"Axwell /\\ Ingrosso" AND releasegroup:"Dream Bigger \(Instrumental\)"`,
            String.raw`release-group Axwell /\ Ingrosso Dream Bigger (Instrumental)`,
            String.raw`release artist:"Axwell /\\ Ingrosso" AND release:"Dream Bigger \(Instrumental\)"`,
            String.raw`release Axwell /\ Ingrosso Dream Bigger (Instrumental)`
        ]);
    });

    it('asks for no release once a release group matched', async () => {
        const found = await getMusicBrainzIdsByTextSearch('KETTAMA', 'Yosemite');

        expect(found).toMatchObject({ status: 'found', releaseGroupId: '663669aa-731a-4659-a4c8-6a4d295bb54e', artistId: 'e457531c-4add-45f0-9998-f65ec53a305c' });
        expect(found).not.toHaveProperty('releaseId', expect.anything());
        expect(asked()).toEqual(['release-group artist:"KETTAMA" AND releasegroup:"Yosemite"']);
    });

    // MusicBrainz has each of these as an album of its own, beside others with the same short title
    it.each([
        ['Nadia Ali', 'Queen of Clubs Trilogy: Diamond Edition', '426e2dee-1841-4cb1-861e-2db003b25ac0'],
        ['Nadia Ali', 'Queen of Clubs Trilogy: Ruby Edition', '4c44a7b1-1c14-4dd3-84ae-a61597377f1b'],
        ['Nadia Ali', 'Queen of Clubs Trilogy (The Onyx Edition)', '8d3a15d5-95b8-45b1-bab6-abcf16b6f8ad'],
        ['Linkin Park', 'Meteora (20th Anniversary Edition)', '48c91aaa-4e0c-4e8d-92ee-f0c73c2f8383'],
        ['Daft Punk', 'Random Access Memories (Drumless Edition)', 'd34c6b11-6b3b-41ea-9fc6-44db1cc6577a']
    ])('takes the album of that edition: %s, %s', async (artist, album, releaseGroupId) => {
        expect(await getMusicBrainzIdsByTextSearch(artist, album)).toMatchObject({ status: 'found', releaseGroupId });
        expect(getMock).toHaveBeenCalledTimes(1);
    });

    it('takes the plain album for an edition MusicBrainz has no album of', async () => {
        const plain = { status: 'found', releaseGroupId: 'aa997ea0-2936-40bd-884d-3af8a0e064dc' };

        expect(await getMusicBrainzIdsByTextSearch('Daft Punk', 'Random Access Memories (10th Anniversary Edition)')).toMatchObject(plain);
        expect(await getMusicBrainzIdsByTextSearch('Daft Punk', 'Random Access Memories (Tour Edition)')).toMatchObject(plain);
    });

    it('takes no other edition for one MusicBrainz does not have', async () => {
        expect(await getMusicBrainzIdsByTextSearch('Nadia Ali', 'Queen of Clubs Trilogy: Emerald Edition')).toEqual({ status: 'not-found' });
        expect(getMock).toHaveBeenCalledTimes(4);
    });

    // The releases found are Kx5's "Escape (John Summit remix)" and deadmau5's "I Remember (John Summit remix)"
    it('takes no release with the right title by another artist, or by the artist under another title', async () => {
        expect(await getMusicBrainzIdsByTextSearch('deadmau5', 'Escape (John Summit Remix)')).toEqual({ status: 'not-found' });
        expect(asked()).toEqual([
            String.raw`release-group artist:"deadmau5" AND releasegroup:"Escape \(John Summit Remix\)"`,
            'release-group deadmau5 Escape (John Summit Remix)',
            String.raw`release artist:"deadmau5" AND release:"Escape \(John Summit Remix\)"`,
            'release deadmau5 Escape (John Summit Remix)'
        ]);
    });

    // The group searches answer empty here, so only the release's own group can say "Live"
    // The release carries its group's own title, so any release of the group will do
    it("judges a live album by its release's group type, and keeps no release under the group's title", async () => {
        const recorded = getMock.getMockImplementation();
        getMock.mockImplementation(async (url: string) => {
            if (searchOf(url).startsWith('release-group '))
                return { data: { created: '2026-12-18T21:49:30.814Z', count: 0, offset: 0, 'release-groups': [] } };

            return recorded?.(url);
        });

        expect(await getMusicBrainzIdsByTextSearch('Nirvana', 'MTV Unplugged in New York (Live)')).toEqual({
            status: 'found',
            releaseGroupId: 'fb3770f6-83fb-32b7-85c4-1f522a92287e',
            artistId: '5b11f4ce-a62d-471e-81fc-a69a8278c7da'
        });
    });

    // Lidarr's metadata may leave out a bootleg or a pseudo-release, and then the pin could never be made
    it('takes an Official release before another status that comes first', async () => {
        const recorded = getMock.getMockImplementation();
        getMock.mockImplementation(async (url: string) => {
            const answer = await recorded?.(url);
            if (searchOf(url) !== COLA_RELEASE)
                return answer;

            const [first] = answer.data.releases;

            return { data: { ...answer.data, releases: [{ ...first, id: 'bootleg-cola', status: 'Bootleg' }, ...answer.data.releases] } };
        });

        expect(await getMusicBrainzIdsByTextSearch('CAMELPHAT', 'Cola (Robin Schulz Remix)')).toMatchObject({ releaseId: '50a3a428-4ceb-42e3-876f-e13dae0a5ec5' });
    });

    // A transliteration or translation of a release in its group, which Lidarr's metadata leaves out
    it('keeps no release for a pseudo-release, whatever its title', async () => {
        const recorded = getMock.getMockImplementation();
        const found = answers[COLA_RELEASE] as { releases: object[] };
        // Both release queries find the remix release, as a pseudo-release
        getMock.mockImplementation(async (url: string) => {
            if (!searchOf(url).startsWith('release '))
                return recorded?.(url);

            return { data: { ...found, releases: found.releases.map(release => ({ ...release, status: 'Pseudo-Release' })) } };
        });

        expect(await getMusicBrainzIdsByTextSearch('CAMELPHAT', 'Cola (Robin Schulz Remix)')).toEqual({
            status: 'found',
            releaseGroupId: '052bc99d-9c66-4942-a40a-d1ce4e66ddd7',
            artistId: '61314ff2-7b52-4296-a0b8-af61dc08bdd1'
        });
    });

    it('takes an exact title before a near one that comes first', async () => {
        const escape = answers['release deadmau5 Escape (John Summit Remix)'] as { releases: { title: string }[] };
        // The recorded extended release, retitled to the spelling that scores 0.84 against the album, over the 0.8 a match needs
        const extended = escape.releases.find(release => release.title.includes('extended mix'));
        const nearFirst = [{ ...extended, title: 'Escape (John Summit Extended Remix)' }, ...escape.releases];
        getMock.mockImplementation(async (url: string) => {
            if (searchOf(url).startsWith('release-group '))
                return { data: { created: '2026-12-18T21:49:30.814Z', count: 0, offset: 0, 'release-groups': [] } };

            return { data: { ...escape, releases: nearFirst } };
        });

        // The exact release carries its group's title, so the group alone is kept
        expect(await getMusicBrainzIdsByTextSearch('Kx5', 'Escape (John Summit Remix)')).toEqual({
            status: 'found',
            releaseGroupId: '1df53140-f81e-494d-9990-2d01dd55ebb7',
            artistId: '9c57432d-484f-4181-b73d-f78dbb7a63be'
        });
    });

    // The group searches answer empty here, as they do when MusicBrainz credits the artist under another name
    it.each([
        ['Album (Japanese Edition)', 'Album', 'found'],
        ['Album (Tour Edition)', 'Album (Japanese Edition)', 'found'],
        ['Album (Japanese Edition)', 'Album (Japanese Edition)', 'not-found']
    ])('for a tour edition, the release "%s" in the album "%s" is %s', async (title, groupTitle, status) => {
        const credit = [{ name: 'Artist', artist: { id: 'ar-1', name: 'Artist', 'sort-name': 'Artist' } }];
        const release = { id: 'rel-1', title, status: 'Official', 'artist-credit': credit, 'release-group': { id: 'rg-1', title: groupTitle, 'primary-type': 'Album' } };
        getMock.mockImplementation(async (url: string) => ({ data: searchOf(url).startsWith('release-group ') ? { 'release-groups': [] } : { releases: [release] } }));

        expect(await getMusicBrainzIdsByTextSearch('Artist', 'Album (Tour Edition)')).toMatchObject({ status });
    });

    describe('a near group from the first searches', () => {
        const credit = [{ name: 'Artist', artist: { id: 'ar-1', name: 'Artist', 'sort-name': 'Artist' } }];
        const group = { id: 'rg-original', title: 'Wake Me Up When September Ends', 'primary-type': 'Single', 'artist-credit': credit };
        const dub = { id: 'rel-dub', title: 'Wake Me Up When September Ends (Dub)', status: 'Official', 'artist-credit': credit, 'release-group': { id: 'rg-original', title: group.title, 'primary-type': 'Single' } };
        const answer = (releases: object[]) => getMock.mockImplementation(async (url: string) => ({ data: searchOf(url).startsWith('release-group ') ? { 'release-groups': [group] } : { releases } }));

        // Taken at once, it would get the original
        it('loses to an exact release a later search finds', async () => {
            answer([dub]);

            expect(await getMusicBrainzIdsByTextSearch('Artist', 'Wake Me Up When September Ends (Dub)')).toEqual({
                status: 'found', releaseGroupId: 'rg-original', artistId: 'ar-1', releaseId: 'rel-dub', releaseRequired: true
            });
        });

        // The fielded query misses the Official release's credit, the loose one finds it
        it('lets an exact Official release a later search finds beat an exact bootleg', async () => {
            const bootleg = { ...dub, id: 'rel-bootleg', status: 'Bootleg' };
            getMock.mockImplementation(async (url: string) => {
                const search = searchOf(url);
                if (search.startsWith('release-group '))
                    return { data: { 'release-groups': [] } };

                return { data: { releases: search.includes(' AND ') ? [bootleg] : [bootleg, dub] } };
            });

            expect(await getMusicBrainzIdsByTextSearch('Artist', 'Wake Me Up When September Ends (Dub)')).toMatchObject({ releaseId: 'rel-dub' });
        });

        it('keeps an exact bootleg over a near Official title', async () => {
            const bootleg = { ...dub, id: 'rel-bootleg', status: 'Bootleg' };
            answer([bootleg]);

            expect(await getMusicBrainzIdsByTextSearch('Artist', 'Wake Me Up When September Ends (Dub)')).toMatchObject({ releaseId: 'rel-bootleg' });
        });

        it('is kept when no later search has the exact title', async () => {
            answer([]);

            expect(await getMusicBrainzIdsByTextSearch('Artist', 'Wake Me Up When September Ends (Dub)')).toEqual({ status: 'found', releaseGroupId: 'rg-original', artistId: 'ar-1' });
            expect(getMock).toHaveBeenCalledTimes(4);
        });
    });

    it('answers unavailable, not not-found, when the release search fails', async () => {
        const recorded = getMock.getMockImplementation();
        getMock.mockImplementation(async (url: string) => {
            if (searchOf(url) === COLA_RELEASE)
                throw Object.assign(new Error('Request failed with status code 503'), { response: { status: 503 } });

            return recorded?.(url);
        });

        expect(await getMusicBrainzIdsByTextSearch('CAMELPHAT', 'Cola (Robin Schulz Remix)')).toEqual({ status: 'unavailable' });
        expect(asked()).toEqual([COLA_GROUP, COLA_GROUP_LOOSE, COLA_RELEASE]);
    });
});
