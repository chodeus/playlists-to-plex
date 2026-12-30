import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ALBUM = '0QbS1GUJgoVoM21wlHDIs9';
const album = (upc?: string, type = 'album') => ({ id: ALBUM, name: 'Anastacia', album_type: type, total_tracks: 12, artists: [{ name: 'Anastacia' }], external_ids: upc === undefined ? undefined : { upc } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('getSpotifyEdition', () => {
    // The real Spotify SDK over a stubbed network, loaded anew so no test inherits another's rate limit
    const network = vi.fn<(url: string) => Promise<Response>>();
    const albumRequests = () => network.mock.calls.filter(([url]) => String(url).includes('/v1/albums/')).length;
    const spotifyAnswers = (answer: () => Response | Promise<Response>) => network.mockImplementation(async url => (String(url).includes('/api/token') ? json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 }) : answer()));
    const load = async () => {
        const { getSpotifyEdition } = await import('./getSpotifyEdition');

        return getSpotifyEdition;
    };

    beforeEach(() => {
        vi.resetModules();
        network.mockReset();
        vi.stubGlobal('fetch', network);
        vi.stubEnv('SPOTIFY_API_CLIENT_ID', 'id');
        vi.stubEnv('SPOTIFY_API_CLIENT_SECRET', 'secret');
        vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it.each([['00044006756325', '44006756325'], ['000000123457', '123457']])("gives the album's barcode %s without its leading zeros, and the names and track count to check a release by", async (upc, barcode) => {
        spotifyAnswers(() => json(album(upc)));

        expect(await (await load())(ALBUM)).toEqual({ edition: { barcode, title: 'Anastacia', artists: ['Anastacia'], trackCount: 12 }, single: false, answered: true });
    });

    it.each([['single', true], ['album', false], ['compilation', false]])('says whether Spotify calls it a single, with a barcode or without: "%s" is %s', async (type, single) => {
        for (const upc of ['5099751347125', undefined]) {
            spotifyAnswers(() => json(album(upc, type)));

            expect(await (await load())(ALBUM)).toMatchObject({ single, answered: true });
        }
    });

    it.each([['no barcode', undefined], ['an empty one', ''], ['a placeholder of zeros', '0000000000000'], ['too few digits', '123457'], ['one that is no number', 'n/a) OR (artist:x']])('answers that the album has none when Spotify gives %s', async (_case, upc) => {
        spotifyAnswers(() => json(album(upc)));

        expect(await (await load())(ALBUM)).toEqual({ single: false, answered: true });
    });

    it('answers that the album has none when Spotify has no such album, and asks nothing without an API key', async () => {
        spotifyAnswers(() => json({}, 404));
        expect(await (await load())(ALBUM)).toEqual({ answered: true });

        network.mockClear();
        vi.stubEnv('SPOTIFY_API_CLIENT_SECRET', '');
        expect(await (await load())(ALBUM)).toEqual({ answered: true });
        expect(network).not.toHaveBeenCalled();
    });

    const brief: [string, () => Response | Promise<Response>][] = [['an error', () => json({}, 500)], ['a dropped connection', () => Promise.reject(new TypeError('fetch failed'))]];

    it.each(brief)('asks once more after %s, so the next albums are asked for too', async (_case, answer) => {
        vi.useFakeTimers();
        spotifyAnswers(() => (albumRequests() === 1 ? answer() : json(album('5099751347125'))));
        const getSpotifyEdition = await load();

        const asked = getSpotifyEdition(ALBUM);
        await vi.advanceTimersByTimeAsync(2000);

        expect(await asked).toMatchObject({ edition: { barcode: '5099751347125' }, answered: true });
        expect(await getSpotifyEdition('another')).toMatchObject({ answered: true });
        expect(albumRequests()).toBe(3);
    });

    it.each(brief)('does not take %s for an album without a barcode, and asks again after two minutes', async (_case, answer) => {
        vi.useFakeTimers();
        spotifyAnswers(answer);
        const getSpotifyEdition = await load();

        const asked = getSpotifyEdition(ALBUM);
        await vi.advanceTimersByTimeAsync(2000);
        expect(await asked).toEqual({ answered: false });
        expect(await getSpotifyEdition(ALBUM)).toEqual({ answered: false });
        expect(albumRequests()).toBe(2);

        spotifyAnswers(() => json(album('5099751347125')));
        vi.setSystemTime(Date.now() + 121 * 1000);
        expect(await getSpotifyEdition(ALBUM)).toMatchObject({ edition: { barcode: '5099751347125' }, answered: true });
    });

    it('does not ask again for a token that Spotify refused', async () => {
        network.mockImplementation(() => Promise.resolve(json({ error: 'invalid_client' }, 400)));

        expect(await (await load())(ALBUM)).toEqual({ answered: false });
        expect(network).toHaveBeenCalledTimes(1);
    });

    it('waits 20 seconds at most for a Spotify that never answers its token request', async () => {
        vi.useFakeTimers();
        network.mockImplementation(() => new Promise(() => { /* never */ }));
        const getSpotifyEdition = await load();

        const asked = getSpotifyEdition(ALBUM);
        await vi.advanceTimersByTimeAsync(20_000);

        expect(await asked).toEqual({ answered: false });
    });

    it('leaves Spotify alone for an hour after a rate limit, then asks again', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        spotifyAnswers(() => json({}, 429));
        const getSpotifyEdition = await load();

        expect(await getSpotifyEdition(ALBUM)).toEqual({ answered: false });
        vi.setSystemTime(Date.now() + 59 * 60 * 1000);
        expect(await getSpotifyEdition(ALBUM)).toEqual({ answered: false });
        expect(albumRequests()).toBe(1);

        spotifyAnswers(() => json(album('5099751347125')));
        vi.setSystemTime(Date.now() + 2 * 60 * 1000);
        expect(await getSpotifyEdition(ALBUM)).toMatchObject({ edition: { barcode: '5099751347125' }, answered: true });
    });
});
