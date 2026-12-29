import type { SearchResponse } from '@spotify-to-plex/plex-music-search/types/SearchResponse';
import { expect, test } from 'vitest';
import { wroteWholeList } from './wroteWholeList';

const track = (id: string, rest: Partial<SearchResponse> = {}): SearchResponse => ({ id, artist: 'Artist', title: id, album: 'Album', result: [], ...rest });
const inPlex = (id: string) => track(id, { result: [{ id: `/library/metadata/${id}` }] } as Partial<SearchResponse>);
const clean = { refused: 0, unplaced: 0, unlisted: false };
const none = new Map<string, string>();

test('a sync that read the whole list and put every song in Plex can stop the playlist', () => {
    expect(wroteWholeList([inPlex('1'), inPlex('2')], none, clean)).toBe(true);
    // A song that Plex does not have leaves the counts short: that is not for this to say
    expect(wroteWholeList([inPlex('1'), track('2')], none, clean)).toBe(true);
});

test('one that left a song out of Plex, or did not read the whole list, cannot', () => {
    const all = [inPlex('1'), inPlex('2')];
    expect(wroteWholeList(all, none, { ...clean, refused: 1 })).toBe(false);
    expect(wroteWholeList(all, none, { ...clean, unplaced: 1 })).toBe(false);
    expect(wroteWholeList(all, none, { ...clean, unlisted: true })).toBe(false);
});

test('nor can one in which Plex did not answer for a song, also where the song kept its saved match', () => {
    expect(wroteWholeList([inPlex('1'), track('2', { failed: true })], none, clean)).toBe(false);
    expect(wroteWholeList([inPlex('1'), track('2')], new Map([['2', '/library/metadata/2']]), clean)).toBe(false);
});
