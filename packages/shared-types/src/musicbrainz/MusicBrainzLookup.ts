/**
 * The outcome of resolving a Spotify album to MusicBrainz. "not-found" means
 * MusicBrainz answered and had nothing; "unavailable" means it never answered,
 * which is not the same thing and must not be remembered as a miss.
 */
export type MusicBrainzLookup =
    // releaseId: the release the album's store address or Spotify's barcode leads to, or one that is another recording (releaseRequired: only that release will do, never a pseudo-release)
    // unconfirmed: the cached answer, given because MusicBrainz did not answer when it was asked again
    | { status: 'found'; releaseGroupId: string; artistId: string; releaseId?: string; releaseRequired?: boolean; unconfirmed?: boolean }
    | { status: 'not-found' }
    | { status: 'unavailable' };
