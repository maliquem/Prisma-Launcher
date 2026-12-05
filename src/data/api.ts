import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import type {
  AchievementHighlights,
  SourceId,
  StoreScan,
  StoreStatus,
  PrismaDownloadOutcome,
  AchievementsView,
  RaGameView,
  RaMatch,
  RaMode,
  RaStatus,
  ActionRef,
  ArtCandidate,
  ArtKind,
  Candidate,
  IgnoredGame,
  Capture,
  Collection,
  GameDetail,
  GameEdit,
  GameEditPatch,
  GameSummary,
  HltbStatus,
  BackloggdStatus,
  HltbTimes,
  LibraryActivity,
  QueueSnapshot,
  MetadataPreview,
  MetadataSource,
  PlayAction,
  PcgwView,
  PrismaInvite,
  ControllersState,
  PrismaOptions,
  PrismaSet,
  PrismaSetReply,
  PrismaPage,
  PrismaStatus,
  LaunchOutcome,
  SaveKeepChoice,
  ScriptRun,
  SmartList,
  Emulator,
  RomFolder,
  RomPreview,
  SessionEvents,
  SessionRow,
  Stage,
  TermField,
} from "./types";

// Os argumentos seguem os nomes do Tauri: camelCase (game_id -> gameId).

export const listGames = () => invoke<GameSummary[]>("list_games");
export const getGame = (id: number) => invoke<GameDetail>("get_game", { id });
export const getGamePcgw = (id: number) => invoke<PcgwView>("get_game_pcgw", { id });
/** Consulta o wiki se o prazo passou (ou sempre, com `force`); a resposta chega por `pcgwChanged`. */
export const refreshGamePcgw = (id: number, force: boolean) =>
  invoke<boolean>("refresh_game_pcgw", { id, force });
/** Mostra a janela do wiki para a verificação do Cloudflare; `true` se passou e consultou de novo. */
export const verifyGamePcgw = (id: number) => invoke<boolean>("pcgw_verify", { id });
export const refreshLibrary = () => invoke<void>("refresh_library");
/** A fila de metadados: os últimos feitos, o atual e os próximos. */
export const metadataQueue = () => invoke<QueueSnapshot>("metadata_queue");
/** Apaga textos e artes baixadas e busca de novo; devolve quantos jogos voltaram para a fila. */
export const clearMetadata = () => invoke<number>("clear_metadata");
/** Volta para a fila os jogos sem metadados e roda a fila; devolve quantos voltaram. */
export const requeueMissingMetadata = () => invoke<number>("requeue_missing_metadata");
/** Volta os jogos escolhidos para a fila de metadados. */
export const requeueGamesMetadata = (ids: number[]) => invoke<number>("requeue_games_metadata", { ids });
export const getLibraryActivity = () =>
  invoke<LibraryActivity>("library_activity");
/** `disc`: num jogo de vários discos, o índice do disco em que começar (sem ele, o disco 1). */
export const launchGame = (
  id: number,
  action: ActionRef | null = null,
  disc: number | null = null,
  saveKeep: SaveKeepChoice | null = null,
) => invoke<LaunchOutcome | void>("launch_game", { id, action, disc, saveKeep });
export const setFavorite = (id: number, on: boolean) =>
  invoke<void>("set_favorite", { id, on });
export const setHidden = (id: number, on: boolean) =>
  invoke<void>("set_hidden", { id, on });
/** Junta a entrada `other` na `into`: o mesmo jogo em outra loja vira uma entrada só. */
export const joinGames = (into: number, other: number) => invoke<void>("join_games", { into, other });
/** Tira a loja `id` da entrada: ela volta a ser um jogo sozinho, com tudo o que era dela. */
export const separateGame = (id: number) => invoke<void>("separate_game", { id });
export const setStoreOff = (id: number, off: boolean) => invoke<void>("set_store_off", { id, off });
/** `store` nulo: o Jogar volta a perguntar. */
export const setDefaultStore = (entry: number, store: number | null) =>
  invoke<void>("set_default_store", { entry, store });
export const setOverride = (id: number, key: string, value: string | null) =>
  invoke<void>("set_override", { id, key, value });
export const addManualGame = (exe: string, name: string | null = null) =>
  invoke<number>("add_manual_game", { exe, name });
export const scanFolder = (path: string) =>
  invoke<string[]>("scan_folder", { path });

/** Candidatos de todos os provedores; com `query`, buscando por esse nome em vez do nome do jogo. */
export const metadataCandidates = (id: number, query: string | null = null) =>
  invoke<Candidate[]>("metadata_candidates", { id, query });
/** Resposta da Análise manual: guarda o candidato e devolve o jogo à fila, que baixa pelas preferências. */
export const metadataConfirm = (id: number, c: Candidate) =>
  invoke<void>("metadata_confirm", {
    id,
    provider: c.provider,
    providerId: c.providerId,
    name: c.name,
    year: c.year,
  });
export const chooseCandidate = (
  id: number,
  provider: string,
  providerId: string,
) => invoke<void>("choose_candidate", { id, provider, providerId });

export const setCredential = (key: string, value: string) =>
  invoke<void>("set_credential", { key, value });
export const clearCredential = (key: string) =>
  invoke<void>("clear_credential", { key });
export const hasCredential = (key: string) =>
  invoke<boolean>("has_credential", { key });

export const getSetting = (key: string) =>
  invoke<string | null>("get_setting", { key });
export const setSetting = (key: string, value: string) =>
  invoke<void>("set_setting", { key, value });

/** Diálogo do X: sai do launcher (ou vai para a bandeja, se um jogo abriu no meio-tempo). */
export const quitLauncher = (remember: boolean) =>
  invoke<void>("quit_launcher", { remember });
/** Diálogo do X: esconde a janela na bandeja. */
export const hideToTray = (remember: boolean) =>
  invoke<void>("hide_to_tray", { remember });
export const trayRefresh = () => invoke<void>("tray_refresh");

export const tagGame = (id: number, name: string) =>
  invoke<void>("tag_game", { id, name });
export const untagGame = (id: number, name: string) =>
  invoke<void>("untag_game", { id, name });
export const listTags = () => invoke<string[]>("list_tags");

export const listSmartLists = () => invoke<SmartList[]>("list_smart_lists");
export const saveSmartList = (id: number | null, name: string, rules: string, sort: string) =>
  invoke<number>("save_smart_list", { id, name, rules, sort });
export const deleteSmartList = (id: number) => invoke<void>("delete_smart_list", { id });

export const listEmulators = () => invoke<Emulator[]>("list_emulators");
export const saveEmulator = (emulator: Emulator) => invoke<number>("save_emulator", { emulator });
export const deleteEmulator = (id: number) => invoke<void>("delete_emulator", { id });
export const findEmulators = () => invoke<Emulator[]>("find_emulators");
export const emulatorFromExe = (exe: string) => invoke<Emulator>("emulator_from_exe", { exe });
export const emulatorIcon = (exe: string) => invoke<string | null>("emulator_icon", { exe });
export const emulatorDefaults = () => invoke<Record<string, number>>("emulator_defaults");
export const setEmulatorDefault = (platform: string, profile: number | null) =>
  invoke<void>("set_emulator_default", { platform, profile });
export const listRomFolders = () => invoke<RomFolder[]>("list_rom_folders");
export const saveRomFolder = (folder: RomFolder) => invoke<number>("save_rom_folder", { folder });
export const deleteRomFolder = (id: number) => invoke<void>("delete_rom_folder", { id });
export const scanRoms = (ids: number[] | null) => invoke<void>("scan_roms", { ids });
export const emulatorPlatforms = () => invoke<string[]>("emulator_platforms");
export const previewRoms = (folder: RomFolder) => invoke<RomPreview[]>("preview_roms", { folder });
export const listCollections = () => invoke<Collection[]>("list_collections");
export const createCollection = (name: string) =>
  invoke<number>("create_collection", { name });
export const renameCollection = (id: number, name: string) =>
  invoke<void>("rename_collection", { id, name });
export const deleteCollection = (id: number) =>
  invoke<void>("delete_collection", { id });
export const addToCollection = (id: number, gameId: number) =>
  invoke<void>("add_to_collection", { id, gameId });
export const removeFromCollection = (id: number, gameId: number) =>
  invoke<void>("remove_from_collection", { id, gameId });

export const prismaStatus = () => invoke<PrismaStatus>("prisma_status");
export const prismaReconnect = () => invoke<PrismaStatus>("prisma_reconnect");
export const prismaOpenPage = (page: PrismaPage) =>
  invoke<void>("prisma_open_page", { page });
export const prismaShareInvite = () =>
  invoke<PrismaInvite>("prisma_share_invite");
export const prismaSaveReplay = () => invoke<void>("prisma_save_replay");
export const savesOverview = () => invoke<import("./saves").SavesOverview>("saves_overview");
export const savesSlots = (game: string) => invoke<import("./saves").SaveSlot[]>("saves_slots", { game });
export const savesBackup = (game: string) => invoke<import("./saves").SaveSlot | null>("saves_backup", { game });
export const savesRestore = (game: string, slot: string) =>
  invoke<{ before: import("./saves").SaveSlot; steamBack: import("./saves").SteamBack }>("saves_restore", { game, slot });
export const savesSetSlot = (game: string, slot: string, patch: { label?: string | null; pinned?: boolean }) =>
  invoke<void>("saves_set_slot", { game, slot, patch });
export const savesSync = (game: string) => invoke<import("./saves").SaveSyncAnswer>("saves_sync", { game });
export const savesDownload = (game: string, slot: string, dest: string) =>
  invoke<string>("saves_download", { game, slot, dest });
export const savesSetConfig = (patch: Partial<import("./saves").SaveConfig>) =>
  invoke<import("./saves").SteamBack>("saves_set_config", { patch });
export const savesEnable = (game: { name: string; gameId: number | null; source: string; savePath: string | null }) =>
  invoke<void>("saves_enable", { game });
export const savesSetGame = (
  game: string,
  patch: { on?: boolean; keep?: number | null; savePath?: string; steamMode?: import("./saves").SteamMode | null },
) => invoke<import("./saves").SteamBack>("saves_set_game", { game, patch });
export const savesSetEmulator = (id: string, patch: { saves?: boolean; states?: boolean; dir?: string | null }) =>
  invoke<void>("saves_set_emulator", { id, patch });
export const savesBackupEmulator = (id: string) => invoke<void>("saves_backup_emulator", { id });
export const savesSyncEmulator = (id: string) => invoke<void>("saves_sync_emulator", { id });
export const savesOpenPrisma = () => invoke<void>("saves_open_prisma");
export const savesOpenFolder = (game: string) => invoke<void>("saves_open_folder", { game });
export const prismaOptions = (gameId: number) =>
  invoke<PrismaOptions>("prisma_options", { gameId });
export const prismaControllers = () => invoke<ControllersState>("prisma_controllers");
export const prismaSet = (gameId: number | null, change: PrismaSet) =>
  invoke<PrismaSetReply>("prisma_set", { gameId, change });
export const prismaExeCandidates = (gameId: number) =>
  invoke<string[]>("prisma_exe_candidates", { gameId });
/** Tela cheia aberta ou fechada: segura ou devolve o perfil Base do controle no Prisma. */
export const prismaPadBase = (on: boolean) => invoke<void>("prisma_pad_base", { on });

export const prismaSetExe = (gameId: number, exe: string) =>
  invoke<void>("prisma_set_exe", { gameId, exe });
export interface BugReportReady {
  url: string;
  /** O relatório inteiro, para copiar quando o texto não coube no endereço. */
  full: string;
  cut: boolean;
}
/** Relatório de bug: o endereço do GitHub já escrito (sem enviar nada). */
export const bugReport = (a: { area: string; what: string; steps: string; photo: boolean; lang: string }) =>
  invoke<BugReportReady>("bug_report", a);
export const prismaLearnMore = () => invoke<void>("prisma_learn_more");
export const prismaFilesStatus = () => invoke<import("./types").PrismaFilesStatus>("prisma_files_status");
export const prismaFilesSetActive = (on: boolean) => invoke<void>("prisma_files_set_active", { on });
export const prismaFilesAdd = (paths: string[]) => invoke<void>("prisma_files_add", { paths });
export const prismaFilesRemove = (id: number) => invoke<void>("prisma_files_remove", { id });
export const prismaFilesDownload = (peerId: string, shareId: number, dest: string | null = null) =>
  invoke<number>("prisma_files_download", { peerId, shareId, dest });
export const prismaFilesCancel = (transferId: number) => invoke<void>("prisma_files_cancel", { transferId });

export const getAchievements = (id: number) =>
  invoke<AchievementsView>("get_achievements", { id });
export const achievementHighlights = (limit: number) =>
  invoke<AchievementHighlights>("achievement_highlights", { limit });
export interface AutostartState {
  enabled: boolean;
  minimized: boolean;
}
export const getAutostart = () => invoke<AutostartState>("get_autostart");
export const setAutostart = (s: AutostartState) => invoke<void>("set_autostart", { ...s });
/** Modo portátil ou instalado e as pastas dos dados e das mídias (Configurações › Geral). */
export type InstallMode = "portable" | "install";
export interface InstallInfo {
  mode: InstallMode;
  /** O exe está numa pasta instalada (Programs ou a do instalador). */
  installed: boolean;
  dataDir: string;
  mediaDir: string;
  mediaAppdata: string;
  /** Ausente quando não serve (instalação do NSIS: cai dentro da pasta dos dados). */
  mediaLauncher: string | null;
  /** Mudanças que falharam na abertura (a origem ficou intacta). */
  errors: MoveIssue[];
}
/** `path`: origem dos dados ("data") ou destino das mídias ("media"); `detail`: erro do sistema. */
export interface MoveIssue {
  kind: "data" | "media";
  path: string;
  detail: string;
}
export interface Shortcuts {
  startMenu: boolean;
  desktop: boolean;
}
export interface MediaSpace {
  free: number | null;
  used: { bytes: number; games: number };
}
export const installMode = () => invoke<InstallInfo>("install_mode");
/** Grava o pedido e reabre o launcher (a mudança acontece antes de abrir o banco). */
export const setInstallMode = (mode: InstallMode, shortcuts?: Shortcuts) =>
  invoke<void>("set_install_mode", { mode, shortcuts });
export const setMediaDir = (dir: string) => invoke<void>("set_media_dir", { dir });
export const mediaSpace = (dir: string) => invoke<MediaSpace>("media_space", { dir });
export const metadataScopeCounts = () => invoke<{ all: number; installed: number }>("metadata_scope_counts");
/** A página do jogo abriu: busca os metadados que faltam (alcance "só instalados"). */
export const fetchGameMetadata = (id: number) => invoke<boolean>("fetch_game_metadata", { id });
export const detectStores = () => invoke<StoreScan>("detect_stores");
export const storeStatus = () => invoke<StoreStatus[]>("store_status");
/** Abre a janela de login da loja; `null` = a janela foi fechada sem entrar. */
export const storeLogin = (store: SourceId) => invoke<StoreStatus | null>("store_login", { store });
export const storeLogout = (store: SourceId) => invoke<void>("store_logout", { store });
export const refreshStores = () => invoke<void>("refresh_stores");
export const installGame = (id: number) => invoke<void>("install_game", { id });
export const downloadPrisma = () => invoke<PrismaDownloadOutcome>("download_prisma");
export const refreshAchievements = (id: number | null = null) =>
  invoke<void>("refresh_achievements", { id });

export const raStatus = () => invoke<RaStatus>("ra_status");
export const raMatch = (id: number) => invoke<RaMatch>("ra_match", { id });
export const raMode = (id: number) => invoke<RaMode | null>("ra_mode", { id });
export const raSearch = (id: number, text: string) =>
  invoke<RaGameView[]>("ra_search", { id, text });
/** `0` = sem conquistas; `null` = automático. */
export const raSetGame = (id: number, raId: number | null) =>
  invoke<void>("ra_set_game", { id, raId });

export const getCaptures = (id: number) =>
  invoke<Capture[]>("get_captures", { id });
export const prepareCaptures = (id: number) =>
  invoke<void>("prepare_captures", { id });
export const openCapture = (id: number, path: string) =>
  invoke<void>("open_capture", { id, path });
/** Devolve o caminho de uma imagem de até 1920 px de largura. */
export const capturePreview = (id: number, path: string) =>
  invoke<string>("capture_preview", { id, path });

/** Diálogo de arquivo: escolhe um .exe. `null` se a usuária cancelar. */
export async function pickExe(): Promise<string | null> {
  const r = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Executável", extensions: ["exe"] }],
  });
  return typeof r === "string" ? r : null;
}

/** Diálogo de arquivo: escolhe uma imagem. `null` se a usuária cancelar. */
export async function pickImage(): Promise<string | null> {
  const r = await open({
    multiple: false,
    directory: false,
    filters: [{ name: "Imagem", extensions: ["png", "jpg", "jpeg", "webp", "ico", "bmp"] }],
  });
  return typeof r === "string" ? r : null;
}

/** Diálogo de arquivo: escolhe um arquivo qualquer (um disco do jogo). `null` se a usuária cancelar. */
export async function pickFile(): Promise<string | null> {
  const r = await open({ multiple: false, directory: false });
  return typeof r === "string" ? r : null;
}

/** Diálogo de arquivo: escolhe uma pasta. `null` se a usuária cancelar. */
export async function pickFolder(): Promise<string | null> {
  const r = await open({ multiple: false, directory: true });
  return typeof r === "string" ? r : null;
}

/** Diálogo de arquivos: escolhe um ou mais arquivos para compartilhar. */
export async function pickFiles(): Promise<string[]> {
  const r = await open({ multiple: true, directory: false });
  return Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
}

/** Diálogo de pastas: escolhe uma ou mais pastas para compartilhar. */
export async function pickFolders(): Promise<string[]> {
  const r = await open({ multiple: true, directory: true });
  return Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
}

// ---- Editar jogo ----

/** Abre no navegador do sistema (links da descrição e da página do jogo). */
export const openExternal = (url: string) => openUrl(url);

export const openManual = (id: number) => invoke<void>("open_manual", { id });
export const openRecompLauncher = (id: number) => invoke<void>("open_recomp_launcher", { id });
export const getGameEdit = (id: number) => invoke<GameEdit>("get_game_edit", { id });
export const saveGameEdit = (id: number, patch: GameEditPatch) =>
  invoke<void>("save_game_edit", { id, patch });
export const listTerms = (field: TermField) => invoke<string[]>("list_terms", { field });
export const setArtFile = (id: number, kind: ArtKind, path: string) =>
  invoke<void>("set_art_file", { id, kind, path });
export const setArtUrl = (id: number, kind: ArtKind, url: string) =>
  invoke<void>("set_art_url", { id, kind, url });
export const removeArt = (id: number, kind: ArtKind) =>
  invoke<void>("remove_art", { id, kind });
export const searchArt = (id: number, kind: ArtKind) =>
  invoke<ArtCandidate[]>("search_art", { id, kind });
/** Largura e altura de uma imagem local. */
export const artInfo = (path: string) => invoke<[number, number]>("art_info", { path });
export const openMediaFolder = (id: number) => invoke<void>("open_media_folder", { id });
/** Pasta que o menu do jogo abre; o caminho o núcleo acha pelo jogo. */
export type GameFolder = "install" | "captures" | "saves";
/** O que o menu do jogo pergunta ao abrir: pastas que existem e lojas (ids das linhas) que desinstalam. */
export interface GameMenuInfo {
  folders: GameFolder[];
  uninstall: number[];
}
export const gameMenuInfo = (id: number) => invoke<GameMenuInfo>("game_menu_info", { id });
export const openGameFolder = (id: number, kind: GameFolder) => invoke<void>("open_game_folder", { id, kind });
/** Abre a pasta do caminho `index` da lista de config ou de saves do PCGamingWiki; o núcleo resolve as variáveis. */
export const openPcgwPath = (id: number, kind: "config" | "saves", index: number) =>
  invoke<void>("open_pcgw_path", { id, kind, index });
export const uninstallGame = (id: number) => invoke<void>("uninstall_game", { id });
/** Tira a entrada da biblioteca; a importação não a traz de volta. */
export const removeGame = (id: number) => invoke<void>("remove_game", { id });
/** "Não é jogo · Ignorar": tira como `removeGame`, e nenhuma importação traz de volta (nem por outra fonte). */
export const ignoreGame = (id: number) => invoke<void>("ignore_game", { id });
export const ignoredGames = () => invoke<IgnoredGame[]>("ignored_games");
/** "Voltar a mostrar": a próxima importação traz o jogo de volta. */
export const unignoreGame = (source: string, sourceId: string) =>
  invoke<void>("unignore_game", { source, sourceId });
export const createDesktopShortcut = (id: number) => invoke<void>("create_desktop_shortcut", { id });
export const fetchMetadataPreview = (
  id: number,
  sources: MetadataSource[],
  picks: Partial<Record<MetadataSource, string>> = {},
) => invoke<MetadataPreview>("fetch_metadata_preview", { id, sources, picks });
export const listPlayActions = (id: number) =>
  invoke<PlayAction[]>("list_play_actions", { id });
/** Se o Jogar por esta ação (sem ela, a padrão) abre os discos do jogo: só então se pergunta o disco. */
export const launchUsesDiscs = (id: number, action: ActionRef | null = null) =>
  invoke<boolean>("launch_uses_discs", { id, action });
export const testScript = (id: number, stage: Stage, body: string) =>
  invoke<ScriptRun>("test_script", { id, stage, body });

/** Tamanho da pasta de instalação; `null` se cancelado ou a pasta não abre. */
export const measureInstallSize = (path: string) => invoke<number | null>("measure_install_size", { path });
export const cancelMeasureInstallSize = () => invoke<void>("cancel_measure_install_size");
/** O app abriu com `--fullscreen`? Responde uma vez só. */
export const startFullscreen = () => invoke<boolean>("start_fullscreen");

export const hltbStatus = () => invoke<HltbStatus>("hltb_status");
export const hltbSetEnabled = (on: boolean) => invoke<void>("hltb_set_enabled", { on });
export const hltbGame = (id: number) => invoke<HltbTimes | null>("hltb_game", { id });
export const hltbLogin = () => invoke<void>("hltb_login");
export const hltbLogout = () => invoke<void>("hltb_logout");
export const hltbClear = () => invoke<void>("hltb_clear");
export const hltbFlush = (force: boolean) => invoke<HltbStatus>("hltb_flush", { force });
export const openHltbPage = (hltbId: number) => openUrl(`https://howlongtobeat.com/game/${hltbId}`);
export const backloggdStatus = () => invoke<BackloggdStatus>("backloggd_status");
export const backloggdSetEnabled = (on: boolean) => invoke<void>("backloggd_set_enabled", { on });
export const backloggdGame = (id: number) => invoke<string | null>("backloggd_game", { id });
export const backloggdLogin = () => invoke<void>("backloggd_login");
export const backloggdLogout = () => invoke<void>("backloggd_logout");
export const backloggdClear = () => invoke<void>("backloggd_clear");
export const backloggdFlush = (force: boolean) => invoke<BackloggdStatus>("backloggd_flush", { force });
export const backloggdMark = (id: number, status: number) => invoke<void>("backloggd_mark", { id, status });
export const openBackloggdPage = (slug: string) =>
  openUrl(`https://www.backloggd.com/games/${encodeURIComponent(slug)}/`);

// ---- Sessões de jogo ----

/** Sessões que começam em `from..=to` (segundos UTC), da mais recente para a mais antiga. */
export const sessionsList = (from: number, to: number, gameId: number | null = null) =>
  invoke<SessionRow[]>("sessions_list", { from, to, gameId });
export const sessionAdd = (gameId: number, startedAt: number, endedAt: number, note: string | null) =>
  invoke<number>("session_add", { gameId, startedAt, endedAt, note });
export const sessionEdit = (id: number, startedAt: number, endedAt: number, note: string | null) =>
  invoke<void>("session_edit", { id, startedAt, endedAt, note });
export const sessionDelete = (id: number) => invoke<void>("session_delete", { id });
export const sessionEvents = (gameId: number, from: number, to: number) =>
  invoke<SessionEvents>("session_events", { gameId, from, to });
/** Grava o CSV; sem `path` vai para Documentos\Prisma Launcher. Devolve o caminho gravado. */
export const saveCsv = (name: string, contents: string, path: string | null = null) =>
  invoke<string>("save_csv", { path, name, contents });
/** Diálogo de salvar, com o nome sugerido. `null` se a usuária cancelar. */
export const pickCsvPath = (name: string): Promise<string | null> =>
  save({ defaultPath: name, filters: [{ name: "CSV", extensions: ["csv"] }] });
/** Abre o Explorer com o arquivo marcado. */
export const revealFile = (path: string) => revealItemInDir(path);
