import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getSpotifyEdition } from '../spotify/getSpotifyEdition';
import { getMusicBrainzIds } from './getMusicBrainzIds';
import { getMusicBrainzIdsByTextSearch } from './getMusicBrainzIdsByTextSearch';
import { musicBrainzGet } from './utils/musicBrainzGet';

vi.mock('./utils/musicBrainzGet', () => ({ musicBrainzGet: vi.fn() }));
vi.mock('./getMusicBrainzIdsByTextSearch', async importOriginal => ({ ...await importOriginal<object>(), getMusicBrainzIdsByTextSearch: vi.fn() }));
vi.mock('../spotify/getSpotifyEdition', () => ({ getSpotifyEdition: vi.fn() }));

const ALBUM = '5Z9iiGl2FcIfa3BMiv6OIw';
const DAY = 24 * 60 * 60 * 1000;
const getMock = musicBrainzGet as unknown as Mock;
const namesMock = getMusicBrainzIdsByTextSearch as unknown as Mock;
const editionMock = vi.mocked(getSpotifyEdition);
const answeredWith = (status: number) => new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', undefined, undefined, { status } as AxiosResponse);

type Row = { id: string; title?: string; artist?: string; format?: string; tracks?: number; status?: string };

/** A row of MusicBrainz's release search, in its own shape. */
const row = ({ id, title = 'Anastacia', artist = 'Anastacia', format = 'Digital Media', tracks = 12, status = 'Official' }: Row) => ({
    id, score: 100, title, status, 'track-count': tracks, media: [{ format, 'track-count': tracks }],
    'artist-credit': [{ name: artist, artist: { id: 'ar-1', name: artist, 'sort-name': artist } }], 'release-group': { id: 'rg-album', title, 'primary-type': 'Album' }
});

describe('getMusicBrainzIds, for a Spotify album MusicBrainz has no link to', () => {
    let dir: string;
    const linksPath = () => join(dir, 'album_musicbrainz_links.json');
    const links = () => JSON.parse(readFileSync(linksPath(), 'utf8'));
    const searches = () => getMock.mock.calls.map(([url]) => decodeURIComponent(url)).filter(url => url.includes('/release/?query='));

    /** MusicBrainz with no link for the album, and these releases under its barcode. */
    const underBarcode = (rows: Row[] | AxiosError) => {
        getMock.mockImplementation(async (url: string) => {
            if (url.includes('/ws/2/url?'))
                throw answeredWith(404);

            if (url.includes('/release/?query=')) {
                if (rows instanceof AxiosError)
                    throw rows;

                return { data: { created: '', count: rows.length, offset: 0, releases: rows.map(row) } };
            }

            return { data: { id: url.split('/release/')[1]?.split('?')[0], title: 'Anastacia', status: 'Official', 'release-group': { id: 'rg-album', title: 'Anastacia' }, 'artist-credit': [{ artist: { id: 'ar-1' } }] } };
        });
    };
    const currentVersion = { edition_asked: true };
    const cached = (daysAgo: number, marked: object = currentVersion) => {
        const entry = { spotify_album_id: ALBUM, musicbrainz_release_group_id: 'rg-single', musicbrainz_artist_id: 'ar-1', musicbrainz_release_id: null, musicbrainz_release_required: false, ...marked, cached_at: Date.now() - daysAgo * DAY };
        writeFileSync(linksPath(), JSON.stringify([entry]));

        return entry;
    };
    const lookUp = (options = {}) => getMusicBrainzIds(ALBUM, 'Anastacia', 'Anastacia', options);

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'mb-ids-barcode-'));
        process.env.STORAGE_DIR = dir;
        getMock.mockReset();
        namesMock.mockReset().mockResolvedValue({ status: 'found', releaseGroupId: 'rg-single', artistId: 'ar-1' });
        editionMock.mockReset().mockResolvedValue({ edition: { barcode: '44006756325', title: 'Anastacia', artists: ['Anastacia'], trackCount: 12 }, answered: true });
    });

    afterEach(() => { rmSync(dir, { recursive: true, force: true }) });

    // Its title alone led to the single of the same name
    it("takes the release under Spotify's barcode, in each way MusicBrainz may have written it, and searches no names", async () => {
        underBarcode([{ id: 'rel-digital' }]);

        expect(await lookUp()).toEqual({ status: 'found', releaseGroupId: 'rg-album', artistId: 'ar-1', releaseId: 'rel-digital', releaseRequired: false });
        expect(searches()).toEqual([expect.stringContaining('query=barcode:(44006756325 OR 044006756325 OR 0044006756325 OR 00044006756325)&')]);
        expect(namesMock).not.toHaveBeenCalled();
        expect(links()).toEqual([expect.objectContaining({ spotify_album_id: ALBUM, musicbrainz_release_group_id: 'rg-album', musicbrainz_release_id: 'rel-digital' })]);
    });

    it.each<[string, Row[]]>([
        ['the digital release before a CD', [{ id: 'cd', format: 'Copy Control CD' }, { id: 'wanted' }]],
        ["the one with Spotify's number of tracks before another digital release", [{ id: 'longer', tracks: 13 }, { id: 'wanted' }]],
        ["a CD with Spotify's number of tracks before a digital release without", [{ id: 'longer', tracks: 13 }, { id: 'wanted', format: 'CD' }]],
        ['an official CD before a digital promotion', [{ id: 'promo', status: 'Promotion' }, { id: 'wanted', format: 'CD' }]],
        ['the release itself, not a pseudo-release that translates its title', [{ id: 'pseudo', status: 'Pseudo-Release' }, { id: 'wanted', format: 'CD', tracks: 13 }]],
        ["the edition itself, not another artist's or another title's release entered with its barcode", [{ id: 'artist', artist: 'Starset' }, { id: 'title', title: 'Pieces of a Dream' }, { id: 'wanted', format: 'CD' }]]
    ])('takes, of the releases that share the barcode, %s', async (_case, rows) => {
        underBarcode(rows);

        expect(await lookUp()).toMatchObject({ releaseId: 'wanted' });
    });

    it('takes a soundtrack that Spotify calls "OST" and MusicBrainz by its name alone', async () => {
        underBarcode([{ id: 'fame-cd', title: 'Fame', artist: 'Various Artists', format: 'CD', tracks: 19 }]);
        editionMock.mockResolvedValue({ edition: { barcode: '602527137452', title: 'Fame - OST', artists: ['Various Artists'], trackCount: 19 }, answered: true });

        expect(await lookUp()).toMatchObject({ status: 'found', releaseId: 'fame-cd' });
    });

    // MusicBrainz says "extended remixes" in the release's comment alone, and files it with the original
    it.each([
        ['Anastacia (Extended Remixes)', 'Anastacia', true],
        ['Anastacia (Extended Remixes)', 'Anastacia (extended remixes)', true],
        ['Anastacia (2026 Mix)', 'Anastacia (2026 mix)', false]
    ])('of "%s" takes the release titled "%s", and requires it: %s', async (title, mbTitle, releaseRequired) => {
        underBarcode([{ id: 'wanted', title: mbTitle }]);
        editionMock.mockResolvedValue({ edition: { barcode: '44006756325', title, artists: ['Anastacia'], trackCount: 12 }, answered: true });

        expect(await lookUp()).toMatchObject({ status: 'found', releaseId: 'wanted', releaseRequired });
    });

    it.each(['Anastacia (Live)', 'Anastacia (Live) [Extended Remixes]'])('does not take a studio album under the barcode for "%s"', async title => {
        underBarcode([{ id: 'studio' }]);
        editionMock.mockResolvedValue({ edition: { barcode: '44006756325', title, artists: ['Anastacia'], trackCount: 12 }, answered: true });

        expect(await lookUp()).toMatchObject({ releaseGroupId: 'rg-single' });
    });

    it('goes by the names when MusicBrainz has no such release under the barcode, and caches that', async () => {
        underBarcode([{ id: 'artist', artist: 'Starset' }]);

        expect(await lookUp()).toMatchObject({ releaseGroupId: 'rg-single' });
        expect(links()).toEqual([expect.objectContaining({ musicbrainz_release_group_id: 'rg-single', musicbrainz_release_id: null })]);
    });

    // Through the real search, for which MusicBrainz lists the single first
    it.each([
        ['the album', { edition: { barcode: '44006756325', title: 'Anastacia', artists: ['Anastacia'], trackCount: 12 }, single: false, answered: true }, 'rg-album'],
        ['the album, which has no barcode', { single: false, answered: true }, 'rg-album'],
        ['the single', { single: true, answered: true }, 'rg-single']
    ])('of an album and a single with the same names takes the one Spotify has: %s', async (_case, edition, releaseGroupId) => {
        const { getMusicBrainzIdsByTextSearch: search } = await vi.importActual<typeof import('./getMusicBrainzIdsByTextSearch')>('./getMusicBrainzIdsByTextSearch');
        namesMock.mockImplementation(search);
        editionMock.mockResolvedValue(edition);
        underBarcode([]);
        const byBarcode = getMock.getMockImplementation();
        const groups = { 'release-groups': [['rg-single', 'Single'], ['rg-album', 'Album']].map(([id, type]) => ({ id, title: 'Anastacia', 'primary-type': type, 'artist-credit': [{ name: 'Anastacia', artist: { id: 'ar-1', name: 'Anastacia' } }] })) };
        getMock.mockImplementation(async (url: string) => (url.includes('/release-group/?query=') ? { data: groups } : byBarcode?.(url)));

        expect(await lookUp()).toMatchObject({ status: 'found', releaseGroupId });
        expect(links()).toEqual([expect.objectContaining({ musicbrainz_release_group_id: releaseGroupId })]);
    });

    it('keeps the album another process saves during the lookup', async () => {
        const saved = { spotify_album_id: 'other', musicbrainz_release_group_id: 'rg-other', musicbrainz_artist_id: 'ar-2', musicbrainz_release_id: null, musicbrainz_release_required: false, edition_asked: true, cached_at: Date.now() };
        underBarcode([{ id: 'wanted' }]);
        const byBarcode = getMock.getMockImplementation();
        getMock.mockImplementation(async (url: string) => {
            writeFileSync(linksPath(), JSON.stringify([saved]));

            return byBarcode?.(url);
        });

        await lookUp();

        expect(links()).toEqual([saved, expect.objectContaining({ spotify_album_id: ALBUM, musicbrainz_release_id: 'wanted' })]);
    });

    it('answers by the names but caches neither a find nor a miss when Spotify does not answer: the next run asks for the barcode again', async () => {
        underBarcode([{ id: 'rel-digital' }]);
        editionMock.mockResolvedValue({ answered: false });

        expect(await lookUp()).toMatchObject({ status: 'found', releaseGroupId: 'rg-single' });
        namesMock.mockResolvedValue({ status: 'not-found' });
        expect(await lookUp()).toEqual({ status: 'not-found' });
        expect(existsSync(linksPath())).toBe(false);
        expect(existsSync(join(dir, 'album_musicbrainz_misses.json'))).toBe(false);
    });

    it('answers unavailable when MusicBrainz does not answer for the barcode', async () => {
        underBarcode(answeredWith(503));

        expect(await lookUp()).toEqual({ status: 'unavailable' });
        expect(namesMock).not.toHaveBeenCalled();
    });

    describe('cached without a release before', () => {
        it.each<[string, number, object, object?]>([
            ['after two weeks', 15, {}],
            ['when asked to recheck it', 1, { recheckMiss: true }],
            ['at once when an earlier version cached it, which knew no barcodes', 1, {}, {}]
        ])('is asked for again %s, and moves to the album its barcode leads to', async (_case, daysAgo, options, marked) => {
            underBarcode([{ id: 'rel-digital' }]);
            cached(daysAgo, marked);

            expect(await lookUp(options)).toMatchObject({ releaseGroupId: 'rg-album', releaseId: 'rel-digital' });
            expect(links()).toEqual([expect.objectContaining({ musicbrainz_release_group_id: 'rg-album', musicbrainz_release_id: 'rel-digital' })]);
        });

        it('is searched for by its names again when the barcode leads nowhere, and keeps the album they still find for two more weeks', async () => {
            underBarcode([]);
            const { cached_at } = cached(15);

            expect(await lookUp()).toMatchObject({ status: 'found', releaseGroupId: 'rg-single' });
            expect(links()).toEqual([expect.objectContaining({ musicbrainz_release_group_id: 'rg-single' })]);
            expect(links()[0].cached_at).toBeGreaterThan(cached_at + 14 * DAY);
        });

        it('moves to another album its names find now', async () => {
            underBarcode([]);
            cached(15);
            namesMock.mockResolvedValue({ status: 'found', releaseGroupId: 'rg-right', artistId: 'ar-2' });

            expect(await lookUp()).toMatchObject({ status: 'found', releaseGroupId: 'rg-right', artistId: 'ar-2' });
            expect(links()).toEqual([expect.objectContaining({ spotify_album_id: ALBUM, musicbrainz_release_group_id: 'rg-right', musicbrainz_artist_id: 'ar-2' })]);
        });

        describe('that its names do not find any more', () => {
            const NEW_WAVE = 'New Wave Hits Of The 80s';
            const missesPath = () => join(dir, 'album_musicbrainz_misses.json');
            const newWave = () => getMusicBrainzIds(ALBUM, 'Various Artists', NEW_WAVE);
            /** The cached group as MusicBrainz has it now. */
            const groupIs = (title: string, artist: string) => {
                const others = getMock.getMockImplementation();
                getMock.mockImplementation(async (url: string) => {
                    if (!url.includes('/release-group/rg-single?'))
                        return others?.(url);

                    return { data: { id: 'rg-single', title, 'primary-type': 'Album', 'secondary-types': ['Compilation'], 'artist-credit': [{ name: artist, artist: { id: 'ar-1', name: artist, 'sort-name': artist } }] } };
                });
            };

            beforeEach(() => {
                underBarcode([]);
                namesMock.mockResolvedValue({ status: 'not-found' });
            });

            it('goes when it is a compilation of a near title, and is a miss from then on', async () => {
                groupIs('New Wave Club Hits of the 80s', 'Various Artists');
                const other = { ...cached(15), spotify_album_id: 'other' };
                writeFileSync(linksPath(), JSON.stringify([...links(), other]));

                expect(await newWave()).toEqual({ status: 'not-found' });
                expect(links()).toEqual([other]);

                getMock.mockClear();
                expect(await newWave()).toEqual({ status: 'not-found' });
                expect(getMock).not.toHaveBeenCalled();
            });

            // An Apple Music playlist lists an album under each song's first artist
            it('stays for two more weeks when its title is the album\'s, listed under another artist now', async () => {
                groupIs('Anastacia', 'Anastacia');
                const { cached_at } = cached(15);

                expect(await getMusicBrainzIds(ALBUM, 'Another Artist', 'Anastacia')).toMatchObject({ status: 'found', releaseGroupId: 'rg-single' });
                expect(links()).toEqual([expect.objectContaining({ musicbrainz_release_group_id: 'rg-single' })]);
                expect(links()[0].cached_at).toBeGreaterThan(cached_at + 14 * DAY);
            });

            it.each([
                ['stays, unconfirmed, when MusicBrainz does not say what it is', 503, { status: 'found', releaseGroupId: 'rg-single', unconfirmed: true }, 1],
                ['goes when MusicBrainz has it no more', 404, { status: 'not-found' }, 0]
            ])('%s', async (_case, status, answer, left) => {
                const others = getMock.getMockImplementation();
                getMock.mockImplementation(async (url: string) => {
                    if (url.includes('/release-group/rg-single?'))
                        throw answeredWith(status);

                    return others?.(url);
                });
                cached(15);

                expect(await lookUp()).toMatchObject(answer);
                expect(links()).toHaveLength(left);
                expect(existsSync(missesPath())).toBe(left === 0);
            });

            it('goes without the link another process saved for the album during the lookup', async () => {
                groupIs('New Wave Club Hits of the 80s', 'Various Artists');
                cached(15);
                let saved;
                namesMock.mockImplementation(async () => {
                    saved = cached(0, { ...currentVersion, musicbrainz_release_group_id: 'rg-imported' });

                    return { status: 'not-found' };
                });

                await newWave();

                expect(links()).toEqual([saved]);
            });
        });

        it.each([
            ['another album', { status: 'found', releaseGroupId: 'rg-other', artistId: 'ar-2' }],
            ['nothing', { status: 'not-found' }]
        ])('keeps its album when Spotify does not answer and its names find %s: they can lead to its single', async (_case, byNames) => {
            underBarcode([]);
            editionMock.mockResolvedValue({ answered: false });
            namesMock.mockResolvedValue(byNames);
            const entry = cached(15);

            expect(await lookUp()).toMatchObject({ status: 'found', releaseGroupId: 'rg-single' });
            expect(links()).toEqual([entry]);
        });

        it('keeps its album when MusicBrainz stops answering at the search by names', async () => {
            underBarcode([]);
            namesMock.mockResolvedValue({ status: 'unavailable' });
            const entry = cached(15);

            expect(await lookUp()).toMatchObject({ status: 'found', releaseGroupId: 'rg-single', unconfirmed: true });
            expect(links()).toEqual([entry]);
        });

        // Unconfirmed: the job waits a MusicBrainz outage out and asks once more
        it.each<[string, () => void, object]>([
            ['Spotify', () => { underBarcode([{ id: 'rel-digital' }]); editionMock.mockResolvedValue({ answered: false }) }, {}],
            ['MusicBrainz', () => { underBarcode(answeredWith(503)) }, { unconfirmed: true }],
            ['a MusicBrainz that refuses the search', () => { underBarcode(answeredWith(403)) }, { unconfirmed: true }]
        ])('still answers with its album when %s does not answer, and is asked for again on the next run', async (_case, down, marked) => {
            down();
            const entry = cached(15);

            expect(await lookUp()).toEqual({ status: 'found', releaseGroupId: 'rg-single', artistId: 'ar-1', releaseId: undefined, releaseRequired: false, ...marked });
            expect(links()).toEqual([entry]);
        });
    });
});
