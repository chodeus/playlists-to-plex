import { expect, test } from 'vitest';
import { isSyncComplete } from './syncComplete';

test('a sync is complete when Plex has every song of the whole list', () => {
    expect(isSyncComplete({ songs: 50, found: 50 })).toBe(true);
    expect(isSyncComplete({ songs: 50, found: 49 })).toBe(false);
});

test('a list cut to its first tracks, an empty one and a sync without counts are never complete', () => {
    expect(isSyncComplete({ first_tracks: 300, songs: 300, found: 300 })).toBe(false);
    expect(isSyncComplete({ songs: 0, found: 0 })).toBe(false);
    expect(isSyncComplete({})).toBe(false);
    expect(isSyncComplete({ songs: 5 })).toBe(false);
});
