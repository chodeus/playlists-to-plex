# Changelog

## [2.3.1](https://github.com/chodeus/playlists-to-plex/compare/v2.3.0...v2.3.1) (2027-01-02)


### Dependencies

* **deps:** update app dependencies ([#222](https://github.com/chodeus/playlists-to-plex/issues/222)) ([@renovate](https://github.com/renovate)[bot]) ([e54df0b](https://github.com/chodeus/playlists-to-plex/commit/e54df0b2b114ecb62b0e1fdc764a2af3504d6d9c))
* **deps:** update app dependencies ([#225](https://github.com/chodeus/playlists-to-plex/issues/225)) ([@renovate](https://github.com/renovate)[bot]) ([3da86c0](https://github.com/chodeus/playlists-to-plex/commit/3da86c010658eb17641e75f7962bd911840b4d6d))

## [2.3.0](https://github.com/chodeus/playlists-to-plex/compare/v2.2.0...v2.3.0) (2027-01-01)


### Features

* **lidarr:** look for a playlist's song on another release when its album cannot bring it ([#219](https://github.com/chodeus/playlists-to-plex/issues/219)) ([@chodeus](https://github.com/chodeus)) ([ff0dc7d](https://github.com/chodeus/playlists-to-plex/commit/ff0dc7d6f6cbb14a597fb913c17d6ef35fd4f65b))


### Bug Fixes

* **lidarr:** remixes and same-titled singles are matched to the right album ([#217](https://github.com/chodeus/playlists-to-plex/issues/217)) ([@chodeus](https://github.com/chodeus)) ([d4ce820](https://github.com/chodeus/playlists-to-plex/commit/d4ce820f7756caf9243361ebe6529ca9ba52d04b))
* **lidarr:** replace a wrong album match when it is looked up again ([#220](https://github.com/chodeus/playlists-to-plex/issues/220)) ([@chodeus](https://github.com/chodeus)) ([7d748e2](https://github.com/chodeus/playlists-to-plex/commit/7d748e20afb6257faf0da56520f1c860cbc3f413))

## [2.2.0](https://github.com/chodeus/playlists-to-plex/compare/v2.1.0...v2.2.0) (2026-12-30)


### Features

* **sync:** a complete playlist can sync monthly ([#211](https://github.com/chodeus/playlists-to-plex/issues/211)) ([@jasonpatrickellykrause](https://github.com/jasonpatrickellykrause)) ([425ed5e](https://github.com/chodeus/playlists-to-plex/commit/425ed5ef4ef311775d942a3fba901645a38c0dcd))


### Bug Fixes

* **lidarr:** an album that Spotify calls "OST" matches the soundtrack of that name ([#214](https://github.com/chodeus/playlists-to-plex/issues/214)) ([@chodeus](https://github.com/chodeus)) ([d635955](https://github.com/chodeus/playlists-to-plex/commit/d635955fb80cb5f2f4f19063f443697cb1c1b52e))
* **lidarr:** an edition with its own name is matched to its own album ([#216](https://github.com/chodeus/playlists-to-plex/issues/216)) ([@chodeus](https://github.com/chodeus)) ([1cddfe3](https://github.com/chodeus/playlists-to-plex/commit/1cddfe3f6e806dd46cf8caef6151a3b2d664e162))
* **lidarr:** count MusicBrainz outage waits in a row, not once per run ([#206](https://github.com/chodeus/playlists-to-plex/issues/206)) ([@jasonpatrickellykrause](https://github.com/jasonpatrickellykrause)) ([d2d62ee](https://github.com/chodeus/playlists-to-plex/commit/d2d62eef77b0bb47dd5a19d482ae7bf7f542669b))
* **lidarr:** one dropped Spotify request no longer skips the barcode check of the next albums ([#213](https://github.com/chodeus/playlists-to-plex/issues/213)) ([@chodeus](https://github.com/chodeus)) ([33b8ddc](https://github.com/chodeus/playlists-to-plex/commit/33b8ddcef8ded6d77fa7d27a69f43d75a4dfc7b9))
* **lidarr:** the Lidarr sync keeps asking a busy MusicBrainz for up to a minute ([#207](https://github.com/chodeus/playlists-to-plex/issues/207)) ([@chodeus](https://github.com/chodeus)) ([ceb06ad](https://github.com/chodeus/playlists-to-plex/commit/ceb06addd087b94e01f960ee3a338c0a6009ca50))
* **matching:** a title with an apostrophe or a hyphen matches the same name in brackets ([#212](https://github.com/chodeus/playlists-to-plex/issues/212)) ([@chodeus](https://github.com/chodeus)) ([ad8c42b](https://github.com/chodeus/playlists-to-plex/commit/ad8c42be13504b24af7674b4650fa1c13e9e4aaf))
* **sync:** show the monthly interval, and sync a changed or failed complete playlist sooner ([#215](https://github.com/chodeus/playlists-to-plex/issues/215)) ([@chodeus](https://github.com/chodeus)) ([a95cf69](https://github.com/chodeus/playlists-to-plex/commit/a95cf69faeb36d4f98ddd472a4305cf2df9bf213))

## [2.1.0](https://github.com/chodeus/playlists-to-plex/compare/v2.0.0...v2.1.0) (2026-12-28)


### Features

* **lidarr:** find an album's exact edition by its barcode, and pin Apple Music's too ([#193](https://github.com/chodeus/playlists-to-plex/issues/193)) ([00a3059](https://github.com/chodeus/playlists-to-plex/commit/00a30590a2d93d9f8ec27992fa228d7587825d43))
* **lidarr:** sync a playlist minutes after Lidarr imports a song it misses ([#195](https://github.com/chodeus/playlists-to-plex/issues/195)) ([c3fea2b](https://github.com/chodeus/playlists-to-plex/commit/c3fea2b8bfe9b1111efe053c6cc8856a24ad3c27))
* **spotify:** show when Spotify ends an account's sign-in, and offer to connect again ([#196](https://github.com/chodeus/playlists-to-plex/issues/196)) ([8e474d8](https://github.com/chodeus/playlists-to-plex/commit/8e474d8122087f07dbc02344f01617be56406b0a))
* **sync:** a nightly sync that a restart cuts off runs again five minutes later ([#197](https://github.com/chodeus/playlists-to-plex/issues/197)) ([1deaed7](https://github.com/chodeus/playlists-to-plex/commit/1deaed7b241cb9050817c62e0ebc4bcab60b3798))
* **sync:** sync a playlist once a missing song has arrived in Plex, or on its own from its menu ([#194](https://github.com/chodeus/playlists-to-plex/issues/194)) ([dd0e89a](https://github.com/chodeus/playlists-to-plex/commit/dd0e89af77edd2f45eb63e763c295bfa696d8175))


### Dependencies

* **deps:** update dependency sass to v2 ([#186](https://github.com/chodeus/playlists-to-plex/issues/186)) ([a0570ac](https://github.com/chodeus/playlists-to-plex/commit/a0570ac41f4d3472fa8c2fde7fc7aec806ac956f))


### Bug Fixes

* **sync:** two jobs that write the run logs at the same moment no longer drop each other's result ([#198](https://github.com/chodeus/playlists-to-plex/issues/198)) ([f4c87f3](https://github.com/chodeus/playlists-to-plex/commit/f4c87f30515e030d5b8a1a77689b1d7fd77d23d2))

## 2.0.0 (2026-12-26)


### Features

* add box on the playlists page, and long Apple Music playlists sync their listed tracks ([#149](https://github.com/chodeus/playlists-to-plex/issues/149)) ([a85a077](https://github.com/chodeus/playlists-to-plex/commit/a85a0770989c7139c8182cbe81e5b7df6e18e8a6))
* import and export of the matching settings in the new settings frame ([#160](https://github.com/chodeus/playlists-to-plex/issues/160)) ([984445f](https://github.com/chodeus/playlists-to-plex/commit/984445f980d2beba5917c7bb240df8cef35d7053))
* Lidarr and SLSKD settings pages, with the profiles by name and checked fields ([#158](https://github.com/chodeus/playlists-to-plex/issues/158)) ([d881002](https://github.com/chodeus/playlists-to-plex/commit/d8810022e4adcd9350e4f6c9d372d1164b133350))
* match filters, text processing and search approaches in the new settings frame ([#161](https://github.com/chodeus/playlists-to-plex/issues/161)) ([b1514b3](https://github.com/chodeus/playlists-to-plex/commit/b1514b366e91d60dfcc1dbd9cedb6e34a082c126))
* move the image, the guide and the links to the name playlists-to-plex ([#187](https://github.com/chodeus/playlists-to-plex/issues/187)) ([8c5c9d5](https://github.com/chodeus/playlists-to-plex/commit/8c5c9d5a60d1364721f169c5719ad1448455cc36))
* one playlist's page, with picks that later syncs keep ([#164](https://github.com/chodeus/playlists-to-plex/issues/164)) ([b0c8969](https://github.com/chodeus/playlists-to-plex/commit/b0c8969412d270b52f2a2a93e658cf5f79cf3697))
* one settings window for playlists and albums, and a change to several keeps what differs ([#150](https://github.com/chodeus/playlists-to-plex/issues/150)) ([1871b44](https://github.com/chodeus/playlists-to-plex/commit/1871b44f0222af31129b37ccd5a09e835106793e))
* playlist cards with source filter, last sync and menu ([#151](https://github.com/chodeus/playlists-to-plex/issues/151)) ([6f42b38](https://github.com/chodeus/playlists-to-plex/commit/6f42b384d4dbc1ed27f0f60297eb2d080eab1f96))
* ready-made Standard and Strict match filters ([#175](https://github.com/chodeus/playlists-to-plex/issues/175)) ([069e0b7](https://github.com/chodeus/playlists-to-plex/commit/069e0b74ec80169a5b76733749f25fe768dd0ed5))
* rename the app to Playlists to Plex, with a new logo ([#146](https://github.com/chodeus/playlists-to-plex/issues/146)) ([d95b1b5](https://github.com/chodeus/playlists-to-plex/commit/d95b1b578f9b147cc3ca983e926d3c1d7195c361))
* settings pages with a list beside them, and one form to pick the Plex server ([#157](https://github.com/chodeus/playlists-to-plex/issues/157)) ([fddf57f](https://github.com/chodeus/playlists-to-plex/commit/fddf57fc51a9a362a607e300938125ee371d84d0))
* show how many songs each sync found, and a tuning guide ([#179](https://github.com/chodeus/playlists-to-plex/issues/179)) ([93750a6](https://github.com/chodeus/playlists-to-plex/commit/93750a637eb89d22103a287f0fa68a86528122f7))
* **sync:** Discord is told about a new sync problem after each nightly run ([#172](https://github.com/chodeus/playlists-to-plex/issues/172)) ([2011b68](https://github.com/chodeus/playlists-to-plex/commit/2011b68f8738e77993cc98808aced79017cfba18))
* tell installs on the old image address to move ([#189](https://github.com/chodeus/playlists-to-plex/issues/189)) ([c38bb09](https://github.com/chodeus/playlists-to-plex/commit/c38bb099d86a5c5ecc163cd2ffad7f0c50e88465))
* test one song in the new settings frame, and search errors named as errors ([#159](https://github.com/chodeus/playlists-to-plex/issues/159)) ([401cc61](https://github.com/chodeus/playlists-to-plex/commit/401cc617c95ccd65cab14d44d616149cde966285))
* the missing songs window: every song's own result, and Tidal links that can be stopped ([#167](https://github.com/chodeus/playlists-to-plex/issues/167)) ([206a8e2](https://github.com/chodeus/playlists-to-plex/commit/206a8e286a93d6ec751928732764798da583f970))
* top bar, Sync now, and new addresses for Sources, Sync and Settings ([#147](https://github.com/chodeus/playlists-to-plex/issues/147)) ([b2e66e3](https://github.com/chodeus/playlists-to-plex/commit/b2e66e354a1f45adc78aa004a24ecd17fd1e3ced))
* **web:** find a song by hand, and Lidarr and SLSKD sends that say what happened ([#166](https://github.com/chodeus/playlists-to-plex/issues/166)) ([5f8e723](https://github.com/chodeus/playlists-to-plex/commit/5f8e7236f54b26befa611d701f377d56fc2a86a2))
* **web:** Notifications in Settings: the Discord webhook, a test, and a guide ([#173](https://github.com/chodeus/playlists-to-plex/issues/173)) ([966548a](https://github.com/chodeus/playlists-to-plex/commit/966548a8557ecb482b34816317a7767bd3193171))
* **web:** one look for errors, a failed Spotify sign-in says why, and new pictures in the guides ([#168](https://github.com/chodeus/playlists-to-plex/issues/168)) ([324e40c](https://github.com/chodeus/playlists-to-plex/commit/324e40c761b6d6451e75142e37ada434776b353b))
* **web:** rework the Logs page ([#156](https://github.com/chodeus/playlists-to-plex/issues/156)) ([02a312b](https://github.com/chodeus/playlists-to-plex/commit/02a312b442a2ab54969a8fce51362a72ce5a8d8b))
* **web:** rework the Not in MusicBrainz page ([#155](https://github.com/chodeus/playlists-to-plex/issues/155)) ([7ef5f50](https://github.com/chodeus/playlists-to-plex/commit/7ef5f503963f08ae469dfc4ba4969672d25ef5d8))
* **web:** rework the Sources page ([#153](https://github.com/chodeus/playlists-to-plex/issues/153)) ([755326a](https://github.com/chodeus/playlists-to-plex/commit/755326a371ccf3c22cff1d94f6f117f4e2cb44ca))
* **web:** rework the Sync page ([#154](https://github.com/chodeus/playlists-to-plex/issues/154)) ([78640a6](https://github.com/chodeus/playlists-to-plex/commit/78640a6d04117c540ad7ec7946c5a1b1a7e267b1))
* **web:** the header, messages and dialogs of the coming playlist page ([#163](https://github.com/chodeus/playlists-to-plex/issues/163)) ([eb840bf](https://github.com/chodeus/playlists-to-plex/commit/eb840bfb412712f0a61b368731ed0cc1adc70062))
* **web:** the song list of the coming playlist page ([#162](https://github.com/chodeus/playlists-to-plex/issues/162)) ([5058a7a](https://github.com/chodeus/playlists-to-plex/commit/5058a7a16858009ae0aad201cbf83515ae8b8ee8))


### Dependencies

* **deps:** update all non-major dependencies ([#182](https://github.com/chodeus/playlists-to-plex/issues/182)) ([922d13d](https://github.com/chodeus/playlists-to-plex/commit/922d13dc5c30e176fe70a27602cad5a4e6e964c3))
* **deps:** update all non-major dependencies ([#185](https://github.com/chodeus/playlists-to-plex/issues/185)) ([ce066e2](https://github.com/chodeus/playlists-to-plex/commit/ce066e286186f8bde4674d210f12f91124f002ef))


### Bug Fixes

* a dash or a guest in a title no longer hides a song ([#180](https://github.com/chodeus/playlists-to-plex/issues/180)) ([3124b01](https://github.com/chodeus/playlists-to-plex/commit/3124b0174c9a808ae212da59bdeeae4977a285e5))
* a failed Spotify album says why, each album of one name is sent to Lidarr, and the JSON pages work without internet ([#170](https://github.com/chodeus/playlists-to-plex/issues/170)) ([317fc04](https://github.com/chodeus/playlists-to-plex/commit/317fc04790c6813dda6f2ce1499164af045b9794))
* a playlist that Spotify no longer has says so ([#171](https://github.com/chodeus/playlists-to-plex/issues/171)) ([73864ae](https://github.com/chodeus/playlists-to-plex/commit/73864ae2f78bc2c3e24a6269405b1c83bdb2b72f))
* a playlist's missing albums stay on the Lidarr list when Spotify limits requests ([#174](https://github.com/chodeus/playlists-to-plex/issues/174)) ([709824f](https://github.com/chodeus/playlists-to-plex/commit/709824ff1a78d54229e439bb5f53a9cb072fb973))
* do not search or pin an album while Lidarr is still loading it ([#188](https://github.com/chodeus/playlists-to-plex/issues/188)) ([99f1874](https://github.com/chodeus/playlists-to-plex/commit/99f18744bb4c7c456daa0743bfabad0ac1753187))
* find songs on Tidal by their ISRC, length and version ([#176](https://github.com/chodeus/playlists-to-plex/issues/176)) ([32ddc7a](https://github.com/chodeus/playlists-to-plex/commit/32ddc7a263cd6df37279a57d6164ed1d3d9e9295))
* names in Japanese, Korean, Russian and other scripts are compared by their letters ([#169](https://github.com/chodeus/playlists-to-plex/issues/169)) ([374de0a](https://github.com/chodeus/playlists-to-plex/commit/374de0a5535c809e661011059b3ae82a29fc962b))
* reuse the Plex playlist of a removed item, and no zoom on phones ([#177](https://github.com/chodeus/playlists-to-plex/issues/177)) ([f0582ee](https://github.com/chodeus/playlists-to-plex/commit/f0582ee6da3acd4c19228afc05c2d283106a2281))
* say when a Spotify account did not sync ([#148](https://github.com/chodeus/playlists-to-plex/issues/148)) ([64be462](https://github.com/chodeus/playlists-to-plex/commit/64be462e2b26e9f4341cf5e8d787bdc1af3f36fe))
* search Tidal in the Netherlands no more when no country is set ([#178](https://github.com/chodeus/playlists-to-plex/issues/178)) ([89ddcfe](https://github.com/chodeus/playlists-to-plex/commit/89ddcfe7bb9f4e25c602019054e84b17ddacc7cf))
* select Spotify's release when many albums go to Lidarr at once ([#181](https://github.com/chodeus/playlists-to-plex/issues/181)) ([b82808a](https://github.com/chodeus/playlists-to-plex/commit/b82808a6e9b707fed3adc49702dead6f1cd40067))
* the saved Plex sign-in is encrypted, and only the app can read it ([#165](https://github.com/chodeus/playlists-to-plex/issues/165)) ([607f63f](https://github.com/chodeus/playlists-to-plex/commit/607f63fbb4cf6f4cb3959360a55f030c393f06f8))
* **web:** add a private playlist from a connected account ([#152](https://github.com/chodeus/playlists-to-plex/issues/152)) ([9bb21a4](https://github.com/chodeus/playlists-to-plex/commit/9bb21a42c61fb7f2dcb118eee2964a2ecab3e263))
