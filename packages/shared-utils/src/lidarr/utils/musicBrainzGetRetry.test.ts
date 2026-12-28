import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Real axios errors, so the retry fires; only the request itself is faked
const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));
vi.mock('axios', async importOriginal => {
    const actual = await importOriginal<typeof import('axios')>();

    return { ...actual, default: { ...actual.default, get: getMock } };
});

// The module keeps pacing and outage state; each test gets its own copy, as each starts its own fake clock
let musicBrainzGet: typeof import('./musicBrainzGet').musicBrainzGet;
let askMusicBrainzPatiently: typeof import('./musicBrainzGet').askMusicBrainzPatiently;

describe('musicBrainzGet retry', () => {
    beforeEach(async () => {
        vi.resetModules();
        getMock.mockReset();
        ({ askMusicBrainzPatiently, musicBrainzGet } = await import('./musicBrainzGet'));
    });

    afterEach(() => vi.useRealTimers());

    // The pacing interval is 1100 ms, retries included
    it('keeps a retry and the next request a full interval apart', async () => {
        vi.useFakeTimers();
        const sentAt: number[] = [];
        getMock.mockImplementation(() => {
            sentAt.push(Date.now());

            if (sentAt.length === 1)
                return Promise.reject(new AxiosError('busy', 'ERR_BAD_RESPONSE', undefined, undefined, { status: 503 } as AxiosResponse));

            return Promise.resolve({ data: {} });
        });

        const first = musicBrainzGet('https://musicbrainz.org/ws/2/a');
        // Just the retry's own delay, so the next call starts the moment the retry is done
        await vi.advanceTimersByTimeAsync(2000);
        await first;
        const second = musicBrainzGet('https://musicbrainz.org/ws/2/b');
        await vi.advanceTimersByTimeAsync(2000);
        await second;

        expect(sentAt).toHaveLength(3);
        expect(sentAt[2]! - sentAt[1]!).toBeGreaterThanOrEqual(1100);
    });

    it('retries a busy MusicBrainz three times, each wait twice the last, then gives up', async () => {
        vi.useFakeTimers();
        const busy = () => Promise.reject(new AxiosError('busy', 'ERR_BAD_RESPONSE', undefined, undefined, { status: 503 } as AxiosResponse));

        // Busy three times, then answers: the fourth try gets through
        const sentAt: number[] = [];
        getMock.mockImplementation(() => {
            sentAt.push(Date.now());

            return sentAt.length <= 3 ? busy() : Promise.resolve({ data: { ok: true } });
        });
        const answered = musicBrainzGet('https://musicbrainz.org/ws/2/a');
        await vi.advanceTimersByTimeAsync(30_000);
        await expect(answered).resolves.toMatchObject({ data: { ok: true } });
        expect(sentAt).toHaveLength(4);
        expect(sentAt[1]! - sentAt[0]!).toBeGreaterThanOrEqual(2000);
        expect(sentAt[2]! - sentAt[1]!).toBeGreaterThanOrEqual(4000);
        expect(sentAt[3]! - sentAt[2]!).toBeGreaterThanOrEqual(8000);

        // Busy every time: four tries, then the 503 is the caller's
        getMock.mockReset();
        getMock.mockImplementation(busy);
        const refused = musicBrainzGet('https://musicbrainz.org/ws/2/b');
        const settled = refused.catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(await settled).toBeInstanceOf(AxiosError);
        expect(getMock).toHaveBeenCalledTimes(4);
    });

    describe('for a patient caller', () => {
        const refusal = (headers = {}) => new AxiosError('busy', 'ERR_BAD_RESPONSE', undefined, undefined, { status: 503, headers } as unknown as AxiosResponse);
        const dropped = () => new AxiosError('socket hang up', 'ECONNRESET');
        let startedAt: number;
        // When the call ended and with what, in ms from its start
        const settle = async (call: () => ReturnType<typeof musicBrainzGet>) => {
            const at = Date.now();

            return call()
                .then(({ data }) => data, (error: unknown) => (error as AxiosError).code)
                .then(result => ({ result, after: Date.now() - at }));
        };
        const get = async () => musicBrainzGet('https://musicbrainz.org/ws/2/a');
        const ask = async () => {
            const settled = settle(async () => askMusicBrainzPatiently(startedAt + (60 * 60_000), get));
            await vi.advanceTimersByTimeAsync(10 * 60_000);

            return settled;
        };

        beforeEach(() => {
            vi.useFakeTimers();
            startedAt = Date.now();
        });

        it('goes on every two seconds after the third retry, and gets the answer', async () => {
            const sentAt: number[] = [];
            getMock.mockImplementation(async () => {
                sentAt.push(Date.now() - startedAt);
                if (sentAt.length < 10)
                    throw refusal();

                return { data: 'answer' };
            });

            expect(await ask()).toEqual({ result: 'answer', after: 26_000 });
            expect(sentAt).toEqual([0, 2000, 6000, 14_000, 16_000, 18_000, 20_000, 22_000, 24_000, 26_000]);
        });

        it('gives up after a minute', async () => {
            getMock.mockImplementation(async () => { throw refusal() });

            expect(await ask()).toEqual({ result: 'ERR_BAD_RESPONSE', after: 60_000 });
        });

        it('goes on after a dropped connection between refusals', async () => {
            let calls = 0;
            getMock.mockImplementation(async () => {
                calls++;
                if (calls < 6)
                    throw calls === 5 ? dropped() : refusal();

                return { data: 'answer' };
            });

            expect(await ask()).toMatchObject({ result: 'answer' });
        });

        // The first of these waits uses up the patient minute
        it('keeps to three retries when each refusal names a wait of a minute', async () => {
            getMock.mockImplementation(async () => { throw refusal({ 'retry-after': '60' }) });

            expect(await ask()).toEqual({ result: 'ERR_BAD_RESPONSE', after: 180_000 });
            expect(getMock).toHaveBeenCalledTimes(4);
        });

        it('keeps to three retries once its time is over', async () => {
            await vi.advanceTimersByTimeAsync(60 * 60_000);
            getMock.mockImplementation(async () => { throw refusal() });

            expect(await ask()).toEqual({ result: 'ERR_BAD_RESPONSE', after: 14_000 });
        });

        // A sync started from its page runs in the web server, beside a manual send
        it("leaves another caller's call at three retries meanwhile", async () => {
            getMock.mockImplementation(async () => { throw refusal() });

            const settled = Promise.all([settle(async () => askMusicBrainzPatiently(startedAt + (60 * 60_000), get)), settle(get)]);
            await vi.advanceTimersByTimeAsync(10 * 60_000);
            const [job, page] = await settled;

            expect(job.after).toBeGreaterThanOrEqual(60_000);
            expect(page.after).toBeLessThan(20_000);
        });

        it('does not ask again after a 404', async () => {
            getMock.mockImplementation(async () => { throw new AxiosError('not found', 'ERR_BAD_REQUEST', undefined, undefined, { status: 404 } as AxiosResponse) });

            expect(await ask()).toEqual({ result: 'ERR_BAD_REQUEST', after: 0 });
        });
    });

    // Each try already waited out the request timeout, and a manual send waits on all of them
    it('retries a request that got no answer only once', async () => {
        vi.useFakeTimers();
        getMock.mockImplementation(() => Promise.reject(new AxiosError('timeout of 20000ms exceeded', 'ECONNABORTED')));

        const settled = musicBrainzGet('https://musicbrainz.org/ws/2/a').catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(30_000);

        expect(await settled).toBeInstanceOf(AxiosError);
        expect(getMock).toHaveBeenCalledTimes(2);
    });

    // A 404 is an answer, not an outage
    it('keeps asking after a failure that is not transient', async () => {
        vi.useFakeTimers();
        getMock.mockRejectedValueOnce(new AxiosError('not found', 'ERR_BAD_REQUEST', undefined, undefined, { status: 404 } as AxiosResponse));
        const missing = musicBrainzGet('https://musicbrainz.org/ws/2/a').catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(2000);
        expect(await missing).toBeInstanceOf(AxiosError);

        getMock.mockResolvedValueOnce({ data: { ok: true } });
        const next = musicBrainzGet('https://musicbrainz.org/ws/2/b');
        await vi.advanceTimersByTimeAsync(2000);
        await expect(next).resolves.toMatchObject({ data: { ok: true } });
        expect(getMock).toHaveBeenCalledTimes(2);
    });

    // Else a run pays every retry again on each album while MusicBrainz is down
    it('fails at once for two minutes after a call spends every retry, then asks again', async () => {
        vi.useFakeTimers();
        getMock.mockImplementation(() => Promise.reject(new AxiosError('busy', 'ERR_BAD_RESPONSE', undefined, undefined, { status: 503 } as AxiosResponse)));
        const refused = musicBrainzGet('https://musicbrainz.org/ws/2/a').catch((error: unknown) => error);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(await refused).toBeInstanceOf(AxiosError);

        // The same transient error, so callers still answer "unavailable"
        await expect(musicBrainzGet('https://musicbrainz.org/ws/2/b')).rejects.toBeInstanceOf(AxiosError);
        expect(getMock).toHaveBeenCalledTimes(4);

        getMock.mockReset();
        getMock.mockResolvedValue({ data: { ok: true } });
        await vi.advanceTimersByTimeAsync(2 * 60_000);
        const back = musicBrainzGet('https://musicbrainz.org/ws/2/c');
        await vi.advanceTimersByTimeAsync(2000);
        await expect(back).resolves.toMatchObject({ data: { ok: true } });
        expect(getMock).toHaveBeenCalledTimes(1);
    });

    // The queued request had claimed its slot before the 503 arrived
    it('holds the retry and a queued request for the wait Retry-After names', async () => {
        vi.useFakeTimers();
        const sentAt: number[] = [];
        getMock.mockImplementation(() => {
            sentAt.push(Date.now());

            if (sentAt.length === 1)
                return Promise.reject(new AxiosError('busy', 'ERR_BAD_RESPONSE', undefined, undefined, { status: 503, headers: { 'retry-after': '5' } } as unknown as AxiosResponse));

            return Promise.resolve({ data: {} });
        });

        const first = musicBrainzGet('https://musicbrainz.org/ws/2/a');
        const queued = musicBrainzGet('https://musicbrainz.org/ws/2/b');
        await vi.advanceTimersByTimeAsync(60_000);
        await Promise.all([first, queued]);

        expect(sentAt).toHaveLength(3);
        expect(Math.min(sentAt[1]!, sentAt[2]!) - sentAt[0]!).toBeGreaterThanOrEqual(5000);
    });
});
