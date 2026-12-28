import { errorBoundary } from "@/helpers/errors/errorBoundary";
import { signInEnd } from "@/helpers/signInEnd";
import type { GetSpotifyUserResponse } from "@/pages/api/spotify/users";
import { addsRecentlyPlayed } from "@spotify-to-plex/shared-utils/spotify/addsRecentlyPlayed";
import { Alert, Box, Button, Link, Typography } from "@mui/material";
import axios from "axios";
import { enqueueSnackbar } from "notistack";
import { Fragment, useCallback, useState } from "react";
import AccountSettingsDialog from "./AccountSettingsDialog";
import ChooseItemsDialog from "./ChooseItemsDialog";
import { confirm } from "./ConfirmProvider/ConfirmProvider";

type Props = {
    readonly user: GetSpotifyUserResponse
    /** The account was changed or removed */
    readonly onChanged: () => void
    /** A playlist or album was added from it */
    readonly onAdded: () => void
}

const CONNECT = '/api/spotify/login';

/** One connected Spotify account: how it is set up, and what can be done with it. */
export default function SpotifyAccount({ user, onChanged, onAdded }: Props) {
    const { id, name, plex_home_user: plexUser } = user;
    const [open, setOpen] = useState<'playlists' | 'albums' | 'settings'>();
    const onPlaylists = useCallback(() => setOpen('playlists'), []);
    const onAlbums = useCallback(() => setOpen('albums'), []);
    const onSettings = useCallback(() => setOpen('settings'), []);
    const onClose = useCallback(() => setOpen(undefined), []);

    const onSaved = useCallback(() => {
        // Another window can be open by the time a slow save ends
        setOpen(current => current === 'settings' ? undefined : current);
        onChanged();
    }, [onChanged]);

    const onRemove = useCallback(() => {
        errorBoundary(async () => {
            const moves = plexUser ? ` From then on, its playlists are made for the Plex owner, not for ${plexUser.title}.` : '';
            await confirm({
                title: `Remove the Spotify account “${name}”?`,
                content: `Nothing new is added from it, and its private playlists and liked songs can no longer be read. The playlists in Plex stay.${moves}`,
                confirmationText: 'Remove'
            });
            await axios.delete('/api/spotify/users', { params: { id } });
            enqueueSnackbar(`Removed ${name}`);
            onChanged();
        });
    }, [id, name, onChanged, plexUser]);

    const signIn = signInEnd(user, Date.now());
    const facts = [
        ['Recently played', addsRecentlyPlayed(user) ? 'Added each night' : 'Not added'],
        ['Group for new playlists', user.label || 'None'],
        ['Plex user', plexUser?.title ?? 'Plex owner'],
        ['Sign-in ends', signIn.date ?? <Fragment key="unknown">Not known. <Link href={CONNECT}>Connect again</Link>, or enter the day in Sync settings.</Fragment>]
    ] as const;

    return (
        <Box component="section">
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
                <Typography component="h3" sx={{ fontSize: 17, fontWeight: 500, minWidth: 0 }}>{name}</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    <Button onClick={onPlaylists}>Choose playlists</Button>
                    <Button onClick={onAlbums}>Choose albums</Button>
                    <Button onClick={onSettings}>Sync settings</Button>
                    <Button color="error" onClick={onRemove}>Remove</Button>
                </Box>
            </Box>
            <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 2, m: 0, mt: 2 }}>
                {facts.map(([fact, value]) => (
                    <Box key={fact}>
                        <Typography component="dt" variant="body2" color="textSecondary">{fact}</Typography>
                        <Box component="dd" sx={{ m: 0 }}>{value}</Box>
                    </Box>
                ))}
            </Box>
            {!!signIn.warning && <Alert severity={signIn.ended ? 'error' : 'warning'} sx={{ mt: 2 }} action={<Button href={CONNECT} color="inherit" size="small">Connect again</Button>}>
                {signIn.warning}
            </Alert>}
            {open === 'settings' && <AccountSettingsDialog user={user} onClose={onClose} onSaved={onSaved} />}
            {(open === 'playlists' || open === 'albums') && <ChooseItemsDialog user={user} type={open} onClose={onClose} onAdded={onAdded} />}
        </Box>
    );
}
