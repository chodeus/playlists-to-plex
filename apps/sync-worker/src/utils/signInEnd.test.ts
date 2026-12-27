import axios from 'axios';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromDay, signInEnd, toDay } from '../../../web/src/helpers/signInEnd';

// The web app has no test runner, so its real endpoints run here; only Spotify's answers are made up
vi.mock('@/helpers/errors/generateError', async () => import('../../../web/src/helpers/errors/generateError'));
vi.mock('@/helpers/spotifySignInError', async () => import('../../../web/src/helpers/spotifySignInError'));

const NOW = Date.UTC(2026, 11, 27, 9);
const DAY = 86_400_000;
let dir: string;

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sign-in-end-'));
    vi.stubEnv('TZ', 'UTC');
    vi.stubEnv('STORAGE_DIR', dir);
    vi.stubEnv('ENCRYPTION_KEY', 'ab'.repeat(32));
    vi.stubEnv('SPOTIFY_API_CLIENT_ID', 'client');
    vi.stubEnv('SPOTIFY_API_CLIENT_SECRET', 'secret');
    vi.stubEnv('SPOTIFY_API_REDIRECT_URI', 'https://example.com/callback.html');
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
});

const credentials = () => JSON.parse(readFileSync(join(dir, 'spotify.json'), 'utf8'));

async function connect() {
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { access_token: 'access', refresh_token: 'refresh', expires_in: 3600, token_type: 'Bearer' } });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'u1', display_name: 'Sam' })));
    const { default: handler } = await import('../../../web/pages/api/spotify/token');
    const res = { status: vi.fn().mockReturnThis(), send: vi.fn(), setHeader: vi.fn(), redirect: vi.fn() };
    await handler({ method: 'GET', url: '/api/spotify/token', headers: {}, query: { code: 'code' } } as never, res as never);
    expect(res.redirect).toHaveBeenCalledWith('/sources');
}

async function accounts() {
    const { default: handler } = await import('../../../web/pages/api/spotify/users');
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
    await handler({ method: 'GET', url: '/api/spotify/users', headers: {}, query: {} } as never, res as never);

    return res.json.mock.calls[0]?.[0];
}

async function save(body: object) {
    const { default: handler } = await import('../../../web/pages/api/spotify/users');
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
    await handler({ method: 'PUT', url: '/api/spotify/users', headers: {}, query: {}, body: { id: 'u1', ...body } } as never, res as never);

    return res.status.mock.calls[0]?.[0];
}

describe('the end of a Spotify sign-in', () => {
    it('is 180 days after the account was connected, and connecting again moves it and keeps the settings', async () => {
        await connect();
        const [connected] = await accounts();
        expect(signInEnd(connected, NOW)).toEqual({ date: '25 Jun 2027', ended: false });

        const [first] = credentials();
        writeFileSync(join(dir, 'spotify.json'), JSON.stringify([{ ...first, user: { ...first.user, label: 'Sam', sign_in_ended: true } }]));
        vi.setSystemTime(NOW + 10 * DAY);
        await connect();

        const [again] = await accounts();
        expect(again).toMatchObject({ id: 'u1', label: 'Sam' });
        expect(signInEnd(again, NOW + 10 * DAY)).toEqual({ date: '5 Jul 2027', ended: false });
    });

    it('can follow a day entered by hand, which can be taken away again', async () => {
        writeFileSync(join(dir, 'spotify.json'), JSON.stringify([{ user: { id: 'u1', name: 'Sam' }, access_token: {}, expires_at: 0 }]));

        expect(await save({ connected_at: fromDay('2026-12-01') })).toBe(200);
        const [entered] = await accounts();
        expect(toDay(entered.connected_at)).toBe('2026-12-01');
        expect(signInEnd(entered, NOW)).toEqual({ date: '30 May 2027', ended: false });

        expect(await save({ label: 'Sam' })).toBe(200);
        expect(await save({ connected_at: fromDay('2026-12-28') })).toBe(400);
        expect(await save({ connected_at: '2026-12-02' })).toBe(400);
        expect(await accounts()).toEqual([{ ...entered, label: 'Sam' }]);

        expect(await save({ connected_at: fromDay('') })).toBe(200);
        expect(await accounts()).toEqual([{ id: 'u1', name: 'Sam', label: 'Sam' }]);
    });

    it.each([
        ['31 days before', 149, { date: '25 Jun 2027', ended: false }],
        ['30 days before', 150, { date: '25 Jun 2027', ended: false, warning: 'Spotify ends this sign-in on 25 Jun 2027. Connect again as Sam before then.' }],
        ['a day before', 179, { date: '25 Jun 2027', ended: false, warning: 'Spotify ends this sign-in on 25 Jun 2027. Connect again as Sam before then.' }],
        ['from the day on', 180, { date: '25 Jun 2027', ended: false, warning: 'This sign-in was due to end on 25 Jun 2027. Connect again as Sam.' }]
    ])('says %s what to do', (_case, days, expected) => {
        expect(signInEnd({ id: 'u1', name: 'Sam', connected_at: NOW }, NOW + days * DAY)).toEqual(expected);
    });

    it.each(['Australia/Perth', 'Australia/Sydney', 'Europe/Amsterdam', 'America/New_York'])('is the same day in %s, whether or not the clocks change before it', zone => {
        vi.stubEnv('TZ', zone);
        expect(new Date().getTimezoneOffset()).not.toBe(0);
        const end = (day: string) => signInEnd({ id: 'u1', name: 'Sam', connected_at: fromDay(day)! }, fromDay(day)!).date;

        expect([end('2026-12-01'), end('2026-07-15')]).toEqual(['30 May 2027', '11 Jan 2027']);
    });

    it('has no date for an account from before the app kept it, and says so once Spotify refuses the account', () => {
        expect(signInEnd({ id: 'u1', name: 'Sam' }, NOW)).toEqual({ date: undefined, ended: false });
        const ended = { date: 'Ended', ended: true, warning: 'Spotify ended this sign-in. Connect again as Sam.' };
        expect(signInEnd({ id: 'u1', name: 'Sam', sign_in_ended: true }, NOW)).toEqual(ended);
        expect(signInEnd({ id: 'u1', name: 'Sam', connected_at: NOW, sign_in_ended: true }, NOW)).toEqual(ended);
    });
});
