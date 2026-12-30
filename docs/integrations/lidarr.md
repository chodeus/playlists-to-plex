---
title: Lidarr
parent: Integrations
nav_order: 1
---

# Lidarr Integration

When you have configured the Lidarr integration, you can automatically send missing albums to Lidarr for download.

{: .warning }
Lidarr synchronizes albums, not songs. A playlist can easily contain songs from 50+ albums. This feature will cause many albums to be downloaded by Lidarr.

---

## Prerequisites

1. A running [Lidarr](https://github.com/Lidarr/Lidarr) instance
2. Lidarr API Key (Settings → General → Security → API Key)

---

## Configuration

### Step 1: Add Environment Variable

```sh
-e LIDARR_API_KEY=YOUR_LIDARR_API_KEY
```

### Step 2: Configure in App

Go to **Settings → Lidarr**, turn on **Send missing albums to Lidarr**, and fill in:

| Setting | Description |
|---------|-------------|
| Lidarr address | Where your Lidarr is (e.g., `http://192.168.1.100:8686`) |
| Root folder | The folder in Lidarr where music goes (must match a root folder in Lidarr) |
| Quality profile | Picked from the profiles in your Lidarr |
| Metadata profile | Picked from the profiles in your Lidarr |
| Run with the nightly sync | Sends missing albums each night, and with **Sync now** |
| Only accept the playlist's edition | Leave this off unless your downloads carry the same edition as Spotify or Apple Music |

**Test connection** checks the address and the API key. The profile lists fill once Lidarr answers.

![Lidarr Settings](../assets/images/lidarr_settings.jpg)

---

## Usage

### Sending Albums Manually

On a playlist's page, click **View missing songs**. The button at the top, such as **Send 11 albums to Lidarr**, lists the albums of those songs. Click **Send** next to each album that Lidarr should download.

### Albums not in MusicBrainz

Lidarr can only add an album MusicBrainz has an entry for. **Sync → Not in MusicBrainz** lists the missing albums it could not add or search, each with what to do about it. Most need an import into MusicBrainz with Harmony. After an import, allow 2-3 hours for Lidarr's metadata server to pick it up; the next sync, or **Check again now** on that page, sends it.

### Automatic Sync

When **Run with the nightly sync** is on, missing albums are sent to Lidarr during the daily synchronization process.

Sometimes a song's own album cannot bring it: MusicBrainz does not have the album, Lidarr has all of it without the song, or Lidarr keeps another version of it. For a song of a Spotify or ListenBrainz playlist, the sync then looks in MusicBrainz for another release by the same artist that has the song, and sends that to Lidarr. Compilations by several artists are left out. The log says which song each of these albums is for.

Trigger manually with a POST request:
```
curl -X POST http://[IP-ADDRESS]:9030/api/sync/lidarr
```

### Sync a Playlist Soon After an Import

Without this, a playlist gets an imported song at the next nightly check. To get it within minutes, let Lidarr report its imports:

1. In Lidarr, go to **Settings → Connect**, click **+** and pick **Webhook**.
2. Tick only **On Release Import** and **On Upgrade**.
3. Set **URL** to `http://[IP-ADDRESS]:9030/api/lidarr/imported` and leave **Method** on **POST**.
4. Click **Test**, then **Save**.

Two minutes after the last import, or every 15 minutes while imports keep coming, Playlists to Plex looks in Plex for the missing songs that the new albums may hold. It then syncs each playlist that misses one. While playlists, albums or accounts sync, it waits for that to end. Plex must have the album by then: under the same **Connect** page, a **Plex Media Server** connection makes Lidarr update the library at once.

Lidarr sends the message, so the **URL** must start with an address of this app that Lidarr can reach. Lidarr's own address or proxy makes no difference:

- **Both on your network:** use this app's local address, even if you open one of them through a reverse proxy.
- **Lidarr somewhere else,** such as a rented server: connect the two with a VPN, and use this app's address in the VPN.
- **No VPN:** put this app behind a reverse proxy with https and a username and password (basic authentication). Set the **URL** to `https://[PROXY-ADDRESS]/api/lidarr/imported`, and fill in **Username** and **Password** in the webhook. Lidarr cannot get past a login page.

Do not open port 9030 to the internet: the app has no login of its own.

---

## Downloading from Soulseek through a Lidarr plugin

If Lidarr has a plugin that adds a slskd indexer and download client, Lidarr can fetch the albums this integration sends from Soulseek. Lidarr downloads whole albums and imports them against MusicBrainz, so use this setup instead of the [SLSKD integration](slskd) in Playlists to Plex.

1. In Playlists to Plex, go to **Settings → Lidarr** and turn on **Send missing albums to Lidarr** and **Run with the nightly sync**.
2. In **Settings → SLSKD**, turn off **Run with the nightly sync**. Turn off **Send missing songs to SLSKD** too, unless you use its manual search and the plugin only picks up the downloads Lidarr starts (see the warning below).
3. In Lidarr, go to **Settings → Indexers**, edit the plugin's slskd indexer, and turn on **Enable Automatic Search**. When Playlists to Plex sends an album, it asks Lidarr to search for it, and Lidarr only runs that search on indexers with automatic search on.

{: .warning }
Some plugins' slskd download clients pick up every download in slskd, not only the ones Lidarr starts. Some always do; others have a setting for it, such as an advanced checkbox named **Inclusive**. Such a client also picks up the single songs Playlists to Plex downloads through slskd, from its SLSKD sync or its manual search. Lidarr then tries to import each song as an album of its own, and most of those imports fail to match. Check your plugin's download client settings and documentation. If it picks up every download, keep **Send missing songs to SLSKD** off in Playlists to Plex. If it has a setting for this, you can turn the setting off instead, so Lidarr only tracks the downloads it starts.
