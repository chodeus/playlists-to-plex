import { errorBoundary } from "@/helpers/errors/errorBoundary";
import { getErrorMessage } from "@/helpers/errors/getErrorMessage";
import axios from "axios";
import { enqueueSnackbar } from "notistack";
import { useCallback, useState } from "react";

/** Starts the sync that a POST to this address starts, and says whether it started. */
export function useStartSync(url: string, onStarted?: () => void) {
    const [starting, setStarting] = useState(false);

    const onStart = useCallback(() => {
        setStarting(true);
        errorBoundary(async () => {
            await axios.post(url);
            setStarting(false);
            enqueueSnackbar('Sync started. It runs in the background.', { variant: 'success' });
            onStarted?.();
        }, (error: unknown) => {
            setStarting(false);
            enqueueSnackbar(`Sync not started. ${getErrorMessage(error)}`, { variant: 'error', autoHideDuration: 8000 });
        }, true);
    }, [onStarted, url]);

    return { starting, onStart };
}
