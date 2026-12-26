import { type Polled, usePolled } from "@/hooks/usePolled";
import type { GetMovedToResponse } from "@/pages/api/moved-to";
import { Alert, Box } from "@mui/material";
import { useEffect } from "react";

// Each page draws its own: starting from the last answer keeps the page from jumping on every page change
let lastAnswer: Polled<GetMovedToResponse> | undefined;

/** One line for whoever runs the image from its old address, which gets no updates after 2.0.0. */
export default function MovedNotice() {
    const { data, failed } = usePolled<GetMovedToResponse>('/api/moved-to', { first: lastAnswer, everyMs: 3_600_000 });
    useEffect(() => { lastAnswer = { data, failed } }, [data, failed]);
    if (!data?.image)
        return null;

    return (
        <Alert severity="warning" sx={{ mb: 3 }}>
            This image has moved. Change your container’s image to <Box component="code" sx={{ color: 'text.primary' }}>{data.image}</Box>
        </Alert>
    );
}
