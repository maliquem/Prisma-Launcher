# Prisma Launcher guide

[Português](GUIA.md)

Prisma Launcher is a Windows program. It gathers your games from Steam, Epic Games, GOG, the Xbox app, your installed recomps, and the games you add by hand, all in one place. It also talks to Prisma, the app that runs on top of the game.

This guide explains each screen: what it does and what it does not do. The launcher is available in Portuguese (Brazil) and English.

## Install and update

The installer is per user. It does not ask for administrator permission. It installs the launcher inside your account, in the `Programs` folder inside `%LOCALAPPDATA%`. The installer appears in English or Portuguese, depending on your Windows language.

The installer does not have a publisher signature yet. So Windows may show an unknown publisher warning. Only continue if you downloaded the installer from the project's official page.

### Updates

When it opens, the launcher looks for a new version. It checks at most once a day. If it finds one, it shows what changed and offers **Update now** or **Not now**. When you update, the launcher downloads the new version, installs it, and reopens by itself. If the launcher is hidden in the tray, it keeps the question and shows it when the window appears.

- To turn off the daily check, use **Check for updates automatically** in Settings > General. You can also turn it off on the welcome screen.
- To check right away, use **Check now** in Settings > General.
- Updating does not change your data. Your library, images, achievements, and keys stay as they were.

### Uninstall

Uninstalling the launcher does not delete your data. The library, images, logs, and keys stay saved. To delete everything, see [Where the data is kept](#where-the-data-is-kept).

### Portable or installed

In Settings > General > **Installation and data**, **Mode** chooses where the launcher keeps everything:

- **Installed** (default): the data is kept in Windows AppData, as in [Where the data is kept](#where-the-data-is-kept). If the launcher is loose in a folder (downloaded without the installer), choosing **Installed** copies it to `%LOCALAPPDATA%\Programs\Prisma Launcher`, creates the shortcuts you tick (**Start menu** and **Desktop**) and adds it to Windows **Installed apps**, where it uninstalls without deleting your data.
- **Portable**: everything (library, settings, media, caches and logs) goes to the `data` folder next to the launcher, to carry on a USB drive. The launcher knows it is portable from the `portable` file next to it.

**Apply and restart** asks first, closes the launcher and opens it again in the new mode. The files are copied, checked and only then deleted from the old folder. If something fails halfway (full drive, folder without permission), nothing is deleted: the launcher opens with the data where it was, warns in **Installation and data** and tries again next time it opens.

**Media folder** chooses where the downloaded covers, backgrounds, logos and icons are kept: **AppData** (default when installed), **Launcher folder** (`data\media`, default when portable) or **Other folder**. Before moving, the screen shows how much the media takes, how many games have media, the average per game and the free space on the target drive; if it goes to another drive and won't fit, **Move and restart** is blocked. **Other folder** must be empty or not exist yet. When the launcher was installed with the installer, **Launcher folder** is not offered, because it would fall inside the data folder. The change follows the same rules: copy, check, delete the old one and restart.

## Welcome screen

The welcome screen opens the first time you start the launcher, in place of the library. It only opens in window mode, not in full screen. On the left is a rail with the 14 steps, in four groups, and the count **Step N of 14**. Click any step on the rail to go to it. Steps you have already seen get a check mark.

- **Back** goes back one step. **Continue** goes forward. **Skip** leaves the step as it is and moves on.
- **Skip all** goes straight to the summary.
- **Guide** opens this guide.
- Each choice takes effect right away and is the same option as in Settings.
- Nothing heavy runs before the end. The search for games in the stores and ROMs, the metadata, and the achievements only start when you click **Go to library**, and they run in the background.
- If you close the screen in the middle, it comes back on the same step the next time you open it.
- To open the welcome screen again, use window mode: Settings > General > **Open the welcome screen**.

### Start

- **1 Language**: choose the launcher's language.
- **2 Installation**: choose between installing the launcher on Windows or using portable mode. Switching copies the data, reopens the launcher, and comes back to this step.
- **3 Folders**: choose where the game media goes (Windows AppData, the launcher folder, or another folder) and the captures folder.
- **4 Prisma**: shows whether Prisma is installed and what it does. If it is not, you can download and open it here: the launcher downloads the latest official installer from GitHub, checks its ECDSA digital signature and SHA-256 hash, and only then opens the file. If verification fails, nothing is opened.

### Library

- **5 Stores**: looks for Steam, Epic, GOG, and the Xbox app found on this PC. To sign in to Epic and GOG, type your password in the store's own window, as in Settings. Each store asks **All games on the account** or **Installed only**; pick before signing in if you only want installed games. From the Xbox app come the games installed for your Windows account, with no sign-in. You can also add standalone games.
- **6 Emulators**: shows the emulators found on this PC; **Add** puts one of them in the list. Choose the ROM folders and the default emulator for each platform, or add another emulator from its .exe file.
- **7 Metadata**: downloads data for all games or only for installed games. API keys are optional.
- **8 Services**: How Long to Beat and Backloggd are optional. PCGamingWiki needs no key.

### Features

- **9 Overlay**: makes the launcher overlay the default. It turns off the store overlays where it can: Steam on its own, and the others with step-by-step instructions. You can also turn off the Windows Game Bar here, and this step shows the keyboard shortcut.
- **10 Social**: on or off. Turning it on asks for a name. The step explains how it works: a direct, encrypted chat from PC to PC; direct connection and VPN first, relay last. When it is on, it also shows the connection networks and the relay.
- **11 Fullscreen and controller**: start in full screen, open full screen when a controller connects, interface sounds, and the button style.
- **12 Behavior**: start with Windows, check for updates, block ads in the overlay browser, and what to do when you close the window.

### Finish

- **13 Achievements**: just a notice. Achievements arrive on their own after the games search.
- **14 All set**: shows each choice in one line, with **Change**, which goes back to that step. The **Go to library** button closes the screen and starts the searches.

## Library

The library is the main screen. It shows all your games, with the filters and order you choose. The top bar has the tabs Library, Recent, Favorites, Achievements, and Friends.

### The top bar and the window

The top bar is also the window's title bar: the **Minimize**, **Maximize** (or **Restore down**), and **Close** buttons sit in the right corner. To move the window, drag the empty space in the bar; double-click it to maximize or restore. Dragging the window to the edge of the screen snaps it, like any Windows window, and the edges still resize it. When another window is in front, the logo and the buttons dim.

When the window is narrow, the bar adjusts to fit: below 1520 pixels wide the search gets smaller and the logo shows only its symbol; below 1280 pixels the tabs show only their icons. Hover over an icon to see its name.

Notices in the corner of the screen go away on their own: regular ones after 5 seconds, errors and the ones with a button (like **Undo**) after 10. With the mouse over it, the notice waits. The same notice repeated does not stack: the one already on screen starts counting again.

The Friends window has a thin strip at the top with the same three buttons. Closing it there only hides the window; your friends stay connected. If the connection to the Social network drops, a top banner appears with a **Try now** button.

Each friend or group member shows their connection route (**Via**: **Direct**, **LAN**, the VPN name, or **Relay**). In a conversation with a friend, **More options** (the three dots, top corner) has **Direct addresses (IP)** (to add `IP:port` entries on LAN or VPN without a relay), **Remove friend**, and **Block**. Groups hold **up to 8 members** total (the creator plus up to 7 friends): **Members (N)** lists everyone, marks the **Owner** and each member's **Via** route, and only the **Owner** can **Invite** more friends or **Remove** members (with confirmation). In a group conversation, **More options** has **Leave group** (also with confirmation). Removing keeps the conversation; to reconnect, either of you sends a new request. Someone you block can no longer send you messages or friend requests.

### The bottom bar and the metadata queue

In the bottom bar, the **Metadata 312/2,299** counter shows how many games already had their metadata fetched. Click it to open the queue: **Previous** (the last 5, with the result of each: **Fetched**, **No data**, **Needs confirming** or **Error**), **Now** (the game being fetched) and **Next** (the following 5, with a count of how many are still waiting). Each game shows its name and a small cover. With the queue idle, the list says **Nothing in the queue.** If the queue fails to load, the panel says so and offers **Try again**. Esc or a click outside closes the panel. When games are waiting for your answer, the panel shows a **Review N games** button at the top, which opens [Manual review](#manual-review).

At the right end of the bottom bar there are two icon buttons (hidden in full screen). The **bug** one (**Report a bug**) opens a form: pick **Where the problem was**, say **what happened** (required), the **steps to repeat it** (optional) and, if you have a photo, tick the box as a reminder to paste it on the page. **Open on GitHub** opens the new-issue page in your browser, already written, with the version, PC details and the end of the launcher log, without your user name, PC name or file paths. Nothing is sent until you confirm there, and the GitHub page is public. If the text is too big for the address, it is cut and the whole report goes to the clipboard so you can paste it on the page (Ctrl+V). The **cup** one (**Support on Ko-fi**) opens the author's Ko-fi page.

The launcher always opens in the middle of the screen.

### Manual review

When the search isn't sure which game it is, it doesn't guess: the game goes to **Manual review**. It holds the games that **need confirming**, the ones left with **no metadata**, and the ones added while **Download metadata when games are added** is off (Settings › Integrations › Metadata). The **Manual review** filter (in **Filters** and **More filters**) shows only them.

- A result with the same name and the same platform as the game (100%) is accepted right away, even with similar ones just below it. Two identical results at 100% still ask for your answer.
- For emulator games, IGDB searches first and says which game it is; SteamGridDB looks for the art by the name IGDB found, not by the file name, and breaks ties by year. If SteamGridDB has no game with that name, the game goes to Manual review.

**Review N games**, in the queue panel, opens the review: one game at a time, with the count (**3 of 10**), the name it has in your library, and the question **Is this game X (year · platform · source)?**, with the guess's cover.

- **Yes** (**Enter**) confirms. The game goes back to the queue and downloads text and art by your source preferences.
- **No, pick another** (**N**) shows the other results and a search by another name. Clicking a result confirms that one.
- **Skip** leaves the game in Manual review for later.
- **Not a game · Ignore** takes the item out of the library and puts it in [Ignored](#03-library). The notice that shows up has **Undo**.
- Each answer is saved right away: closing halfway (**Esc**) keeps what you already answered. At the end, a summary says how many were confirmed, skipped and ignored.

Manual review is only in the window, not in full screen.

### Grid and Detail

The **Grid**/**Detail** switch in the top bar changes between two ways to see the games. You can also choose the mode in Settings > Library.

- **Grid**: game covers as cards. When you have recently played games, the highlight band appears at the top and cycles through your latest games (with no title: the game's logo, the data, the last session and the **Achievements** and **Total time** numbers already say what it is); the pause button next to the dots stops it. Each card shows whether the game is **INSTALLED** or **NOT INSTALLED**, and has **PLAY** and **Details**. You change the size of the covers with the **Cover size** control.
- **Detail**: a list on the left, with the groups **INSTALLED** and **NOT INSTALLED**. The details of the selected game are on the right. You can adjust the width of the list by dragging its edge (or with the arrow keys, with the edge selected); the same works for the left column of Achievements and Friends.

A game that is not installed does not open. The **PLAY** button is disabled. If the game has more than one way to open, such as a store action, the button shows a menu so you can choose.

If the library is empty, the screen says so. It offers **Add game** and **Refresh library**.

### Right-click menu

Right-click a game (a Grid card, a Detail row, the highlight strip or the top of the game page) to open its menu. From the keyboard, the **Menu** key or **Shift+F10** opens the same menu on the selected game. The arrows move, **→** opens a submenu, **←** and **Esc** go back, **Tab** closes.

- **Play** (or **Install**) and **Play from store**, when the game is installed in more than one store.
- **Prisma**: Prisma's settings for the game (meter, FPS limit, HDR with its mode and the game's own HDR, shaders with the preset, controller, sound, share, replay, Fullscreenizer, optimize). With Prisma closed, the item says it needs to be opened.
- **Links** (store, PCGamingWiki, HowLongToBeat, Backloggd, RetroAchievements, only the ones the game has), **Go to** (achievements, sessions, captures) and **Copy name**.
- **Open folder** (install, captures, saves), **Create desktop shortcut** (the shortcut opens the game through the launcher) and **Calculate install size**.
- **Add to favorites**, **Hide this game**, **Add to collection** (with **New collection…**) and **Backloggd status**, with the account linked.
- **Edit…** (**F3**), **Metadata** (download missing, download everything again, choose another game) and **Change art**.
- **Uninstall…** opens the uninstall in the store (Steam, GOG) or the recomp's uninstaller. **Remove from library…** takes the game off the list without deleting anything from disk, and it doesn't come back when stores refresh. Both ask for confirmation.
- **Not a game · Ignore…**, for tools, installers and programs that came in as games: asks for confirmation, takes the item out of the library and puts it in **Ignored** (Settings › Library). It doesn't come back when stores refresh, and the same exe or ROM doesn't come in from another source (the recomps or ROMs folder, for example). The notice has **Undo**. A game you add by hand with **Add game** always comes in.

An item that doesn't apply to the game doesn't show; a blocked item is dimmed and says why. In the Grid, **Ctrl+click** marks several games and **Shift+click** marks a range; right-clicking a marked game opens the group menu (favorite, hide, collection, status, download metadata, remove). **Esc** unmarks.

In full screen, **Select** opens the same menu in a drawer on the right, for the focused game or the open game page. Submenus, confirmations and Prisma's settings open inside the drawer; **B** goes back one step and **Select** closes. Copy name, folders, shortcut, art and choosing another game for metadata stay in the window. On the game page, achievements are in the **Achievements** block.

### Add game

The **Add game** dialog has two tabs: **Program** and **ROMs**.

On the **Program** tab, you choose an executable with **CHOOSE EXECUTABLE**. Or you scan a folder with **SCAN A FOLDER**. In the scan, check the executables that are games and click **ADD**. The name is optional.

On the **ROMs** tab, choose the folder with **CHOOSE FOLDER**, the **Platform**, the **Emulator**, and **Rescan when**. The preview lists the ROMs that will be added, with name, file, and platform. The **ADD 12 ROMS** button (with the number of ROMs) saves the folder and imports the ROMs. The folder stays saved, and new ROMs come in by themselves at the time you chose.

A game with more than one disc, such as `Game (Disc 1).chd` and `Game (Disc 2).chd` (also `Disk`, `CD`, `Disco`, and `Disc 1 of 2`), appears as a single game, and the preview counts it once. If the folder has an `.m3u` playlist for it, the launcher uses that playlist. If not, it creates one in its own data folder, never in your ROM folder, and opens the game through it when the emulator accepts `.m3u` (RetroArch, DuckStation, and others). Otherwise it opens the chosen disc. Games that were already in your library with one entry per disc are merged into the disc 1 entry, with their play time, sessions, achievements, and edits.

When you play a game with several discs, Prisma asks **Start on which disc?**, with **Disc 1** already selected: Enter (or A on the controller) starts it, and Esc (or B) cancels. This applies to the **PLAY** button, the game menu, **Continue playing**, and full screen. The `.m3u` playlist starts at the chosen disc and goes on with the others, so the emulator can still swap discs while you play. With an emulator that does not accept `.m3u`, Prisma opens the chosen disc's file directly. An action that does not open the discs, such as a manual or a link, does not ask. The desktop shortcut does not ask and opens disc 1.

### Recomps

The **Recomps** source joins the import on its own, with nothing to set up. It brings in recomps that register in Windows Installed apps and leave a `recomp.json` in their folder, such as Wyrmbreath IV and Savage Arms 2, plus the games installed by RecompLauncher and Quiver Launcher. **PLAY** opens the game through the recomp's launcher; for Quiver games, it opens the game's program directly. An uninstalled recomp leaves the list on the next import.

### Search

- The search field, always visible in the top bar, looks for the game name. The shortcuts are `/` and `Ctrl+F`.
- **Find in page**: `Ctrl+Shift+F` opens a bar in the corner that highlights everything on screen matching what you type; **Enter** goes to the next match, **Shift+Enter** to the previous one, and **Esc** closes it.
- In large libraries, on grids and lists, **Home** and **End** jump to the first and last game, and **Page Up** and **Page Down** move one page; focus follows and the list scrolls with it.
- Prisma opens maximized on every start.
- **Advanced search** looks for the name, developer, or genre. It has:
  - **Show**: All, Installed, or Favorites.
  - **Order**: Last played, Most played, Added, or A to Z.
  - **More filters**: play time, year, played in the last few days, already played, installed only, manual review, and show hidden.
  - **Save as list** saves the current search as a list. Use **Save list** to update a list you already created.
  - **Freeze into collection** creates a collection with the games that show up now. After that, the collection does not change by itself.

### Filters

**Filters** opens a menu with these groups: **Source**, **State** (Installed, Favorites, and Hidden), **Tags** (with the mode **Any** or **All**), **Collections**, **Platform**, **Genre**, and **Manual review** (the games waiting for your answer, see [Manual review](#manual-review)). **Clear all** removes all the filters at once.

The order is at the top of the library, next to **Order:**. The options are name, last played, most hours, and added, in both directions.

### Lists and collections

- **Lists** are saved searches. They show the games that match the search at the moment you open them.
- **Collections** are fixed lists, created with **Freeze into collection**, or empty with **New collection**. You create, rename, and delete collections in the **General** tab of **Edit game**.

### Hidden

You can mark a game as **Hidden** on the edit screen. It leaves the normal library. It only appears with the **Hidden** filter or the **Show hidden** option.

## Game page

Click a game in the library to open its page. **BACK** returns to the library.

- **Top (the game band)**: the game's logo (or its name, when there is no logo) fills the width of the band. Below it come the data on one line (year, studio, genres and store, ending in an ellipsis when space runs out) and the **LAST SESSION**, with the day and time you last played; the dot takes the accent color when the game is installed. On the right are the **Achievements** number (unlocked/total, with the star when you have them all; hidden when the game has none) and **Total time**.
- **Buttons**: **PLAY** (or **INSTALL**), **Edit**, **Saves**, and **Favorite** stay in view. **Saves** (except on emulator games) opens the Saves tab on that game, like **Go to > Save backup** (with backup off, it asks whether to turn it on). The **⋯ More actions** button opens a menu with the rest: **MANUAL** appears when the game has a manual (for recomps, in the launcher's language, or in English). **INSTALL** (in view, in place of **PLAY**) appears for games bought and not installed on Steam, Epic, or GOG (in place of **PLAY**: it opens the install in the store app and shows **Opening Epic…**, for example). **OPEN LAUNCHER** appears on recomps and opens the recomp's launcher without starting the game; its Update and options live there. **CHOOSE METADATA** appears too, to change the game's information. With Backloggd on and the account linked, the menu also has the **Backloggd** statuses, to mark the game as **Played**, **Completed**, **Retired**, **Shelved** or **Abandoned** on your account, and **Open on Backloggd** once the game was found on the site.
- **Statistics**: total time, sessions, average per session, achievements, and the date the game was added.
- **Campaign · How Long to Beat**: a page section after the sessions, with the length of the **Story**, **Story + extras**, and **Completionist** as bars and the part you have already played marked on top. Below are how much of the story you have played, the **Open on How Long to Beat** link, and the date of the saved copy. With How Long to Beat off, the section says so and takes you to Settings; with no safe match on the site, it says the game has no length. In fullscreen the length shows as **Story**, on the game's line.
- **SESSIONS · 30 DAYS**: a chart with the time played each day in the last 30 days. Hover over a bar to see the day and the time. The **View sessions** button opens the dialog with all of the game's sessions, and clicking **Total time** does too. See [Play sessions](#play-sessions).
- **ABOUT** and **DATA**: studio, release, source, platform, genre, score, tags, and install folder. The game's **Links** are the first row of **DATA**, each one just the site's icon (Steam, PlayStation Store, Xbox, Nintendo, GOG, Epic, itch.io, Twitch, YouTube, X, Reddit, Discord, Wikipedia, Fandom and GameFAQs; other sites show their initial): hover, or Tab to the icon, and it grows, takes the site's color and shows the name above it; click to open it in the browser. The name is the one you gave the link when editing; without one, the launcher uses the site's. For PC games, the links from the PCGamingWiki infobox (official site, Steam, Wikipedia, StrategyWiki, HowLongToBeat, IGDB, GOG Database, Lutris, MobyGames and WineHQ, only the ones the page has) also come in, for sites the game doesn't have yet; they show up on their own and are not part of the list in the editor. Every game also gets a **GameFAQs** tile at the end of the row, which opens the site's search for the game's name; it shows up on its own, is not part of the list in the editor, and is not repeated when the game already has a GameFAQs link (yours stays). In fullscreen, the **Data** block comes after **About the game**: the links become a row of tiles, the d-pad moves one by one, the name and address show below and **B** goes back. **A** opens the site in Prisma's own browser, which fills the screen and works with the controller: the left stick moves the pointer, **A** clicks, the right stick scrolls the page, **LB** and **RB** go back and forward a page, and **B** closes the browser and returns to the tile. The top bar shows the address and has back, forward, reload and close; the pointer reaches it, and pressing down from it takes the controller back to the page. You cannot type on the page with the controller yet. The page has no access to the launcher, and in the normal window links still open in the Windows browser; the rest of **Data** is read-only (folders show, but don't open Explorer). For PC games, **DATA** also shows what PCGamingWiki reports: the **DirectX** version (or Vulkan and OpenGL), whether the game supports **Windowed**, **Borderless**, **Ultrawide**, **HDR**, **Free FPS**, and **Controller**, and where the configuration files (**Config**) and saves (**Saves**) live on Windows. Paths are written as the wiki writes them (`%APPDATA%`, `<user-id>`); `<path-to-game>` already shows as the game's folder. When a path belongs to a store, the store's name comes first. Click the install folder, **Config** or **Saves** to open that folder in Explorer; `<user-id>` is your Steam account ID, and if the folder does not exist on your PC the launcher tells you. Whatever the wiki does not say is left out.
- **Metadata**: shows whether the game's information is **confirmed**, **searching**, **needs confirmation**, or **no metadata**.
- **PRISMA** bar: appears when Prisma is installed and connected. See [Prisma in the launcher](#prisma-in-the-launcher).
- **IMPROVEMENTS AND ISSUES**: what PCGamingWiki says about the game. See [Improvements and issues](#improvements-and-issues).
- **ACHIEVEMENTS** and **CAPTURES**: each one has its own list. See [Achievements and captures](#achievements-and-captures).

If the game's cover does not have enough colors for the palette, the page shows **NOT ENOUGH COLOR IN THE ART · USING YOUR PALETTE**. In that case, the colors are yours.

If the game has wrong metadata, use **CHOOSE METADATA**. The list shows the candidates with the question **Which one is the game?** Your choice applies to the game's text and images.

### The same game in several stores

A game you own in more than one store (Steam, Epic, GOG or Xbox) shows up only once in the library, search, collections and counts. Its time and sessions add up those of every store, and the page lists all the stores in the game's line and in **Source**. The launcher joins games with the same PCGamingWiki page or the same name on its own; remasters, editions and demos have a different name and stay apart, and so does a hidden game.

When you click **PLAY**, the launcher asks **Play from which store?** if the game is installed in more than one. Installed in only one, it opens there directly. In none, the button becomes **INSTALL** and asks **Install from which store?**. **Esc** or **Cancel** gives up. To stop asking, pick a default store in **Edit game > Stores**.

### Improvements and issues

For PC games (Steam, GOG, Epic, Xbox, and the ones you added), the **IMPROVEMENTS AND ISSUES** section looks up what [PCGamingWiki](https://www.pcgamingwiki.com) knows about the game. Emulators and recomps do not have it.

- The technical facts and the config and save folders are in **DATA** (see above).
- The groups **Essential improvements**, **Issues fixed**, **Known issues**, and **Video, input and audio tweaks**. Click a group to open its list and an item to read it in your browser. The launcher shows titles only; the text stays on the wiki.
- **Open on PCGamingWiki** opens the game's page. If the game has no page, the button becomes **Search PCGamingWiki**.
- Prisma's HDR and shaders live in the Prisma options, under **HDR & SHADERS** in the bar (see below).
- The data is kept on your PC. When you open the game's page, in the window or in fullscreen, the launcher only asks the wiki again if the last answer is more than a week old. The launcher asks the wiki through a hidden built-in browser that gets past the site protection on its own. Sometimes the protection asks for a click: the section shows **Verify**, which opens a small wiki window; tick the box and the window goes away on its own, and the section updates. This only happens when you open the game's page, never in the background. If the wiki blocks the request, the section says so and lets you open the page in your browser; **Try again** asks once more. If the wiki says the game only runs on DirectX 9, the overlay warning for that game shows up without you having to open it first.

Data from PCGamingWiki, CC BY-NC-SA 3.0 license.

## Edit game

Click **Edit** on the game page. The screen has the tabs **General**, **Advanced**, **Media**, **Links**, **Installation**, **Stores**, **Actions**, and **Scripts**. Emulator games and recomps also have the **Achievements** tab. A tab with an error shows **This tab has an error**. If you leave with unsaved changes, the launcher asks **Discard changes?** with the options **Keep editing** and **Discard**.

What you change here only applies to this game. **Save** writes and closes the screen; **Apply** writes the same way (with the same field checks) and keeps the screen open so you can keep editing. **Apply** is only enabled when there is something to write, and after it **Cancel** closes without asking anything. **Ctrl+S** also applies.

### General

- **Name**: comes from the metadata (the game's text source, for example IGDB), so the full title replaces truncated names or ones with leftovers like "UNDUB". If you change the name here, your edit stays and metadata that arrives later does not replace it; only **DOWNLOAD METADATA**, with the name ticked, changes it again. **REVERT TO ORIGINAL** brings back the source's name. The name only changes what the launcher shows: the store, the emulator and the data search still find the game by its original name. **Sort name** follows the name unless you set it yourself.
- **Sort name**, **Release date**, **Tags**, the **Description**, and the classification fields, such as **Platform**, **Series**, **Genres**, **Developers**, and **Publishers**.
- **Description** has basic formatting: bold, italic, heading, list, and link (only http or https addresses). **PREVIEW** shows how the text will look.
- **Collections**: check the collections the game is in. **New collection** creates a new one.
- **DOWNLOAD METADATA** fetches the game's information again. You see the field, the current value, and the new value. You choose what to apply with **APPLY**.
- **REVERT TO ORIGINAL** restores the fields to what came from the store or the search. Each field also has its own button to go back to the original.

### Advanced

- **Favorite** and **Hidden**.
- **Text source** and **Art source** choose where the information comes from: **Automatic**, IGDB, Steam, GOG, Steam (local), Xbox (local), or SteamGridDB. A game's choice takes priority over the global order in **Settings > Integrations > Metadata sources**.
- **Sync playtime and last played with Steam**: when this is off, the launcher only counts the sessions it opened itself.
- Play time, version, notes, and the game's manual. For recomps, the version comes from the recomp's launcher; whatever you type here takes its place.

### Media

Change the **Icon**, **Cover**, **Background**, **Logo**, or **Banner** of the game (the horizontal banner shows on the wide cards in full screen). Each image can come from a **FILE** on your PC, from a **URL**, or from a **SEARCH** in the image sources. **REMOVE** removes the image. Images change right away, without waiting for **Save**.

**OPEN METADATA FOLDER** opens the folder where the launcher keeps the downloaded images.

### Links

Add links for the game, such as the store page or a manual. Each link has a name and an address; on the game page it shows as the site's icon. You can move links up and down, and remove them. To remove a link in the editor, delete its address.

### Installation

- **Install folder**: **CHOOSE** sets the folder where the game is.
- **Installed**: without **Override**, the library's value is used. With **Override**, you set manually whether the game is installed.
- **Size**: **CALCULATE** measures the size of the install folder. It can take a while for large games.

### Stores

Changes on this tab apply right away, without saving.

- **Stores for this game**: the stores the game is in, with **Installed** or **Not installed**. Uncheck a store so **PLAY** does not use it. The last enabled store can't be turned off. **Separate** takes the store out of the entry, and it becomes a game of its own again, which the launcher does not join back on its own.
- **Default store for Play**: **Ask** or one of the enabled stores. With a default store, **PLAY** opens it directly.
- **Join with another game**: search for the same game from another store by name and click **Join**. Use it for games the launcher did not join on its own.

Nothing is lost when joining or separating: each store keeps its own time, sessions, notes, achievements, collections and edits.

### Actions

- **Launch command**: **URI** or **Executable**. For an executable, enter the full **Path to the .exe**, which ends in `.exe`. **Arguments** and a **Working folder (optional)** are optional. The screen warns you when the path is incomplete or does not end in `.exe`.
- **ROM games** show the ROM and the platform in place of the store's launch command.
- **Discs**: for a game with several discs, the list **Disc 1**, **Disc 2**… with the path of each one. **ADD DISC** picks another file, the arrows change the order, and **✕** removes a disc (the last one stays). The order is the emulator's disc-swap order, and the first one in the list opens by default. Games with a single disc do not show this list.

Actions are the ways to open the game besides the main one. They appear in the menu of the **PLAY** button when there is more than one.

- **Store action**: add the store's play action, if the game has one.
- **ADD ACTION**: each action has a name, a type (**File**, **URL**, or **Emulator**), and a path or address. For the **Emulator** action, enter the **ROM for action** (empty uses the game's own ROM), the **Emulator for action** (a profile, or the platform default), and the **Extra arguments**. Check **Play action** to mark the action that opens the game.
- **Tracking**: how the launcher finds out that the game is open. The options are **Default (install folder)**, **Folder (working folder)**, **Process (.exe name)**, and **None**.
- **Companion .exe files**: programs that open together with the game, in the order of the list. Check **Close when the game exits** so the launcher closes them when the game closes. With tracking set to **None**, the launcher cannot tell when the game closes, so it does not close the companions.

### Scripts

Scripts are small PowerShell programs that run when you play. There are three moments: **Before launch**, **After launch**, and **After exit**. Check **Also run the global script** to also run the script for all games. That script is in Settings > Advanced.

The order when you play is:

1. The **Before launch** script (the global one, if checked, and then the game's).
2. The companion `.exe` files, in order, without waiting.
3. The chosen action.
4. The **After launch** script, without waiting.

When the game closes, the **After exit** script runs, and the checked companions close.

If **Before launch** fails or takes more than 60 seconds, the game does not open. Use **TEST SCRIPT** before you trust a script. The test shows the exit code and the script's output.

## Achievements and captures

### Achievements

Steam, Epic, GOG, and RetroAchievements provide achievements. Epic and GOG need you to sign in to the store, in **Settings > Integrations > Stores**.

RetroAchievements works for emulator games (ROM or disc) and for recomps, on every system the site accepts. The launcher finds the game by **title**, so the same game as a recomp and as a ROM in the emulator lands on the same achievements. When the ROM or disc exists, it also checks the file (hash). For PS1 and PS2 it reads the disc and its boot executable; ROMs inside `.zip` or `.7z` files and very large images use the title only. It needs a username and a key, in **Settings > API keys**; the **Test** button shows **Connected as …** with your points.

On the game page, under the **ACHIEVEMENTS** title, a line says how the game was found (by title, by file, chosen by you). Progress is fetched again when the game closes and when you open the page, if the last fetch is older than 10 minutes; the refresh button still works. If the game is on the site but has no achievements yet, the page says so and keeps **Change game**. Neo Geo games are looked up in the site's Arcade list.

For an emulator game that has a RetroAchievements set, a badge right below says how the achievements will count: **Hardcore** (hardcore mode is on in the emulator), **Softcore** (it is off) or **Achievements off in the emulator**, each with a line that explains it. The launcher only reads the emulator's settings (RetroArch, DuckStation and PCSX2, in the exe folder in portable mode or in the default folder); for another emulator, when the file is not found, or for a game that does not open through an emulator, no badge shows. The same badge appears on the window's Achievements screen and in full screen. It shows the setting as it is now: if you change it in the emulator, it updates when you reopen the page.

Each RetroAchievements achievement you unlocked only in softcore (without hardcore mode) gets a small **Softcore** mark next to its date, in the window and in full screen; the ones earned in hardcore have no mark. The mark comes from the site itself and updates on the next achievements refresh.

If more than one game has the same name, or none does, the page shows **Choose game on RetroAchievements**. **Change game** fixes a wrong match. The same is in the **Achievements** tab of **Edit game**: **Automatic**, **No achievements** or **Choose another**. The choice applies right away, without saving; with no connection, the old achievements stay and a message asks you to try again. A recomp can name the game number in `recomp.json`, with the key `"retroachievements": 1234`.

The **Achievements** tab, in the top bar, gathers the achievements of all games:

- **Top**: UNLOCKED (total), GAMES AT 100%, GAMES WITH ACHIEVEMENTS, and AVERAGE COMPLETION.
- **LATEST UNLOCKED**: the most recent achievements, from any game.
- **RAREST**: the unlocked achievements that few players have.
- **GAMES**: the list of games, with cover, progress bar, and achievement count. The filters are **All**, **100%**, **In progress**, and **None**. Drag the edge of the column to make it wider.
- Clicking a game opens its full list of achievements, with **Back** and **Open game page**.

Achievements update on their own. When Prisma opens, it fetches only the new games and the ones you played since the last fetch; a game closed in Prisma updates right away. All games are fetched again at most once every 24 hours, when Prisma opens or updates the library (this brings rarity and store changes), also after you sign in to a store, change the language, or save a Steam or RetroAchievements key (in these last two cases, the next time it opens or updates the library). To fetch all of them now, use **Settings > Library > Refresh achievements**. The search runs in the background, and the achievements appear little by little. If one game fails, the others keep going, and the footer shows how many failed. The details of the failure go to the log.

Hidden achievements appear as **Hidden achievement**.

The launcher only shows what the store reports. It does not unlock anything.

### Captures

The game page shows the game's captures. The **VIEW ALL** button opens the full list. The filters are **ALL**, **MINE**, and **OFFICIAL**.

The sources are these:

- **Steam**, **Windows Game Bar**, and **Prisma**: these are your captures. Only captures recorded during the game's sessions appear, with a small margin before and after each session. For a game you own in more than one store, sessions from every store count.
- **FOLDER**: captures from the extra folder you chose.
- **OFFICIAL**: images the launcher downloads from the game's information, when the game database has them.

The launcher does not copy your captures. It only keeps the file path. If you move the file out of these folders or delete it in Windows, it disappears from the list.

#### One folder per game

Photos and videos Prisma records in a game started from the launcher go into a folder for that game, inside the captures folder chosen in Prisma:

- `captures folder\Game name\Screenshots`
- `captures folder\Game name\Videos`

With the current Prisma, Prisma itself saves them there right away, with the subfolders in Prisma's language (`Fotos` and `Vídeos` in Portuguese), and the launcher moves nothing.

With an older Prisma, the launcher files them when the game closes, with the subfolders in the launcher's language (`Fotos` and `Vídeos` in Portuguese). Characters Windows does not accept are removed from the name (`:` becomes ` -`).

- The launcher must be open when the game closes.
- Captures that were already loose in the folder stay there and keep showing up.
- These stay loose, and still show up: photos saved after the game closed, and captures taken while another game was open at the same time.
- Only Prisma's files (`Prisma_…`) are moved. Steam, Game Bar, and extra-folder files stay where they are.
- If you rename a game, new captures go to the folder with the new name. Older ones keep showing up.

In the viewer, **Previous** and **Next** go through the captures. **OPEN IN WINDOWS** opens the file in the default Windows program. Videos show their length.

## Play sessions

The launcher notes every time you play a game it opened: the date, when you started, when you stopped, and how long it lasted. Everything stays on your PC.

### Automatic recording

- When you open the game through the launcher, a session starts. It ends shortly after the game closes.
- If the launcher closes while the game is still open, the session is closed at the last time the launcher saw it.
- Time played is the time the game stayed open, minus away time (AFK) when it is deducted. See [Detect AFK](#detect-afk).

### On the game page

- **SESSIONS · 30 DAYS**: a chart with the time played each day in the last 30 days. Hover over a bar to see the day and the time. If there was no session that month, the section says **No sessions in the last 30 days.** The section only appears for games that have at least one session.
- **View sessions** opens the game's sessions dialog. Clicking **Total time** in the game band opens the same dialog.

### Game sessions dialog

The title is **Sessions · game name**. The dialog shows what the Sessions tab shows, just for that game: period, numbers, chart, list and the timeline of the chosen session. In the footer:

- **Open in the Sessions tab** goes to the tab with that game already chosen.
- **Close** closes the dialog.
- **Export CSV…** saves the sessions of the period on screen.

### Sessions tab

**Sessions** is the item in the top bar, after **Achievements**.

- **Games** (left column): the **Search games** field, **All games** at the top, then **In this period** with each game's time and a bar in the game's color, and **Outside this period** with other games that have sessions. When you search, games in the library without sessions also appear. If no game matches, the list says **No games found.**
- **Period**: **Week**, **Month**, **3 months**, **6 months**, **1 year**, **All** and **Custom**. Custom shows the **From** and **To** fields.
- **Numbers**: **Played**, **Sessions**, **Average session**, **Days played**, and away time (**Away (AFK)**, or **AFK deducted** when it is taken out of time played).
- **Main story (HLTB)**: with a game that has How Long to Beat data, it shows up next to the numbers: the percentage of the main story you have played, how many hours are left and, once you are past the length, **past the … h**. It uses the time played in the away mode you chose.
- **Chart**: the time played in each slice of the period. Hover to see the slice and the time. Under **All games**, each bar is stacked by game, each in its own color, and the **By game** list appears.
- **List**: the sessions in the period, with date, start, end, played and AFK. **Show more** loads the rest. Sessions added by hand carry the **MANUAL** tag. Clicking a row picks that session and shows its timeline.
- **Timeline**: the played and away stretches of the chosen session, with the time of each. Captures and achievements from that session appear as marks above the bar. Click a mark to open the capture or the achievement. A session still running ends at **now**.
- **Export CSV…** exports what is filtered on screen (game and period).

In the Sessions tab (under **All games** or with a game chosen) and in the game's dialog you also find the suggestions, below the list:

- **Streak**: how many days in a row you played, with your record.
- **Records**: **Longest session**, **Day with most hours** and **Most played month**.
- **Weekly goal**: if you set how many hours you want to play each week, it shows how much you have played and how much is left until Sunday. Click **Set a goal** or **Change goal** to change it. Leave the field empty to remove the goal.
- **When you play**: a heat map of weekday and hour. Hover over a cell to see its time.

**Year in review**: the **<year> in review** button is in the title of **All games**. It opens a page with the year's total, the sentence with sessions, games, days, the month and the hour you played most, the 5 most played games, and the year's records: longest session, longest streak, achievements, new games and away time. If you played in earlier years, pick the year with the buttons at the top. **← Sessions** goes back to the tab.

### Add, edit and delete a session

- **Add session**: button in a game's session list. Enter **Date**, **Start** and **End**. Tick **Ends the next day** if the session went past midnight. **Note (optional)** is a short text that shows under the timeline.
- **Edit session**: button on the chosen session. It opens the same dialog, already filled in.
- **Delete**: button on the chosen session. First the launcher asks **Delete session?**. The session's time leaves the total played.
- The launcher does not accept a session that ends before it starts, that overlaps another session of the same game, or that ends in the future. It shows the reason under the field.

### Detect AFK

AFK is the time you are not using the PC with the game open (no keyboard, mouse or controller input). Adjust it in **Settings > Library**, in the **Play sessions** group:

- **Detect when you're away (AFK)**: on by default.
- **Consider away after**: 5, 10 (default), 15 or 30 minutes. The away stretch starts the last time you moved.
- **Away time**: **Deduct** (default) removes AFK from time played and from the charts. **Show separately** keeps the clock time and shows AFK apart. Nothing is lost: the change also applies to what was already recorded.
- **Count as away while the game is in the background**: off by default. When on, switching to another window (browser, Discord) counts that time as away too.

Limitation: controllers that only work through DirectInput are not detected by the launcher. If you play with them, turn AFK off. Old sessions, from before this feature, have no AFK.

### Export CSV

- **One game**: **Export CSV…** in the game's sessions dialog or in the Sessions tab, with that game chosen. The file is named `game-name-sessions.csv`.
- **One period**: in the Sessions tab, under **All games**, the file name carries the period (`sessions-<period>.csv`); with **All**, it is `sessions-prisma-YYYY-MM-DD.csv`. With a game chosen, it carries the game's name.
- **Everything**: in **Settings > Library**, in the **Play sessions** group, the **Export CSV…** button on the **Export sessions of all games** row. The file is named `sessions-prisma-YYYY-MM-DD.csv`.

The CSV uses semicolons (;) and has the columns game, platform, date, start, end, duration, away, played, manual and note. It opens straight in Excel and Google Sheets. After saving, a message shows the file's path, with an **Open folder** button.

### In full screen

**Sessions** is a section at the top, between **Achievements** and **Captures**.

- **Games** (left column): **All games** and the games with a session in the period, each with its time. **A** picks one. At the bottom is the **<year> in review** row.
- **Period**: **Y** goes through **Week**, **Month**, **3 months**, **6 months**, **1 year**, and **All**; the pills can also be picked with **A**. **Custom** opens a drawer with **From** and **To**: left and right move the date one day at a time, and **B** closes it.
- **Numbers and chart**: **Played**, **Sessions**, **Average session**, and the away time, with the chart for the period.
- **Sessions**: each row has the date, start and end, a small timeline (away stretches are striped), and the time played. **A** opens the session with the large timeline; **B** goes back. **Show more** loads the rest.
- **X** exports what is on screen (game and period) to the **Documents\Prisma Launcher** folder and shows a notice with the file path.
- **Year in review**: the D-pad scrolls the page. With sessions in more than one year, pick the year with the pills at the top. **B** goes back.

On the game page, the **Sessions** block shows the total time, how many sessions there are, and the last 30 days. **A** opens the Sessions screen on that game, and **B** goes back to the block.

In **Settings**, under **Library** in full screen, are the four [Detect AFK](#detect-afk) options and **Export sessions of all games**, which writes the CSV to **Documents\Prisma Launcher**.

Adding, editing, and deleting sessions, the suggestions, the **By game** list, and opening captures and achievements from the timeline are only in the window.

## Emulators and ROMs

Emulators are in **Settings > Emulators**, under the **Manage emulators** button. **Esc** or **Back** returns to Settings. The screen has three tabs: **Emulators**, **Platforms**, and **ROM folders**.

### Emulators

- **ADD EMULATOR** asks for the executable. Known emulators, such as RetroArch, Dolphin, and PCSX2, come with ready profiles. Any other `.exe` becomes an emulator with one profile that just passes the ROM (`{rom}`); set its platforms and extensions there.
- **FIND INSTALLED** looks for known emulators in the library folders. Each one it finds has an **ADD** button.
- The list shows the icon of the emulator's own executable. If the `.exe` no longer exists, it shows the initials of the name.

Each emulator has profiles. In RetroArch, each core is a profile, named "Core (Platform)". Each profile has:

- **Enabled**, **Name**, **Platforms**, and **Extensions**.
- **Arguments**, with **Insert** buttons for the variables `{rom}`, `{romDir}`, `{romName}`, `{romNameNoExt}`, and `{emuDir}`.
- **Working folder** and **Command line preview**.

**DUPLICATE** copies the profile, and **REMOVE PROFILE** deletes it. Changes only take effect after you click **SAVE**. **DISCARD** undoes your changes.

**CHANGE EXECUTABLE** points the emulator to another executable. **REMOVE EMULATOR** takes the emulator off the list.

### Platforms

The table shows each platform, the number of **Games**, and the **Default emulator**. The default emulator is the profile that opens that platform's games when the game does not choose one. **Automatic** uses the first enabled profile that accepts the platform, with standalone emulators before RetroArch.

### ROM folders

Each folder has:

- **Platform**, or **By subfolder name**: in that case, each subfolder becomes a platform named after it, such as SNES or Mega Drive.
- **Emulator**, or **Platform default**.
- **Scan**: **On launch**, **Once a day**, or **Manual only**. The folder also shows the **Last scan**.
- Buttons to scan the folder now and to remove it.

**ADD FOLDER** adds a new folder, and **SCAN ALL** scans all of them at once. ROMs that leave the folder stay as not installed.

## Prisma in the launcher

Prisma is a separate app, installed on its own. The launcher connects to it to show and control Prisma's features in your games. Without Prisma installed and connected, the **PRISMA** bar does not appear on the game page.

In **Settings > Integrations** you see the status:

- **Prisma is not installed**: the **Get to know Prisma** button leads to the Prisma page.
- **Prisma installed, not connected**: Prisma is on the PC, but the launcher cannot talk to it. Open Prisma and check that it is running.
- **Connected to Prisma**, with the version: everything is working.

The **Capabilities** list shows what Prisma reported it can do.

### The Prisma bar

On a game's page, the **PRISMA** bar has these items:

- **METER**: shows performance over the game. You can choose the **Compact** or **Full** mode, open the meter along with the game, and set the FPS limit to **Automatic**, **Manual**, or **Off**.
- **HDR & SHADERS**: the **HDR** section has **HDR when the game opens**, **Auto HDR** (**On**, **Off**, or **Windows decides**), the **Mode** (**Windows default**, **Off**, **Auto HDR (8-bit)**, **Auto HDR (10-bit)**, **RTX HDR (NVIDIA)** and **Prisma HDR**) and the **Game's own HDR** (**Detect**, **Has it** or **Doesn't**; **Detect** erases what Prisma had detected). **RTX HDR** only shows with an NVIDIA card and only works with Prisma running as administrator, because the NVIDIA driver requires it; without that, the notice says why. Below, a line shows what PCGamingWiki says about the game's HDR. The **Shaders** section turns the game's shaders on (**Shaders on**) and picks the **Preset** by name: yours come first and the library's carry the folder name; **None** removes the passes. A game with anti-cheat does not accept shaders, and the notice says why. The **adjusted** tag shows when the game differs from the default. With **Prisma HDR**, Prisma opens the game so the HDR gets in on time, and the launcher still counts the session, the play time, and the overlay as usual. **Adjust in Prisma** opens the game's profile there, to build a shader chain of your own. These rows only show with a Prisma that has them; with an older one, the adjustment stays in Prisma only. HDR applies the next time the game opens; shaders change while the game is running. The TV and the overlay have the same options.
- **CONTROLLER**: choose the controller profile for this game, or create a **New profile**.
- **SOUND**: the game's **Volume**, the **Equalizer** (when Prisma advertises support), **Fixed game volume**, and the audio **Input** and **Output**. **Windows default** uses the device chosen by the system.
- **SHARE**: choose **Whole screen** or **Game only**, and create an invite with **Create invite**. The invite has a **Code** and a **Link**, which you copy with **COPY**. The invite can take up to 30 seconds to be ready. With a Prisma version that supports **P2P Files**, the same menu adds **Send file** and **P2P Files** (and a bar shortcut appears whenever a transfer is running or a paired PC is online).
- **REPLAY**: keeps the last seconds of play in the background. You choose the **Length** and the **Area**, and save with **Save replay**. You can also record with **Start recording** and **Stop recording**. To record only the game, open the game first.
- **FULLSCREENIZER**: borderless full screen for games that run in a window.
- **OPTIMIZE**: closes programs that use a lot of resources, and adjusts the power plan under **Power**. **Automatic** is the default.

To use these options for a game, click **Enable** on the bar. The launcher looks for the game's executable in its folder. If there is more than one, it asks which one to use. If it finds none, open the game once from the launcher and try again.

The options are the same on every screen: what you change on the bar, in the right-click menu, in full screen or in the overlay shows on the others right away. What you change in Prisma itself shows right away. With an older Prisma, it shows when you come back to the launcher; in the overlay, within a few seconds.

### Save backup (needs Prisma)

The backup is done by Prisma; the launcher only asks for it. Without Prisma installed, the **Saves** tab shows **Download Prisma**. If **Backup** is turned off in Prisma's settings, the tab shows a notice with an **Open Prisma** button. With a Prisma version that has no save backup, it shows **Update Prisma**, with the installed version, and **Download the new Prisma**; if Prisma and the launcher speak different versions of the connection, the notice asks you to update both, and the launcher sends no request to Prisma until then. Without the Google account connected in Prisma, it shows **Sign in through Prisma**, which opens Prisma on the Backup page (if Prisma is already open, its window comes to the front).

- At the end of each session, in any Steam Cloud mode, Prisma keeps each game's save folder in your Google Drive, in the **Game Saves** folder, as slots (one .zip per backup). You sign in to Google in Prisma; the launcher never asks for a password.
- The **Saves** tab lists the PC games and emulators with backup. Each game shows its slots with the date, time and the PC they came from. **Restore** asks first, and the save you had becomes the **Before restore** slot, which does not count toward the normal slot limit and has its own separate cap equal to the game's slot setting (slots pinned with **Pin** never count and never expire). The notice has **Undo**. **Back up now** uploads a slot right away. While the game is open, **Restore** is greyed out: close the game first.
- **Download .zip** (the arrow on the slot's row) copies that slot's .zip to a folder you pick, and the notice shows where it went. Nothing is overwritten: if the name already exists, the new one gets (2), (3)... Downloading does not touch the save or the slots. It is only in the window.
- To turn on a game's backup, use **Turn on backup** in the Saves tab or, in the game menu (right-click in the grid or on its page), **Go to > Save backup** (or the **Saves** button on the game page): with backup on, the tab opens on that game; with it off, it asks whether to turn it on.
- **Edit**, on each slot, gives it a name (without one, it shows the date and time) and has **Pin this slot**. A pinned slot is never overwritten and does not count toward the limit: with 10 slots, those 10 keep rotating and the pinned one stays. You can pin as many as you like, and the name shows on every PC. Pinned slots sit at the top of the list in alphabetical order; the rest go from newest to oldest. In full screen, Y pins or unpins the focused slot.
- The save folder comes from PCGamingWiki. If it does not have the folder, pick it yourself with **Choose folder…**.
- In **Settings > Saves**: **Slots per game** (10 by default, from 1 to 1000, with the **−** and **+** buttons; each game can have its own under **Configure**), **Sync before opening the game**, and **Steam Cloud in Steam games**, with two modes (the default one, and each game can have its own under **Configure**):
  - **Together with backup** (default): Steam Cloud stays on and Steam syncs between PCs; the backup only keeps the versions and never replaces your save on its own. To restore, close Steam: the game's Steam Cloud turns off, and Prisma turns it back on the next time Steam is closed; then Steam uploads the restored save as the newest. With Steam open, the notice asks you to close it and has **Try again**.
  - If Steam Cloud has files the restored save doesn't (a save made after the slot), Steam brings them back when the game opens. The Launcher says which ones and offers **Switch to Launcher only**; the same warning shows when a change turns Steam Cloud back on (going back to **Together with backup** or turning off the game's backup); when turning it off, the offer is **Keep the backup in Launcher only**, which turns the game's backup back on in that mode.
  - **Launcher only**: Steam Cloud stays off. Before opening, the newest save wins, the one on Drive or the one on this PC; on close, the backup is uploaded.
  - Games that are not from Steam always work as **Launcher only**.
- In **Launcher only**, with **Sync before opening the game** on, the launcher checks Drive before opening the game. If the newest save is from another PC, it downloads it and lets you know. If the save changed on this PC and on the other one, it asks **Which save to keep?**: **This PC** (with the time it changed) uploads yours as a new slot, and the other PC (with its slot's time) restores that slot; the one you don't pick stays stored in a slot. Esc, or B in full screen (there the choice is a drawer), gives up and the game does not open. If Drive does not answer, the notice says why and the game opens anyway.
- When the game closes, the launcher asks for the backup. This also applies to a game opened outside the launcher (through the store or a shortcut), if the launcher is open and has already read the Saves tab; in that case there is no check before opening.
- Emulators: in **Settings > Emulators**, each emulator has **Save backup**, with **Saves** and **Save states**. **Choose another folder…** changes the folder that goes to Drive. In the **Saves** tab, click the emulator and **Send now** uploads the files right away. A save state may not open in another version of the emulator: when the newest one came from another PC with another version, the screen says which, and the notice shows again when you open a game of that emulator (the memory card opens normally).
- With **Sync before opening the game** on, when you open an emulator game that has backup, the launcher first downloads the newest files from Drive; if Drive does not answer, it says so and opens the game anyway. On close, it uploads what changed. Emulator backup works with DuckStation, PCSX2, PPSSPP, Dolphin, Cemu, Ryujinx, Eden, Azahar, Snes9x, Mesen, Flycast, Xenia, RetroArch, melonDS, mGBA, bsnes and simple64. The launcher finds the folder on its own, also in portable mode and when you changed the folder in the emulator settings. In Dolphin, **Saves** backup includes both GameCube memory cards and Wii saves (leaving caches and temporary/system folders out); save states still back up separately when **Save states** is on. In RetroArch, if the save folder is empty (saves next to the ROM), there is no single folder to back up. In melonDS, mGBA and bsnes, the folder comes from their settings; with no saves folder set (saves next to each ROM), and always in simple64, the screen asks for **Choose folder…** before turning backup on. xemu has no backup yet: the save is inside the disk image. Cemu, Ryujinx, Eden and Xenia have no save states; in Snes9x and Flycast the states live in the same folder as the saves and go along with them. The emulator's file list is the one from this PC's folder.
- With Prisma closed, the launcher opens it in the background when needed. While no game or emulator has backup, it does not open Prisma just to show an empty tab. If Prisma does not open, the **Saves** tab shows the games with the Prisma closed notice.
- In full screen, the Home **Saves** tab (LB/RB) shows how many games have backup, the slots and the space on Drive, and lists the PC games and emulators with backup. A on a game opens its slots (B goes back to the tab), X backs up the focused game and Select opens the game menu; A on an emulator sends its files now; when the newest save state came from another emulator version, the warning shows below it.
- In full screen, the game page has a **Saves** block: A opens the slots, A restores (the drawer starts on **Cancel**; with the game open, it does not restore), X backs up now, Y pins or unpins and Select names the slot with the on-screen keyboard. Without the save folder, **Choose folder…** opens the Windows folder picker. **Settings > Saves** has the account (opens Prisma), this PC's name (with the on-screen keyboard), the slots per game (preset steps from 1 to 1000 — 1, 2, 3, 5, 10, 15, 20, 30, 50, 100, 200, 500 and 1000 — while preserving any custom number set on desktop), sync before opening and the Steam Cloud mode.

### What the launcher does not do with Prisma

- It does not install Prisma. Prisma's own screen does the install. You open it from the welcome screen or the download button.
- It does not update Prisma. If a feature in the bar needs a newer version, the bar shows **Coming in a newer Prisma version.**

### P2P Files (needs Prisma)

When Prisma is connected with **P2P Files** support, you can turn direct sharing between paired computers or within a screen-share session on or off:

- **Desktop (Friends & Prisma bar)**: in the **Friends** window (even with Social disabled) and under **Share** on the Prisma bar (**Send file**, **P2P Files**, and a quick bar shortcut whenever a transfer is active or a paired PC is online), add local files or folders, remove shared local items, pick a **Download folder** (**Prisma default** or a custom folder), monitor active transfers, and download items from allowed peers. Paired computers in Prisma and Social friends are separate lists; peers missing permission show a shortcut to allow access in Prisma's Share tab.
- **Overlay**: hides Windows file and folder pickers during gameplay — the **Home** tab shows a quick **P2P Files** card only when there are active transfers (up to 3, with cancel) or downloadable files from online allowed peers (up to 4); the **Social** tab shows the full **P2P Files** panel (without native pickers or the **Open in Prisma** button over the game), downloading directly to Prisma's default folder.
- **Full screen (TV)**: toggle the service in **Settings › Prisma › P2P Files**; watch transfers (canceling active ones) and download items from paired PCs to Prisma's default folder in **Friends › P2P Files** (controller-focused, without native pickers or sending this PC's items).

## Full screen and controller

The launcher has a full-screen mode, made for use with a controller in the living room or on the couch. Enter it with the **Full screen** button in the top bar. You can also open the launcher straight into this mode:

- In **Settings > General**, under **When the launcher opens**, choose **Open in full screen**.
- Or open the launcher with the `--fullscreen` argument.
- Or turn on **Open full screen when a controller connects** (see **Controller, sounds and icons**).

### Screens

- **Home**: shows the highlight band, with each game's horizontal banner (from SteamGridDB, downloaded in the background). Without a banner, the card uses the cover. Under the banner are the logo, the data, the last session and the **Achievements** and **Total time** numbers.
- **Library**: all games, with search, filters, and lists.
- **Collections**: your collections.
- **Sessions**: time played by period and each session. See [In full screen](#in-full-screen).
- **Saves**: the games and emulators with backup. See [Save backup](#save-backup-needs-prisma).
- **Captures**: the games' captures.

When you open a game, the top shows the logo, the data, the last session and the **Achievements** and **Total time** numbers (the **Your game** card no longer repeats time and achievements). You see **Play**, **Details**, the **Game options** (with Prisma open), **Achievements**, **Sessions**, **Captures**, **About the game**, and **Edit game**. The game options only apply to that game, and they need Prisma to be open. At the end are the **HDR** and **Shaders** sections, the same as in the Prisma bar in the window, with **Adjust in Prisma**.

For a game that is in more than one store, **Play** opens a drawer with the stores: **A** picks and **B** goes back without opening. The **Edit game** screen has a **Stores** section to turn a store off and pick the default; separating and joining are in the window's **Edit game**.

### Controls

| Action | Controller | Keyboard |
| --- | --- | --- |
| Move | Directional pad or stick | Arrow keys |
| Confirm | South button (on Nintendo, the east one) | Enter or Space |
| Back | East button (on Nintendo, the south one) | Backspace or Esc |
| Details | West button (X on Xbox, Square on PlayStation, Y on Nintendo) | X |
| Filters | North button (Y on Xbox, Triangle on PlayStation, X on Nintendo) | Y |
| Menu | Start | M |
| Game menu | Select (View on Xbox, Share/Create on PlayStation, − on Nintendo) | V |
| Previous or next section | LB and RB | Q and E |
| Enter full screen | Hold Guide (Xbox) or PS for 1 second | — |
| Leave full screen | Hold Guide or PS for 1 second | Hold Esc for 1 second |

Xbox, PlayStation, and Nintendo controllers are recognized by their brand. Other controllers use the Xbox layout.

The mouse works too: hover an item to highlight it and click to pick it, like the A button. The wheel moves around the screen like the directional pad (with Shift, sideways). The tabs at the top, the achievement filters and the LB and RB buttons beside them respond to clicks. The buttons on the hint bar at the bottom are clickable as well and do the same as the controller button; in the LB/RB pair, each icon is its own button. The icons stay the controller ones. A still mouse never takes the highlight away from where the controller left it.

With Prisma open, the controller uses the **Base** profile while full screen is open: it reaches the launcher only as a controller, without acting as keyboard and mouse, and each button counts once. When you leave full screen or close the launcher, the controller goes back to its previous profile. A controller with its own profile in Prisma's Controllers keeps that profile.

The controller only responds when the launcher window is in focus. On Xbox controllers, Windows opens Game Bar with the Guide button: to let the launcher have it alone, turn off **Open Xbox Game Bar using this button on a controller** in **Windows Settings > Gaming > Game Bar**, or check **Turn off the Windows Game Bar** in **Settings > General > Overlay**.

### Controller, sounds and icons

The three options are in **Settings > General**, in the **Full screen and controller** group, and in the **Full screen and controller** section of the full-screen Settings.

- **Open full screen when a controller connects** (off by default): turn the controller on while the launcher is in a window and it switches to full screen within a second or two. It works with Xbox, DualShock 4 and DualSense controllers. A controller that was already on when the launcher started does not count, and neither does pressing buttons. Nothing happens with the launcher minimized or in the tray, with a dialog open, with a game started from the launcher running or another program in full screen in front (bordered or borderless game, video, presentation), in the 5 seconds after leaving full screen, or before you finish the welcome screen. Virtual controllers, such as the ones Prisma creates, also count when they appear.
- **Sound effects** (on by default): short sounds when moving the focus, confirming, going back, opening and closing menus and drawers, and a different one for error notices. Full screen only. **Effects volume** goes from 0 to 100% (default 60%) and **Play** plays a sample.
- **Button icons**: **Automatic** (default) follows the last controller used (Xbox shows Xbox icons; DualShock and DualSense, PlayStation ones); **Xbox** and **PlayStation** pin the drawing. The choice applies to hint bars, on-screen icons, hints that name buttons and the overlay, and does not change what each button does. In the window, where no controller is in use, automatic shows the Xbox ones.

### Menu

The menu, opened with Start or M, has **Search**, **Library**, **Settings**, **Back to desktop**, and **Quit Prisma**. The last option closes the launcher.

Some things only work on the desktop: API keys, the custom palette, and the Media, Actions and Scripts tabs of Edit game. In those cases, the screen shows **Open on desktop**.

## Overlay

The overlay opens on top of the game, on its monitor: the game blurs in the background and the overlay slides in with a short animation. It is the same on desktop and in full screen, and works with mouse, keyboard and controller. With a controller you see button icons; with mouse or keyboard, the keys. Moving the cursor with the stick counts as the controller, and the icons only switch when you actually pick up the mouse or keyboard.

### Turning it on

- On the game page, turn on **Launcher overlay**. In full screen, the switch is in **Game options**. It applies to that game only and does not need Prisma. To turn it on in every game at once, use **Prisma overlay in every game** in **Settings > General > Overlay**; while it is checked, each game's switch stays on and locked.
- The game must run in a window or borderless window. In exclusive full screen the overlay does not open, and the launcher tells you when the game closes. With Prisma, **Turn both on** turns on the overlay and the Fullscreenizer together.
- DirectX 9 games show a warning. They rarely have a borderless mode: for the overlay to work, play in windowed mode and use Prisma's Fullscreenizer to maximize.

### Opening and closing

| Action | Controller | Keyboard |
| --- | --- | --- |
| Open | Hold Guide (Xbox) or PS for 1 second | Shift+Tab (default; can be changed) |
| Close with Guide | Press Guide or PS again | The same shortcut as Open |
| Close | East button (south on Nintendo) | Esc |
| Previous or next tab | LB and RB | Q and E |
| Save replay | North button | R |
| Move between options | D-pad | Arrows and Tab |
| Move the cursor and click | Left stick and A | Mouse |
| Scroll | Right stick | Mouse wheel |

Tabs wrap around: after the last comes the first. Only LB and RB switch tabs; the D-pad moves between the options of the open tab. After you move the left stick, A clicks where the cursor is; press the D-pad and A goes back to choosing the highlighted option. In lists, A opens the options, the D-pad picks, A confirms and B closes without changing anything (on a keyboard: Enter, arrows and Esc). Clicking outside the overlay also closes it, and Alt+Tab to another program closes the overlay by itself.

### Tabs

- **Home**: start a recording, save a replay, create a screen-share invite, turn the meter on or off, the FPS limit, game volume and output device. On the side: the session, achievements, friends online, and the quick **P2P Files** card when active transfers or online peer files are present. The **Session** card shows the time played, the day and time the session started, and a badge: **Playing** or **AFK for N min**. In **Deduct** mode the counter stops while you are away, and a line says how many minutes were left out; in **Show separately** mode it keeps running, and the line says how much of it was away time. With AFK detection off, the badge and the line go away. Blocks appear or disappear according to what Prisma supports. Recording, replay, invite, meter, FPS and sound need Prisma.
- **Social**: friends, chats, and the **P2P Files** panel (without native Windows file/folder pickers while in-game).
- **Prisma**: Prisma's options for the game in five cards: **Performance** (meter, FPS limit, max FPS and power), **Sound** (output, input, fixed volume and equalizer), **HDR & shaders** (HDR when the game opens, Auto HDR, Mode, Game's own HDR, shaders and **Adjust in Prisma**, which opens the game's profile in Prisma without closing the game), **Display and controller** (Fullscreenizer, Optimize and controller profile) and **Replay**. The **NOW** tag marks what applies while the game is running; **ON LAUNCH**, what applies the next time the game starts. Max FPS changes with D-pad left and right and is only on when the limit is **Manual**. Hidden when Prisma is closed.
- **Achievements** and **Captures**: the game's.
- **Browser**: the favorites (PCGamingWiki, GameFAQs, Fandom, StrategyWiki, IGN, HowLongToBeat and Speedrun.com) open the site's search for the game's name. You can also type an address. Pages open as they do on a computer. On a controller, the left stick moves the cursor, A clicks, the right stick scrolls, B goes back a page, and LB and RB switch tabs. The page has no access to the launcher and closes with the overlay. Ads are blocked by uBlock Origin Lite (option in **Settings**).

### Steam and Game Bar

- The Steam overlay also uses the Guide button. If Steam is closed when you start the game from the launcher, the launcher turns the Steam overlay off for that game only and turns it back on when Steam closes. If you start the same game from Steam itself before that, its overlay stays off.
- With Steam already open, the launcher leaves it alone: the first time, a banner explains how to turn the Steam overlay off for that game only, in **Game properties > General**.
- To turn it off right away, close the game and, with the launcher's overlay on, use **Restart Steam and turn it off** on the game's page. The button asks for confirmation, because it closes Steam and stops downloads in progress; then it turns the Steam overlay off for that game and opens Steam again. With the game open, it refuses. The Steam overlay comes back the next time Steam closes.
- On Xbox, if the Game Bar opens too, turn off **Open Xbox Game Bar using this button on a controller** in **Windows Settings > Gaming > Game Bar**, or check **Turn off the Windows Game Bar** in **Settings > General > Overlay**.
- A quick tap on Guide still belongs to Prisma's radial menu; the overlay only opens when you hold it. With the current Prisma, holding Guide belongs to the launcher alone (Prisma does nothing on a hold), and while the overlay is open Guide is entirely the launcher's: the radial does not open over it.
- To turn the Steam overlay off for good in every game, use **Prisma overlay in every game** (see **Settings > General > Overlay**).

## Settings and API keys

The Settings page has everything on one screen. On the left are the **BACK** button, the title, the **Search** field, and the numbered index of 7 categories, from 01 to 07. The index follows the scroll. Click a category, or press Enter on it, to go to it. The up and down arrows, Home, and End move through the index, and Enter goes to the chosen category. **Ctrl+F** moves the cursor to the **Search** field. The search filters the options as you type, and **Esc** clears the search. If nothing matches, "Nothing found for …" appears with the **Clear search** button.

### 01 General

- **Language**: Portuguese (Brazil) or English. The change is immediate.

**Opening and closing**

- **When the launcher opens**: **Open in a window** or **Open in full screen**.
- **Start with Windows** and **Start hidden in the tray**.
- **When closing the window**: **Ask**, **Go to the tray**, or **Close the launcher**. When the question appears, the **Remember my choice** option saves your answer. You can change it later in this same section.
- **Tray menu**: right-click the tray icon for the **last 10 played games** (installed and not hidden, with each game's icon; one click launches the game), **Favorites** (alphabetical submenu of up to 20 non-hidden favorites, disabled when empty), **Open**, **Full screen** (switches to **Exit full screen** when active), **Stores** (submenu of detected PC clients: Steam, GOG Galaxy, Epic Games, Xbox, EA App, Ubisoft Connect and Battle.net), **Social status** (**Online**, **Away**, **Invisible**, plus **Busy** when active; only shown with Social turned on), **Settings**, and **Quit**. Left-click opens the window.
- **When a game starts, send the launcher to the tray**: the window disappears from the taskbar while you play, and comes back when the game closes.
- **Block ads in the browser** (**Browser** group, on by default): Prisma's own browser (the **Data** links in fullscreen and the overlay's **Browser** tab) uses uBlock Origin Lite to hide ads. The first time the browser opens with the blocker on, the launcher downloads the extension (about 9 MB, one pinned version checked by hash); that first time the page takes a few seconds longer. If the download fails, the browser opens without a blocker (and without your logins, which live in the profile used with the blocker) and tries again in a few minutes. Changing the option applies the next time the browser opens, and with it off the browser uses a separate profile (logins made in one do not show in the other). If you had signed in to sites in Prisma's browser before, you need to sign in once more. In fullscreen the option is in **Settings > General**.
- **Prisma overlay in every game** (**Overlay** group, off by default): turns the Prisma overlay on in every game and turns the store overlays off for good. Steam's general overlay is turned off on its own for every account on the PC as soon as Steam is closed; while Steam is open, the **Steam** row shows **Restart Steam**, which asks for confirmation (it closes Steam and stops downloads) and turns it off right away. Epic Games, GOG Galaxy, Discord and the NVIDIA App don't let the launcher change them: each shows **Needs you** with the path to turn it off there. A store that isn't on the PC shows **Nothing to do**. **Restore the store overlays** (or unchecking the option) puts the Steam overlay back the way it was and keeps the Prisma overlay on only in the games you turned it on for one by one.
- **Turn off the Windows Game Bar** (**Overlay** group): turns off background recording, opening it with the controller button and the Win+G shortcut, for your Windows account only. Win+G stops after you sign out and back in. Unchecking puts everything back.
- **Overlay shortcut** (**Overlay** group): the default is Shift+Tab. Click **Change** and press the new combination (it needs Ctrl, Alt, or Shift together with another key). **Esc** gives up. If another program already uses the combination, the launcher shows a warning and the old shortcut keeps working.

**Full screen and controller**

- **Open full screen when a controller connects**, **Sound effects** (with **Play** and **Effects volume**) and **Button icons**. See [Controller, sounds and icons](#controller-sounds-and-icons).

**Updates**

- **Check for updates automatically**: the daily check. You can also turn it off on the welcome screen.
- **New version**: the **Check now** button looks for a new version right away.

**Help**

- **Getting started**: the **Open the welcome screen** and **Guide** buttons. **Guide** opens this guide on GitHub, in the language you chose.

### 02 Appearance

**Theme and colors**

- **Theme**: **System**, **Light**, or **Dark**.
- **Palette**: **Prisma**, **Red**, **Orange**, **Yellow**, **Green**, **Blue**, **Purple**, or **Custom**. With the six colors, the launcher's icon on the taskbar and in the tray also takes that color; with **Prisma** or **Custom** it goes back to the six-color gem. Custom has a **Primary color**, a **Secondary color**, and a **Tertiary color**. If a color does not have enough contrast, the launcher shows the adjusted color.
- **Neutral tone**: **Neutral**, **Warm**, or **Cool**.

**Game color**

- **Game color**: **My colors** or **The game's palette**. With the second option, the game page uses the colors of the cover.
- **Tint the bars with the game's color**: the list in Detail mode and the top bar also change color. This only works with **The game's palette**.

**Motion**

- **Opening animation** and **Animations when entering and leaving full screen**: when the launcher opens, the colored Prisma hexagon fans open and the name appears below it; entering full screen, one color takes over the hexagon, and leaving it, the colors come back. When off, the screen switches instantly. They never play while Windows animation effects are off.

### 03 Library

**Display**

- **Library mode**: **Grid** or **Detail**. The **Grid**/**Detail** switch in the top bar also changes the mode.

**Refresh**

- **Store games**: the **Refresh library** button looks for new games in the connected stores.
- **Achievements**: the **Refresh achievements** button fetches the achievements of all games, in the background.

**Captures**

- **Extra captures folder**: choose or clear the extra folder. See [Captures](#captures).

**Play sessions**

- **Detect when you're away (AFK)**, the limit (5, 10, 15 or 30 minutes), **Away time** (**Deduct** or **Show separately**) and **Count as away while the game is in the background**. See [Detect AFK](#detect-afk).
- **Export sessions of all games**: the **Export CSV…** button writes one file with every session. See [Export CSV](#export-csv).

**Ignored**

- The list of what you marked as **Not a game**, with the store and path of each item. **Show again** takes the item off the list, and it comes back on the next library refresh (a game added by hand comes back right away). A bought Epic or GOG game that is not installed comes back on the next store refresh; to skip the wait, use **Refresh now** in **05 Integrations**, under **Stores**.
- The Steam import can't tell whether an item is a tool, a dedicated server or a game: it only reads the install files. So Steam tools may show up; ignore them once and they don't come back.

### 04 Emulators

- **Manage emulators**: opens the emulators screen, with the emulators, the platforms, and the ROM folders. See [Emulators and ROMs](#emulators-and-roms).

### 05 Integrations

**Prisma**

Shows the connection status with Prisma and the capabilities it reported. If Prisma is not installed, the **Get to know Prisma** button appears. See [Prisma in the launcher](#prisma-in-the-launcher).

**Stores**

Here you sign in to Epic Games and GOG so Prisma lists the games you bought and have not installed, and brings the achievements from those stores.

- **All games on the account** or **Installed only**: each store (Steam, Epic, and GOG) has its own choice. The default is **All games on the account**. With **Installed only**, bought games that are not installed leave the library and the launcher stops fetching them. Nothing is deleted: time, sessions, notes, and edits stay saved, and going back to **All games on the account** brings everything back at once and fetches the missing ones again. A game you own in more than one store stays in the library while any of its stores is installed or set to **All games on the account**.

- **Sign in** opens a Prisma window with the store page. You type the password there: Prisma never sees it and keeps only an access token in the Windows vault. After you sign in, the row shows **Connected as** and the account name. Closing the window without signing in changes nothing.
- **Sign out** disconnects the store. The games that already came in stay in the library.
- **Steam** has no sign-in button: it uses the active Steam account on this PC and the Web API key, in **API keys**. The Steam game list has to be public.
- **Refresh now** fetches the bought games again. Prisma also refreshes by itself when it opens, if 6 hours passed since the last time. The button is off while no store is connected.
- If a store session expires, the row says so and you sign in again.
- A bought game you install shows as installed in the library at the next refresh, without repeating.

#### Metadata

- **Download metadata when games are added**: on by default. When off, new games (from any source) skip the queue and go straight to [Manual review](#manual-review). The buttons below and each game's **Download metadata** still work.
- **Download automatically for**: **All games** (default) or **Installed only**, each with how many games it covers. With **Installed only**, the queue fetches only installed games; the others get metadata when you open their page or install them. It saves disk and bandwidth on big libraries. Switching back to **All games** fetches the ones that were left out.

Two buttons to redo the search:

- **Fetch again the ones that were missed** puts the **library** games (the ones the grid shows, honoring each store's "installed only" and without the hidden ones) that were left with **no metadata** in the queue and runs the search now, starting with them. Games that already have data do not change. The notice says how many joined the queue.
- **Delete all metadata** asks for confirmation, deletes the text and art downloaded from the providers and fetches everything again. Your games, play time, sessions, notes, the edits made in **Edit**, the art you picked and the source preferences stay. The right-game choice made in **CHOOSE METADATA** stays too: after deleting, the search goes straight back to the game you picked, without asking again. The search uses the internet and can take a while; follow it on the counter in the bottom bar.

#### Metadata sources

Chooses which source wins when more than one has the information. There are two lists: **Text** (description, scores, genres, and dates) and **Art** (cover, background, icon, and screenshots). The top source wins.

- The checkbox on each source turns it on or off: a source that is off is not asked and what it would bring is not saved. What was already saved stays as a fallback, behind the sources that are on.
- The **Move up** and **Move down** arrows change the position, and the screen reader announces the new one. The change applies right away.
- **Restore default order** goes back to the default: text IGDB, Steam, GOG; art Steam (local files), SteamGridDB, IGDB, Xbox (local).
- Art you added yourself and the source chosen on each game (**Text source**, **Art source**) take priority over the order.
- Changing the order does not search again: it only changes which saved information shows. Turning a source on sends the games without metadata back to the queue.
- Turning **Steam** off under **Text** also stops the Steam store screenshots.

**How Long to Beat**

Off by default. When on, the launcher does two things: it shows the estimated campaign length of each game (looked up only when you open its page, and kept for 30 days) and sends every play session the launcher measures to your How Long to Beat profile, adding to the game's played time.

- **Account**: **Sign in** opens the site's login page in a launcher window. You type your username and password and solve the captcha there; the launcher never sees the password, it only keeps the session in the Windows Credential Manager. **Sign out** deletes the session; sessions waiting in the queue stay saved for when you sign in again. With **Sign in again**, the **Sign in** button shows again.
- **State**: **All good**, how many sessions are waiting in the queue, **Sign in again** (the site session expired) or a notice that the site changed. Sessions are never lost: they wait in the queue and go out when possible. Sessions under 1 minute are not sent. **Send now** empties the queue right away; **Try again** resumes sending after a site change.
- **Clear HLTB data**: deletes the stored times and the queue. The account stays connected.
- Only games whose name safely matches the site's are used; doubtful ones are left out, so time is never logged on the wrong game.
- **Warning**: the site has no official API and its terms restrict automated access. Sending mimics what the site itself does and may stop working when the site changes. The first time, check on your profile that the logged time is right.

**Backloggd**

Off by default. When you turn it on, the launcher shows a risk warning and only turns on if you confirm. When on, it logs **Playing** on your Backloggd account when you open a game from the launcher, and **Played** with the status you pick in the **Backloggd** button on the game page. Time played is not sent to Backloggd.

- **Account**: **Sign in** opens the site's sign-in page in a launcher window. You type your account there; the launcher never sees the password, it only keeps the session in the Windows Credential Manager. **Sign out** deletes the session; entries in the queue stay saved.
- **State**: **All good**, how many entries are waiting in the queue, **Sign in again** (the site session expired), or a notice that the IGDB keys are missing or that the site changed. **Try again** resumes sending.
- Games are found through IGDB (by store, otherwise by a safely matching name) and checked on the site by name. That is why the integration needs the IGDB keys in **API keys**. Games without a safe match are left out, so the wrong game is never marked.
- Before writing, the launcher reads what your account already has: a game already on **Playing** is left alone. After writing, it checks. If the entry does not show up, it is dropped and the state says the site changed, so it never undoes what you marked.
- **Clear Backloggd data**: deletes the matched games and the queue. The account stays connected.
- **Warning**: Backloggd has no API and its robots.txt forbids automated access to the logging pages. The launcher mimics what the site does with your login; Backloggd may close your account, and sending may stop working or come out wrong when the site changes. The first time, check on your Backloggd profile that the game shows as **Playing** or with the status you picked.

#### API keys

Keys are stored in the Windows Credential Manager, Windows' own password vault. After you save them, they do not show again on the screen. You can only paste a new key or remove the current one.

- **Save** stores the key. **Remove** deletes the key.
- **IGDB without keys**: without the IGDB keys, the launcher only asks IGDB through a proxy, entered in **Advanced > IGDB proxy**. With the keys, it uses yours and skips the proxy.
- **How to get it** shows the steps and the link for each key.
- **RetroAchievements: username** and **RetroAchievements: Web API key** are used by the achievements of emulator games and recomps. **Test** confirms the login and tells a rejected key apart from a missing connection.
- The links go to the official pages: the SteamGridDB keys page, the Twitch console for IGDB, and the Steam Web API keys page. The RetroAchievements link goes to the settings page of retroachievements.org.

### 06 Social

**Presence**

- **Show what I'm playing**: turns on or off whether your friends can see the game you are playing.

**Connection networks**

- The launcher talks to friends first through **Direct** (local network and internet) and through the VPNs installed on the PC (ZeroTier, Tailscale, Radmin VPN, Hamachi, WireGuard, NetBird, OpenVPN and SoftEther, which show up in the list on their own). The **Relay** comes last: it is only used when there is no other path. The tag on the right shows the order: **1st**, **Last resort** or **Off**.
- Uncheck a network to never talk to friends through it. Your friends are told and stop using it with you too. An unchecked VPN that was uninstalled stays in the list ("Not on this PC") so you can allow it again.
- With every network unchecked, nothing reaches your friends or comes from them; a warning reminds you.
- In full screen, each network is an on/off option in **Settings › Social**.

**Notifications**

- **Notifications**: choose which ones show up: **Messages**, **Friend requests**, **Game invites**, **Group invites**, and **Friends who come online or start playing**.
- **Do not disturb**: no notifications appear while it is on.

**Voice**

**Voice** and **Turn off** only show with Social on (voice calls allow **up to 8 people**, showing each speaker's `Via · ms` route and game cover). With it off, the category says Social is off and shows only **Presence** and **Notifications**.

- **Microphone** and **Sound output**: choose the devices. The default is the Windows one.
- **Microphone mode**: **Open mic** or **Push to talk**. For **Push to talk**, choose the **Talk key**: the shortcut is global (**works even while a game is in focus, without blocking the key in-game**) and pauses automatically while typing in the launcher.
- **Echo cancellation (AEC)** and **Noise suppression**: on by default to stop speaker echo and reduce steady fan, keyboard and room noise. When AEC is off or unavailable, a notice recommends headphones.
- **Each friend's volume**: adjust each friend from **0% to 200%** (in 5% steps).
- **Show who's talking over games**: when it is on, choose the **Screen corner** (**Top left**, **Top right**, **Bottom left**, or **Bottom right**) where the notice shows.

**Turn off**

- **Turn off Social**: the **Turn off** button makes you appear offline to friends. Your list and chats are kept.

### 07 Advanced

#### Global scripts

The global scripts run on every game, before the game's own script, when the game allows it. They follow the same three steps as the **Scripts** tab of each game. See [Edit game](#edit-game).

**Social relay**

- **Relay**: **Default (n0, public test)**, **Custom**, or **ZeroTier / LAN only (no n0 servers)**.
  - With **Custom**, paste **one or more `https://` addresses** in **Relay address** (one per line or separated by commas or semicolons; if the first fails, it falls back to the next) and click **Save** (or press **Ctrl+Enter**).
  - With **ZeroTier / LAN only (no n0 servers)**, finds friends on LAN or VPN over mDNS and uses saved IPs (**Direct addresses (IP)**), without talking to n0 servers; when local/VPN addresses are detected, **Your local addresses** appears below so you can share them if automatic discovery cannot cross your VPN.
- Fixed warning, always visible: the default n0 relay is a public test server and is usually slow; for regular use, you and your group should set up a custom relay or VPN and configure everyone in the same place (all friends must use the same relay or be on the same network).

**IGDB proxy**

- **Proxy address**: a proxy lets you use IGDB without your own keys. Paste the address (it must start with `https://`) and click **Save** (or press Enter). Empty turns the proxy off. It only applies when you haven't saved your own IGDB keys.

## Where the data is kept

Your data is kept in three places. To delete everything, close the launcher first. Then delete the folders below, and remove the launcher entries from the Windows Credential Manager.

- **Library**: `%APPDATA%\Prisma Launcher\library.db`. It stores the games, play time, lists, and collections. Next to it is `library.db.copia`, the backup copy the launcher saves when it opens, every hour, and when it closes.
- **Images and media data**: `%LOCALAPPDATA%\Prisma Launcher\media`. This is where the covers, backgrounds, icons, logos, and banners you download are kept.
- **Logs**: `%LOCALAPPDATA%\Prisma Launcher\logs`. These are the launcher's records. If something goes wrong and you need help, they show what happened.
- **Prisma downloads**: `%LOCALAPPDATA%\Prisma Launcher\downloads`. This is where the Prisma installer downloaded from the welcome screen is kept.
- **API keys**: in the Windows Credential Manager, one entry per key, all with **Prisma Launcher** in the name.

In portable mode, all of this is in the `data` folder next to the launcher, except the API keys. If you chose another folder for the media, the images are there. See [Portable or installed](#portable-or-installed).

Do not delete `library.db` while the launcher is open. If you need to copy the data folder, close the launcher first.

## Common problems

### The game does not open

- Check that the game is installed. A game marked **NOT INSTALLED** does not open. To fix it, see the **Installation** tab in [Edit game](#edit-game).
- If the game has a **Before launch** script, it may be blocking the launch. Test the script in the **Scripts** tab and check the exit code. If the script takes more than 60 seconds, the game does not open.
- If the launcher shows **Could not start the game**, check the **Launch command** in the **Actions** tab of [Edit game](#edit-game).
- If you see **{name} is taking a while to start**, the launcher stopped waiting for the game to appear. Try again. If the game opens in another way, also check the **Launch command**.

### A ROM game won't start

- If the launcher shows **No emulator configured for {platform}**, there is no emulator with a profile for that platform. Add an emulator with a profile for it in **Manage emulators**, or choose the platform's **Default emulator** in the **Platforms** tab.
- Check that the emulator's executable still exists. If it was moved or deleted, use **CHANGE EXECUTABLE** in the **Emulators** tab.

### The game does not show up in the library

- Click **Refresh library** in Settings > Library.
- Check that the store is installed and that the game shows up there. Standalone games come in with the **Add game** option.
- If the launcher can't read the list of what you removed or ignored (for example, after going back to an older version), no new game comes in by itself, so that what you took out doesn't come back. Games already in the library keep updating, and **Add game** › **Program** still works. Install the newest version of the launcher.

### Game with no cover, no text, or wrong data

- If the page shows **no metadata** or **needs confirmation**, click **CHOOSE METADATA** and pick the right game. For many games at once, use **Review N games** in the queue panel (see [Manual review](#manual-review)).

- If nothing shows up, check your connection and the API keys in Settings > Integrations. Then, in **Edit**, use **DOWNLOAD METADATA**.
- To go back to what came from the store, use **REVERT TO ORIGINAL**.

### A notice about a damaged library file

When it opens, the launcher checks the library. If the library is damaged, it tries not to lose anything, in this order:

- **Damaged temporary file**: the launcher moves only the temporary file (`library.db-wal`) out of the way, and the library opens intact. Changes from the last time the launcher closed without saving may be missing.
- **Damaged library**: the launcher goes back to the backup copy `library.db.copia`, which it saves on its own when it opens, every hour, and when it closes. Changes since then may be missing.
- **Missing library**: if `library.db` is not in the folder, the launcher also goes back to the backup copy.
- **No good copy**: the launcher creates a new library. Run **Refresh library** to bring back the games from the stores. Standalone games, lists, and collections may need to be added again.

In every case, the notice shows where the damaged file was kept, named `library.db.corrompido-` followed by numbers, in the same data folder, in case you want to check it.

To avoid this, close the launcher before copying the data folder. When you restore a copy of the folder, first delete the `library.db-wal` and `library.db-shm` files that are there: they belong to the earlier library and damage the restored one. If the file is only locked by another program, such as an antivirus or a backup tool, the launcher does not replace it: it shows an error, and you can open it again later.

### The message says the database was created by a newer version

Update the launcher. The database was not changed.

### Prisma shows as disconnected

- Open Prisma and check that it is running.
- Close the launcher and open it again.

### The Prisma download failed

- If the message mentions a signature or hash, the downloaded file did not pass the security check and was discarded. Nothing was opened. Try again later, or download from the official Prisma releases page.

### Windows says the publisher is unknown

This happens because the installer does not have a publisher signature yet. See [Install and update](#install-and-update).

### The update does not show up

- Check that **Check for updates automatically** is on in Settings > General.
- The check runs at most once a day. If there is no internet, nothing shows on the screen, and the automatic check tries again the next day. Use **Check now** to try right away.

### Achievements are slow or games are missing

- The search runs in the background and can take a few minutes. Follow the footer.
- If the footer shows **Achievements failed**, the search ended with errors for some games. The other games were updated. The details are in the logs.
- If a store fails to import, the footer shows its name with a warning sign. Click it to try again.
- With no games that have achievements, the **Achievements** tab has an **Open Settings** button that takes you to the search.

### Captures do not show up

- Check that the capture was recorded during a game session. Captures from outside the sessions do not appear on the game page.
- If the capture is in an extra folder, check that the folder is chosen in Settings > Library.
- Captures moved or deleted in Windows disappear from the list.

### The controller does not respond in full screen

- Check that the launcher window has focus. The controller only responds when the window is active.
- To leave full screen with the keyboard, hold Esc for 1 second.
