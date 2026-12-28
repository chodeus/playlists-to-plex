import { guideUrl } from "@/helpers/guideUrl";
import { usePolled } from "@/hooks/usePolled";
import type { GetOldAddressResponse } from "@/pages/api/spotify/old-address";
import { Alert, Box, Link } from "@mui/material";

/** For whoever set the Spotify sign-in up before the app was renamed: signing in again does not change the address. */
export default function OldSignInAddress() {
    const { data } = usePolled<GetOldAddressResponse>('/api/spotify/old-address', { everyMs: 3_600_000 });
    if (!data?.old)
        return null;

    return (
        <Alert severity="warning">
            Your Spotify sign-in uses the app’s old web address, which will be switched off. In the{' '}
            <Link href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer" color="inherit">
                Spotify dashboard
            </Link>
            , add this redirect URI to your app:{' '}
            <Box component="code" sx={{ color: 'text.primary' }}>{guideUrl('callback.html')}</Box>
            . Then set it as{' '}
            <Box component="code" sx={{ color: 'text.primary' }}>
                SPOTIFY_API_REDIRECT_URI
            </Box>
            {' '}in this app’s container.
        </Alert>
    );
}
