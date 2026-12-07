<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo.svg"><img src="docs/readme/logo-on-light.svg" alt="Prisma Launcher" height="64"></picture></h1>

**English** · [Português (Brasil)](README.pt-BR.md)

A Windows game launcher that brings together Steam, Epic Games, GOG, the Xbox app, recomps, emulators, and manually added games in one library—for desktop (mouse and keyboard) and fullscreen TV mode (controller). It pairs with **[Prisma](https://github.com/maliquem/Prisma)**, **which is essential to unlock all of the Launcher's features**.

**[Download the latest version](https://github.com/maliquem/Prisma-Launcher/releases/latest)** · **[Guide: every screen explained](docs/guide/GUIDE.md)** · **[Get Prisma (essential companion)](https://github.com/maliquem/Prisma)**

[![Buy Me a Coffee at ko-fi.com](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/maliquem)

![Library grid, with the recently played banner at the top](docs/readme/grade-en.png)

## Why Prisma is essential

Prisma Launcher works standalone to manage your library, emulators/ROMs, metadata, achievements, play sessions, captures, P2P Friends chat/voice, fullscreen TV mode, and core overlay with its ad-blocking browser.

However, **[Prisma](https://github.com/maliquem/Prisma)** (a separate Windows utility) **is essential to use the full feature set**. Without Prisma installed and connected, every capability marked **`Requires Prisma`** below stays unavailable (the **PRISMA** game bar and overlay tab are hidden, the overlay Home tab shows a Prisma notice instead of game controls, **Saves** prompts you to download Prisma, and **P2P Files** / Prisma game invites are disabled). You can download Prisma directly inside the Launcher's welcome screen or Saves tab, verified with ECDSA P-256 and SHA-256 before running.

## Features

- **All stores & recomps in one library:** Steam, Epic Games, GOG, Xbox app, recomps (`recomp.json`, RecompLauncher, Quiver Launcher), and manually added `.exe` games or folder scans—including bought, uninstalled games (Epic/GOG sign-in, Steam Web API key). Deduplicates the same game across stores while summing play time and sessions. Grid & Detail views, recently played highlight strip, multi-select, right-click menu, `/` & `Ctrl+F` search, `Ctrl+Shift+F` find-in-page, dynamic saved lists, frozen collections, tags, hidden/ignored items, desktop shortcuts, companion `.exe` apps, and per-game + global PowerShell scripts (`Before launch`, `After launch`, `After exit`).
- **Emulators & ROMs:** built-in profiles (RetroArch, DuckStation, PCSX2, Dolphin, and others), auto-detection of installed emulators, custom `.exe` support, per-platform defaults, auto-scanning ROM folders (`On launch`, `Once a day`, `Manual only`), `.m3u` multi-disc detection, and a start-disc selector.
- **Metadata, covers & Manual review:** pulls art and details from IGDB (own Twitch/IGDB keys or optional HTTPS proxy), SteamGridDB, Steam, GOG, and Xbox in your priority order, plus custom art overrides. Uncertain matches queue into **Manual review** instead of guessing.
- **Game page & web integrations:** adaptive cover palette, logo, stats, 30-day session chart, **How Long to Beat** bars and session-time syncing, **Backloggd** status logging (`Playing`, `Played`, `Completed`, etc.), **PCGamingWiki** fixes/issues + tech flags (`DirectX`/`Vulkan`/`OpenGL`, HDR, Ultrawide, Free FPS, Controller) + Config/Saves folder links, site link tiles, and GameFAQs search.
- **Achievements:** Steam, Epic, GOG, and **RetroAchievements** (file-hash + title matching for emulator ROMs/discs and recomps, live Hardcore/Softcore emulator status, and softcore marks). The **Achievements** tab shows collection totals, `All / 100% / In progress / None` game filters, per-game rarest highlight, item sorting/filtering (`All`, `Unlocked`, `Locked`, `Rare`), and background refreshes.
- **Play sessions & analytics:** automatic play tracking, AFK idle detection (deduct or show separately), manual add/edit/delete sessions with notes, session timelines with achievement & capture pins, streaks, records, weekly goals, weekday/hour heatmaps, **Year in Review**, and CSV export.
- **Captures** *(Enhanced by [Prisma](https://github.com/maliquem/Prisma))*: matches screenshots and videos from Steam, Windows Game Bar, **Prisma**, an extra custom folder, and official game art to sessions without copying files. *When connected to Prisma, `Prisma_*` captures are automatically filed into per-game folders using the active language (`Screenshots` / `Videos` or `Fotos` / `Vídeos`).*
- **Friends (P2P Social):** direct encrypted PC-to-PC chat and groups (up to 8 members) with no account or message server. Rich presence, connection-route labels (`Direct`, `LAN`, VPN, or `Relay`), automatic VPN detection (ZeroTier, Tailscale, Radmin VPN, Hamachi, WireGuard, NetBird, OpenVPN, SoftEther), custom relays or **ZeroTier / LAN-only mode (no public n0 servers)**, and **Voice calls** (up to 8 people, 0–200% per-friend volume, open mic or non-blocking global Push-to-Talk, echo cancellation + noise suppression, and in-game speaker HUD). **Prisma game/screen-share invites in chat** **`Require Prisma`**.
- **Fullscreen TV mode:** controller-first couch UI (also usable with mouse and keyboard, or started via `--fullscreen`) with Xbox, PlayStation, and Nintendo recognition—including native DualShock 4 / DualSense HID Bluetooth support—matching button glyphs, synthesized UI sounds, slide-out game menu, on-screen keyboard, dedicated **Achievements, Sessions, Saves, Captures, Friends, and P2P Files** views, **built-in controller web browser**, and optional auto-open on controller connect.
- **In-game Overlay** *(Core overlay standalone · Extra game controls **`Require Prisma`**)*: blurred slide-in overlay (`Shift+Tab` or hold Guide/PS 1 s) over windowed/borderless games with session & AFK status, achievements, captures, Friends chat/voice, and a web browser with **uBlock Origin Lite** ad blocking. Manages Steam overlay conflicts and Windows Game Bar toggling. **In-overlay recording, instant replay, FPS meter/limit, sound/equalizer, HDR/shaders, Fullscreenizer, Optimize/power plan, controller profiles/mapping/ViGEm/keyboard, screen-share invites, and P2P Files all `Require Prisma`.**
- **Prisma Bridge — Meter, HDR, Shaders, Sound & Controllers** (**`Requires Prisma`**): live controls synced across the game page, right-click menu, fullscreen TV mode, and overlay, plus live controller HUD (battery, USB/BT link, polling Hz):
  - **FPS Meter & Limiter:** compact or full HUD and automatic/manual FPS cap.
  - **HDR & Shaders:** Auto HDR (8/10-bit), NVIDIA RTX HDR, **Prisma HDR** launch injection, per-game shader presets, and live shader toggles (with anti-cheat notices).
  - **Sound & Equalizer:** per-game volume lock, **per-game equalizer**, and audio input/output routing.
  - **Controllers:** per-game controller profiles (`Base` default on TV), mouse/keyboard mapping, Xbox bridge (ViGEm), and Prisma's virtual keyboard.
  - **Replay, Recording & Screen share:** instant replay buffer, video recording, and whole-screen or game-only share invites.
  - **Fullscreenizer & Optimize:** borderless fullscreen for windowed / DirectX 9 games (allowing the overlay to attach), heavy-app closing, and automatic Windows power plan tuning.
- **Google Drive Save Backup** (**`Requires Prisma`**): dedicated **Saves** tab on desktop and TV (opening Prisma automatically in the background when needed) for `.zip` slot backups to your Google Drive at session end, manual backup/restore with *Before restore* safety slots + Undo, pinned non-expiring slots, **Steam Cloud** coexistence, cross-PC conflict prompts before launch, and **17 supported emulators** including RetroArch, DuckStation, PCSX2, PPSSPP, Dolphin (GameCube + Wii saves), Cemu, Ryujinx, and others (plus save states with version-mismatch warnings—see [the Saves guide](docs/guide/GUIDE.md#save-backup-needs-prisma)).
- **P2P File Transfer** (**`Requires Prisma`**): direct file and folder sharing between Prisma-paired PCs (works even with Launcher Social off), integrated into Friends, Prisma bar (**Share**), TV mode, and overlay.
- **Tray, Themes & Packaging:** tray menu (10 recent games, up to 20 Favorites, detected store clients, Social status), System/Light/Dark themes with the Prisma 6-color gem palette (per-color taskbar/tray icon), custom 3-color themes, neutral tone, auto contrast adjustment, and bar tinting, `--minimized` / hide-to-tray while playing, `prisma-launcher://` deep links, per-user NSIS installer or portable mode, signed auto-updates, Windows Credential Manager key vault, automatic `library.db.copia` backup, sanitized bug reporter, and English / Brazilian Portuguese UI.

## Screens

![Game page, with the logo, the numbers and the Prisma bar](docs/readme/jogo-en.png)

![A game's achievements](docs/readme/conquistas-en.png)

![Saves tab, with each game's backup slots](docs/readme/saves-en.png)

![Fullscreen, for playing with a controller on the TV](docs/readme/tv-en.png)

![Friends window, with the list and a conversation](docs/readme/amigos-en.png)

The screens above use sample games and friends.

## Getting started

Download the installer from the [releases page](https://github.com/maliquem/Prisma-Launcher/releases/latest). The installer is not Windows code-signed yet, so SmartScreen may warn about an unknown publisher.

On first launch, the welcome screen walks through 14 steps—including verified download and connection of **[Prisma](https://github.com/maliquem/Prisma)** (signature and SHA-256 checked) so every **`Requires Prisma`** feature in the list above is ready to use. Nothing heavy runs until you click **Go to the library**.

The [guide](docs/guide/GUIDE.md) explains every screen: what it does and what it doesn't.

## Report a bug

The bug button in the bottom bar opens a form. The launcher drafts a GitHub issue with the version, PC summary, and log tail—stripping usernames, PC names, and file paths—and opens GitHub for you to review and submit.

## Credits

Data from [PCGamingWiki](https://www.pcgamingwiki.com) (CC BY-NC-SA 3.0 license), [IGDB](https://www.igdb.com), [SteamGridDB](https://www.steamgriddb.com), [How Long to Beat](https://howlongtobeat.com), [Backloggd](https://www.backloggd.com), and [RetroAchievements](https://retroachievements.org).

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You can use, change, and share Prisma Launcher for any noncommercial purpose. Selling it or using it commercially needs separate permission from the author.
