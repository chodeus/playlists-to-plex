export type SpotifyUser = {
    id: string,
    name: string,
    // When the account was last connected, set by the sign-in or by hand: Spotify itself gives no date
    connected_at?: number
    // Spotify refused the sign-in when the app last renewed its token
    sign_in_ended?: boolean
    sync?: boolean
    label?: string
    recentContext?: boolean
    // Playlists for this user's items are made as this Plex Home user
    plex_home_user?: { uuid: string, title: string }
}