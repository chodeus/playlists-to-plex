/**
 * Whether this run has nothing to do, ending it as complete if so. Nothing
 * enrolled is a job with no work, not a failure - throwing left the nightly
 * sync showing red for as long as the list was empty.
 */
export function hasNothingEnrolled(items: unknown[], label: string, complete: () => void) {
    if (items.length > 0)
        return false;

    console.log(`No ${label} are enrolled for syncing`);
    complete();

    return true;
}
