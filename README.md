<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo.svg"><img src="docs/readme/logo-on-light.svg" alt="Prisma Launcher" height="64"></picture></h1>

**English** · [Português (Brasil)](README.pt-BR.md)

A game launcher for Windows that brings together Steam, Epic Games, GOG, the Xbox app, recomps, emulators, and manually added games in a single library—built for both desktop (mouse and keyboard) and fullscreen TV mode (controller). It integrates deeply with **[Prisma](https://github.com/maliquem/Prisma)**, **which is essential to unlock the Launcher's full feature set** (in-game performance, HDR, shaders, equalizer, recording/replay, Google Drive save backups, and P2P file transfers).

**[Download the latest version](https://github.com/maliquem/Prisma-Launcher/releases/latest)** · **[Guide: every screen explained](docs/guide/GUIDE.md)** · **[Get Prisma (essential companion)](https://github.com/maliquem/Prisma)**

[![Buy Me a Coffee at ko-fi.com](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/maliquem)

![Library grid, with the recently played banner at the top](docs/readme/grade-en.png)

## Why Prisma is essential

Prisma Launcher works standalone to manage your unified library, emulators/ROMs, metadata, achievements, play sessions, captures, P2P Friends chat/voice, fullscreen TV mode, and core overlay + ad-blocking browser.

However, **[Prisma](https://github.com/maliquem/Prisma)** (a separate 13 MB Windows utility) **is essential if you want all of the Launcher's features**. Without Prisma installed and connected, every feature marked **`Requires Prisma`** below stays unavailable (the **PRISMA** game bar does not appear, Google Drive **Save backup** asks you to install Prisma, and **P2P Files** / overlay game controls stay hidden).

## Features

- **All stores & recomps in one library:** Steam, Epic Games, GOG, Xbox app, recomps (`recomp.json`, RecompLauncher, Quiver Launcher), and manually added `.exe` games or folder scans—including bought games you haven't installed yet (Epic/GOG account sign-in, Steam Web API key). Deduplicates the same game owned across multiple stores while combining play time and sessions. Grid & Detail views, recently played highlight band, multi-select, right-click menu, `/` & `Ctrl+F` search, `Ctrl+Shift+F` find-in-page, saved dynamic lists, frozen/manual collections, tags, hidden/ignored items, desktop shortcuts, companion `.exe` launchers, and per-game + global PowerShell scripts (`Before launch`, `After launch`, `After exit`).
- **Emulators & ROMs:** built-in profiles for RetroArch, DuckStation, PCSX2, Dolphin, and others, plus installed-emulator discovery and custom `.exe` emulators. Per-platform default emulators, auto-scanning ROM folders (`On launch`, `Once a day`, `Manual only`), `.m3u` multi-disc detection, and a start-disc picker.
- **Metadata, covers & Manual review:** pulls covers, backgrounds, logos, screenshots, genres, release dates, and descriptions from IGDB (your own Twitch/IGDB keys or an optional HTTPS proxy), SteamGridDB, Steam, GOG, and Xbox in the priority order you choose, with custom art overrides. Uncertain matches never guess—they queue into **Manual review** so you pick the right game.
- **Game page & PC/web integrations:** adaptive color palette from the cover, clear logo, stats, 30-day session chart, **How Long to Beat** campaign progress bars and automatic session-time logging, **Backloggd** status logging (`Playing`, `Played`, `Completed`, etc.), **PCGamingWiki** fixes/known issues + technical badges (`DirectX`/`Vulkan`/`OpenGL`, HDR, Ultrawide, Free FPS, Controller) + quick links to Config/Saves folders, and site link icons + GameFAQs search.
- **Achievements:** Steam, Epic, GOG, and **RetroAchievements** (file-hash + title matching for emulator ROMs/discs and recomps, live Hardcore/Softcore emulator status, and softcore marks). Includes a dedicated **Achievements** tab for Latest unlocked, Rarest, 100%/in-progress filters, and background refreshes.
- **Play sessions & analytics:** automatic play tracking, AFK idle detection (deduct from playtime or show separately), manual add/edit/delete sessions with notes, per-session timelines pinned with achievements and captures, streaks, personal records, weekly play-time goals, weekday/hour heatmaps, **Year in Review**, and CSV export.
- **Captures** *(Enhanced by [Prisma](https://github.com/maliquem/Prisma))*: indexes screenshots and videos from Steam, Windows Game Bar, **Prisma**, an extra custom folder, and official game art matched to your sessions without copying files. *With Prisma, Prisma captures are also filed into one folder per game (`Screenshots` / `Videos`).*
- **Friends (P2P Social):** direct encrypted PC-to-PC chat and groups (up to 8 members) with no account and no central message server. Game invites, rich presence ("playing now"), connection-route readout (`Direct`, `LAN`, VPN, or `Relay`), automatic VPN detection (ZeroTier, Tailscale, Radmin VPN, Hamachi, WireGuard, NetBird, OpenVPN, SoftEther), configurable custom relays or **ZeroTier / LAN-only mode (no public n0 servers)**, and **Voice calls** (up to 8 people, 0–200% per-friend volume, open mic or non-blocking global Push-to-Talk, echo cancellation + noise suppression, and in-game speaker HUD).
- **Fullscreen TV mode:** controller-first interface for the couch with Xbox, PlayStation, and Nintendo recognition and matching button glyphs, synthesized UI sounds, slide-out game menu, on-screen keyboard, **built-in controller web browser**, and optional auto-launch when a controller connects.
- **In-game Overlay** *(Core overlay standalone · Performance & media controls **Require Prisma**)*: blurred slide-in overlay (`Shift+Tab` or hold Guide/PS 1 s) over windowed/borderless games with session & AFK status, achievements, captures, Friends chat/voice, and a web browser powered by **uBlock Origin Lite** ad blocking. Also handles Steam overlay conflicts and Windows Game Bar toggling. **In-overlay recording, instant replay, FPS meter/limit, sound/equalizer, HDR/shaders, and Fullscreenizer require [Prisma](https://github.com/maliquem/Prisma).**
- **Prisma Bridge — Meter, HDR, Shaders, Sound & Streaming** (**`Requires Prisma`**): live controls synced across the game page, context menu, fullscreen TV mode, and in-game overlay:
  - **FPS Meter & Limiter:** compact or full performance HUD and automatic/manual FPS caps.
  - **HDR & Shaders:** Auto HDR (8/10-bit), NVIDIA RTX HDR, **Prisma HDR** launch injection, per-game shader presets, and live shader toggling (with anti-cheat notices).
  - **Sound & Equalizer:** per-game volume, fixed volume lock, **per-game equalizer**, and audio input/output routing.
  - **Controller profiles:** switch or create Prisma controller profiles per game.
  - **Replay & Recording:** background instant replay buffer and manual video capture.
  - **Screen share:** generate a share code/link for the whole screen or game window.
  - **Fullscreenizer & Optimize:** borderless fullscreen for windowed / DirectX 9 games (so the overlay works anywhere), heavy-app closing, and automatic Windows power plan tuning.
- **Google Drive Save Backup** (**`Requires Prisma`**): slot-based `.zip` save backups to your own Google Drive at session end, manual backup/restore with automatic pre-restore slots + Undo, pinned non-expiring slots, **Steam Cloud** coexistence (*Together with backup* or *Launcher only*), cross-PC conflict resolution before launch, and **17 emulators supported** (DuckStation, PCSX2, PPSSPP, Dolphin GameCube + Wii saves, Cemu, Ryujinx, Eden, Azahar, Snes9x, Mesen, Flycast, Xenia, RetroArch, melonDS, mGBA, bsnes, and simple64—including save states with emulator-version mismatch warnings).
- **P2P File Transfer** (**`Requires Prisma`**): direct file and folder sharing between Prisma-paired PCs (usable even with Launcher Social turned off), integrated into the Friends window, Prisma bar (**Share**), fullscreen TV mode, and in-game overlay.
- **System Tray, Themes & Packaging:** tray quick-launch menu (last 10 played games, up to 20 Favorites, detected store clients, Social status), System/Light/Dark themes with the Prisma 6-color gem palette (per-color taskbar/tray icon tinting) and custom themes, per-user NSIS installer (no admin required) or portable mode, signed auto-updates, Windows Credential Manager API key vault, sanitized bug reporter, and English / Brazilian Portuguese UI.

## Screens

![Game page, with the logo, the numbers and the Prisma bar](docs/readme/jogo-en.png)

![A game's achievements](docs/readme/conquistas-en.png)

![Saves tab, with each game's backup slots](docs/readme/saves-en.png)

![Fullscreen, for playing with a controller on the TV](docs/readme/tv-en.png)

![Friends window, with the list and a conversation](docs/readme/amigos-en.png)

The screens above use sample games and friends.

## Getting started

Download the installer from the [releases page](https://github.com/maliquem/Prisma-Launcher/releases/latest). The installer is not Windows code-signed yet, so SmartScreen may warn about an unknown publisher.

Install **[Prisma](https://github.com/maliquem/Prisma)** alongside the launcher if you want the full feature set (Save backup, P2P Files, HDR/shaders, equalizer, FPS meter, recording/replay, screen sharing, and Fullscreenizer).

On first launch, the welcome screen walks through 14 steps covering language, install mode, stores, emulators, Prisma, overlay, social, and fullscreen. Every choice matches Settings, and nothing heavy runs until you click **Go to the library**.

The [guide](docs/guide/GUIDE.md) explains every screen: what it does and what it doesn't.

## Report a bug

The bug button in the bottom bar opens a form. The launcher drafts a GitHub issue with the version, PC summary, and the tail of the log—stripping usernames, PC names, and file paths—and opens GitHub for you to review and submit.

## Credits

Data from [PCGamingWiki](https://www.pcgamingwiki.com) (CC BY-NC-SA 3.0 license), [IGDB](https://www.igdb.com), [SteamGridDB](https://www.steamgriddb.com), [How Long to Beat](https://howlongtobeat.com), [Backloggd](https://www.backloggd.com), and [RetroAchievements](https://retroachievements.org).

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You can use, change, and share Prisma Launcher for any noncommercial purpose. Selling it or using it commercially needs separate permission from the author.
