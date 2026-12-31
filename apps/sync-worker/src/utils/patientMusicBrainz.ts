import { askMusicBrainzPatiently, musicBrainzAnswers, musicBrainzDownForMs } from "@spotify-to-plex/shared-utils/lidarr/utils/musicBrainzGet";

// Outage waits in a row, with no answer from MusicBrainz between them: an answer from the cache says nothing about it
const MAX_OUTAGE_WAITS_IN_A_ROW = 5;
// And in all: an hour of waiting for a MusicBrainz that comes and goes
const MAX_OUTAGE_WAITS_PER_RUN = 30;
// How long a run asks a busy MusicBrainz patiently: with no end, a list of hundreds would hold it for hours
const PATIENT_FOR_MS = 60 * 60 * 1000;

export type AskMusicBrainz = ReturnType<typeof patientMusicBrainz>;

/** A run's questions to MusicBrainz: one that meets an outage waits it out and is asked once more, until MusicBrainz answers nothing over five waits in a row or the run has waited thirty times. */
export function patientMusicBrainz() {
    const patientUntil = Date.now() + PATIENT_FOR_MS;
    let waits = 0;
    let waitsInAll = 0;
    let answersSeen = musicBrainzAnswers();

    return async <T>(name: string, ask: () => Promise<T>, unanswered: (answer: T) => boolean) => {
        const askPatiently = () => askMusicBrainzPatiently(patientUntil, ask);
        const answer = await askPatiently();
        // One answer is enough: a busy MusicBrainz can answer an album's address and refuse its search
        if (musicBrainzAnswers() > answersSeen)
            waits = 0;

        answersSeen = musicBrainzAnswers();
        // A search refused outright (403) is "unavailable" too, with no outage to wait out
        const wait = musicBrainzDownForMs();
        if (!unanswered(answer) || wait === 0 || waits >= MAX_OUTAGE_WAITS_IN_A_ROW || waitsInAll >= MAX_OUTAGE_WAITS_PER_RUN)
            return answer;

        waits++;
        waitsInAll++;
        console.log(`MusicBrainz unavailable, asking again in ${Math.ceil(wait / 1000)}s: ${name}`);
        await new Promise(resolve => {
            setTimeout(resolve, wait);
        });

        return askPatiently();
    };
}
