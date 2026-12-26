import { guideUrl } from "@/helpers/guideUrl";
import { type Polled, usePolled } from "@/hooks/usePolled";
import type { GetMovedToResponse } from "@/pages/api/moved-to";
import { Box } from "@mui/material";
import { useEffect } from "react";
import Message from "./Message";

// Each page draws its own: starting from the last answer keeps the page from jumping on every page change
let lastAnswer: Polled<GetMovedToResponse> | undefined;

/** Tells whoever runs the image from its old address to change it. It cannot be closed: that address gets no more updates. */
export default function MovedNotice() {
    const { data, failed } = usePolled<GetMovedToResponse>('/api/moved-to', { first: lastAnswer, everyMs: 3_600_000 });
    useEffect(() => { lastAnswer = { data, failed } }, [data, failed]);
    if (!data?.image)
        return null;

    return (
        <Box sx={{ mb: 3 }}>
            <Message severity="warning" title="This app has a new image address" action={{ label: 'How to move', href: guideUrl('installation#moving-from-the-old-name') }}>
                Change your container’s image to <Box component="code" sx={{ color: 'text.primary' }}>{data.image}</Box>. The address it uses now gets no updates after version 2.0.0. Leave the rest of the container as it is, and your settings stay.
            </Message>
        </Box>
    );
}
