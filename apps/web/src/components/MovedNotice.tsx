import { type Polled, usePolled } from "@/hooks/usePolled";
import type { GetMovedResponse } from "@/pages/api/moved";
import { Alert, Box } from "@mui/material";
import { useEffect } from "react";

// Each page draws its own: starting from the last answer keeps the page from jumping on every page change
let lastAnswer: Polled<GetMovedResponse> | undefined;

/** One line for whoever runs the image from its old address, which gets no updates after 2.0.0. */
export default function MovedNotice() {
    const { data, failed } = usePolled<GetMovedResponse>('/api/moved', { first: lastAnswer, everyMs: 3_600_000 });
    useEffect(() => { lastAnswer = { data, failed } }, [data, failed]);
    if (!data?.moved)
        return null;

    return (
        <Alert severity="warning" sx={{ mb: 3 }}>
            This image has moved. Change your container’s image to <Box component="code" sx={{ color: 'text.primary' }}>
                ghcr.io/chodeus/playlists-to-plex:latest
            </Box> or <Box component="code" sx={{ color: 'text.primary' }}>:nightly</Box>
        </Alert>
    );
}
