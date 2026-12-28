import { afterEach, describe, expect, it, vi } from 'vitest';

// The web app has no test runner, so its real endpoint runs here
vi.mock('@/helpers/errors/generateError', async () => import('../../../web/src/helpers/errors/generateError'));

async function ask() {
    const { default: handler } = await import('../../../web/pages/api/spotify/old-address');
    const res = { json: vi.fn(), setHeader: vi.fn() };
    await handler({ method: 'GET', url: '/api/spotify/old-address', headers: {}, query: {} } as never, res as never);

    return res.json.mock.calls[0]?.[0];
}

describe('GET /api/spotify/old-address', () => {
    afterEach(() => { vi.unstubAllEnvs() });

    it.each([
        ['https://chodeus.github.io/spotify-to-plex/callback.html', true],
        ['https://chodeus.github.io/spotify-to-plex/callback', true],
        [' https://chodeus.github.io/spotify-to-plex/callback.html', true],
        ['https://chodeus.github.io/playlists-to-plex/callback.html', false],
        ['http://127.0.0.1:9030/api/spotify/token', false],
        ['https://spotify-to-plex.example.com/api/spotify/token', false],
        [undefined, false]
    ])('for %s says old: %s', async (address, old) => {
        vi.stubEnv('SPOTIFY_API_REDIRECT_URI', address);
        expect(await ask()).toEqual({ old });
    });
});
