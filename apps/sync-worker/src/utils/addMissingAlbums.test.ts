import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runExclusive } from '@spotify-to-plex/shared-utils/utils/syncLock';
import { syncLidarr } from '../jobs/lidarr';
import { addMissingAlbums } from './addMissingAlbums';

// Only the network is faked: the Spotify client, the state and the list files are real
const NO_ALBUM = '1AAAAAAAAAAAAAAAAAAAAA';
const LISTED = '2BBBBBBBBBBBBBBBBBBBBB';
const LISTENBRAINZ = '863dd3b3-c525-427c-a0fb-faa75b1dde37';
const ALBUM_ID = '3CCCCCCCCCCCCCCCCCCCCC';
const SONG = { spotify_id: NO_ALBUM, artist_name: 'Swedish House Mafia', track_name: 'Save The World', album_name: 'Save The World', spotify_album_id: 'unknown', duration_ms: 212_000 };
const OTHER = { spotify_id: LISTED, artist_name: 'Loadstar', track_name: 'Lifeline', album_name: 'Lifeline / Switch', spotify_album_id: 'al-other' };
const OTHER_ALBUM = { artist_name: 'Loadstar', album_name: 'Lifeline / Switch', spotify_album_id: 'al-other' };

let dir: string;
let asked: string[];
let spotify: () => Response;
const write = (name: string, data: unknown) => { writeFileSync(join(dir, name), JSON.stringify(data)) };
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const state = () => ({
    p1: { synced_at: 1, songs: 9, found: 7, missing: { spotify: [NO_ALBUM, LISTED], tidal: [], lidarr: [OTHER_ALBUM], slskd: [SONG, OTHER] } },
    p2: { synced_at: 2, missing: { spotify: [NO_ALBUM], tidal: [], lidarr: [], slskd: [SONG, { ...SONG, spotify_id: LISTENBRAINZ }] } }
});
const found = () => Response.json({ tracks: [{ id: NO_ALBUM, duration_ms: 212_000, external_ids: { isrc: 'GBAAA1100001' }, album: { id: ALBUM_ID, name: 'Until Now', artists: [{ name: 'Swedish House Mafia' }] } }] });

beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'missing-albums-'));
    vi.stubEnv('STORAGE_DIR', dir);
    vi.stubEnv('TMPDIR', dir);
    vi.stubEnv('SPOTIFY_API_CLIENT_ID', 'client');
    vi.stubEnv('SPOTIFY_API_CLIENT_SECRET', 'secret');
    asked = [];
    spotify = found;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url.includes('accounts.spotify.com'))
            return Response.json({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 });

        asked.push(new URL(url).searchParams.get('ids') ?? url);

        return spotify();
    }));
    write('playlists_sync_state.json', state());
    vi.spyOn(console, 'log').mockImplementation(() => { /* expected */ });
    vi.spyOn(console, 'error').mockImplementation(() => { /* expected */ });
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
});

describe('addMissingAlbums', () => {
    it("lists the album of a song that came without one, for Lidarr and on the song with its ISRC, and asks Spotify only for Spotify's songs", async () => {
        const album = { artist_name: 'Swedish House Mafia', album_name: 'Until Now', spotify_album_id: ALBUM_ID };
        const song = { ...SONG, album_name: 'Until Now', spotify_album_id: ALBUM_ID, isrc: 'GBAAA1100001' };

        await addMissingAlbums();

        expect(asked).toEqual([NO_ALBUM]);
        expect(read('missing_tracks_lidarr.json')).toEqual([OTHER_ALBUM, album]);
        expect(read('missing_tracks_slskd.json')).toEqual([song, OTHER, { ...SONG, spotify_id: LISTENBRAINZ }]);
        expect(read('playlists_sync_state.json')).toEqual({
            p1: { ...state().p1, missing: { ...state().p1.missing, lidarr: [OTHER_ALBUM, album], slskd: [song, OTHER] } },
            p2: { ...state().p2, missing: { ...state().p2.missing, lidarr: [album], slskd: [song, { ...SONG, spotify_id: LISTENBRAINZ }] } }
        });

        await addMissingAlbums();
        expect(asked).toHaveLength(1);
    });

    it.each([
        ['does not know the song', () => Response.json({ tracks: [null] })],
        ['answers with an error', () => new Response('{}', { status: 500 })]
    ])('leaves the song as it is when Spotify %s', async (_case, answer) => {
        spotify = answer;

        await addMissingAlbums();

        expect(asked).toHaveLength(1);
        expect(read('playlists_sync_state.json')).toEqual(state());
    });

    // That sync writes the state and the lists at its end, from what it read at its start
    it('changes nothing while the playlists sync runs', async () => {
        await runExclusive('playlists', async () => addMissingAlbums());

        expect(read('playlists_sync_state.json')).toEqual(state());
    });

    it('asks nothing without Spotify credentials', async () => {
        vi.stubEnv('SPOTIFY_API_CLIENT_ID', '');

        await addMissingAlbums();

        expect(asked).toEqual([]);
        expect(read('playlists_sync_state.json')).toEqual(state());
    });
});

describe('syncLidarr with a song that came without an album', () => {
    const sent = () => Object.values(read('lidarr_sync_log.json') as Record<string, { album_name: string }>).map(({ album_name }) => album_name);

    // MusicBrainz has both albums, and Lidarr's metadata has neither yet
    beforeEach(() => {
        vi.stubEnv('LIDARR_API_KEY', 'key');
        write('lidarr.json', { enabled: true, url: 'http://lidarr.test', root_folder_path: '/m', quality_profile_id: 1, metadata_profile_id: 1, auto_sync: true });
        write('album_musicbrainz_links.json', [OTHER_ALBUM.spotify_album_id, ALBUM_ID].map(id => (
            { spotify_album_id: id, musicbrainz_release_group_id: `rg-${id}`, musicbrainz_artist_id: 'ar', musicbrainz_release_id: null, edition_asked: true, cached_at: Date.now() }
        )));
        write('missing_tracks_lidarr.json', [OTHER_ALBUM]);
        vi.spyOn(axios, 'get').mockResolvedValue({ data: [] });
    });

    it('sends its album in the same run', async () => {
        await syncLidarr();

        expect(sent()).toEqual(['Lifeline / Switch', 'Until Now']);
    }, 20_000);

    it('still sends the other albums when the lists cannot be written', async () => {
        mkdirSync(join(dir, 'missing_tracks_spotify.txt'));

        await syncLidarr();

        expect(sent()).toEqual(['Lifeline / Switch']);
    }, 20_000);
});
