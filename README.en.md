<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo.svg"><img src="docs/readme/logo-on-light.svg" alt="Prisma Launcher" height="64"></picture></h1>

[Português (Brasil)](README.md) · **English**

A game launcher for Windows that brings together, in one place, your games from Steam, Epic Games, GOG and the Xbox app, recomps, emulators and the games you add by hand. It works in a window, with mouse and keyboard, and in fullscreen, with a controller, from the couch. It also talks to [Prisma](https://github.com/maliquem/Prisma), the app that sits over your game.

**[Download the latest version](https://github.com/maliquem/Prisma-Launcher/releases/latest)** · **[Guide: every screen explained](docs/guide/GUIDE.md)**

[![Buy Me a Coffee at ko-fi.com](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/maliquem)

![Library grid, with the recently played banner at the top](docs/readme/grade-en.png)

## Features

- **Every store in one library:** Steam, Epic, GOG, the Xbox app and recomps come in by themselves, including games you bought and haven't installed (Epic and GOG after you sign in, Steam with the Web API key). The same game in two stores becomes a single entry, with the time added up. Search, filters, tags, saved lists and collections.
- **Emulators and ROMs:** ready-made profiles for RetroArch, DuckStation, PCSX2, Dolphin and others, ROM folders that scan themselves, a default emulator per platform and multi-disc games in a single entry.
- **Covers and text:** covers, backgrounds, logos and descriptions from IGDB, SteamGridDB, Steam and GOG, in the source order you choose. When the search isn't sure which game it is, it doesn't guess: it asks you in Manual review.
- **Game page:** logo, details, last session, stats, the How Long to Beat length, the game's links and, for PC games, the fixes and issues from PCGamingWiki. Mark the game's status on Backloggd, if you want.
- **Achievements:** from Steam, Epic, GOG and RetroAchievements (emulators and recomps, with hardcore and softcore). One tab brings together the latest unlocked, the rarest and each game's progress.
- **Play sessions:** every time you play a game opened by the launcher is logged, with a chart of the last 30 days, away time (AFK) taken off, a yearly recap and CSV export.
- **Captures:** photos and videos from Steam, the Windows Game Bar and Prisma show up under the right game, matched by your sessions, without copying any file.
- **Friends:** direct PC-to-PC chat, encrypted, with no account and no server keeping anything. Groups, voice (with noise/echo filtering and global push-to-talk), invites to play, what each friend is playing and a LAN/VPN mode without relying on a public relay.
- **Fullscreen with a controller:** a mode for the TV, with Xbox, PlayStation and Nintendo controllers recognized, the button icons of each one and interface sounds. If you want, it opens by itself when a controller connects.
- **Overlay:** over your game, with the session, achievements, captures, friends, Prisma options and a browser that blocks ads.
- **Prisma bridge:** on the game page, the FPS meter, HDR (Auto HDR, RTX HDR and Prisma HDR), shaders, sound and per-game equalizer, the controller profile, replay, recording, a screen-share invite, P2P file transfer, Fullscreenizer and the power plan.
- **Save backup:** Prisma keeps each game's saves in your Google Drive, in slots. Restore, pin a slot, sync before the game opens and back up the saves of 17 emulators too (and save states, where the emulator has them). Works alongside Steam Cloud.
- **Themes:** light or dark, with the Prisma palette (the six-color gem), one of its six colors or your own. The game page can take the colors of the cover.
- **Installed or portable:** the installer is per user and doesn't ask for administrator; portable mode keeps everything in one folder. The launcher updates itself without touching your data. In English and Portuguese.

## Screens

![Game page, with the logo, the numbers and the Prisma bar](docs/readme/jogo-en.png)

![A game's achievements](docs/readme/conquistas-en.png)

![Saves tab, with each game's backup slots](docs/readme/saves-en.png)

![Fullscreen, for playing with a controller on the TV](docs/readme/tv-en.png)

![Friends window, with the list and a conversation](docs/readme/amigos-en.png)

The screens above use sample games and friends.

## Getting started

Download the installer from the [releases page](https://github.com/maliquem/Prisma-Launcher/releases/latest). The installer is not code-signed yet, so Windows may warn about an unknown publisher.

The first time, the welcome screen goes through 14 steps covering the language, installation, stores, emulators, Prisma, the overlay, social and fullscreen. Each choice is the same as in Settings, and nothing heavy runs until you click **Go to the library**.

The [guide](docs/guide/GUIDE.md) explains every screen: what it does and what it doesn't.

## Report a bug

The bug button, on the bottom bar, opens a form. The launcher writes the issue with the version, PC details and the end of the log, with no user name, PC name or file paths, and opens the GitHub page for you to check and send.

## Credits

Data from [PCGamingWiki](https://www.pcgamingwiki.com) (CC BY-NC-SA 3.0 license), [IGDB](https://www.igdb.com), [SteamGridDB](https://www.steamgriddb.com), [How Long to Beat](https://howlongtobeat.com), [Backloggd](https://www.backloggd.com) and [RetroAchievements](https://retroachievements.org).

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You can use, change and share Prisma Launcher for any noncommercial purpose. Selling it or using it commercially needs separate permission from the author.
