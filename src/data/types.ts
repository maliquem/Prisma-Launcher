// Espelho TypeScript dos tipos serializados pelo núcleo Rust (serde).
// Datas são epoch em segundos. Caminhos de arquivo chegam como string.

export type SourceId = "steam" | "epic" | "gog" | "xbox" | "manual" | "emulator" | "recomp";

export type LaunchSpec =
  | { kind: "uri"; uri: string }
  | { kind: "exe"; path: string; args: string[]; workdir: string | null }
  | { kind: "emulator"; rom: string; profile: number | null; platform: string; discs?: string[] };

export type MetadataState = "pending" | "done" | "needs_confirm" | "none";

export interface Game {
  id: number;
  source: SourceId;
  sourceId: string;
  name: string;
  /** O nome de ordenação editado ou o próprio nome; opcional só para os dados de teste. */
  sortName?: string;
  installDir: string;
  launch: LaunchSpec;
  installed: boolean;
  hidden: boolean;
  favorite: boolean;
  addedAt: number;
  lastPlayed: number | null;
  metadataState: MetadataState;
  playtimeSecs: number;
  /** Ordenadas por nome. */
  tags: string[];
  collections: number[];
  /** Lojas da entrada (a principal primeiro); opcional só para os dados de teste. */
  stores?: StoreRef[];
  /** A loja que o Jogar abre sem perguntar. */
  storeDefault?: number | null;
}

/** Uma loja (linha) do mesmo jogo juntada numa entrada. */
export interface StoreRef {
  id: number;
  source: SourceId;
  installed: boolean;
  /** Desligada em Editar › Lojas: o Jogar não oferece. */
  off: boolean;
}

/** Item de `list_games`: o jogo mais as miniaturas da lista. */
export interface GameSummary extends Game {
  coverThumb: string | null;
  iconThumb: string | null;
  /** Banner horizontal (SteamGridDB 460×215), usado nos cartões largos da tela cheia. */
  bannerThumb: string | null;
  /** Gêneros dos metadados, do provedor preferido. */
  genres: string[];
  /** Plataformas em nome curto ("PS1", "PC"): edição, recomp.json, IGDB ou "PC" das lojas. */
  platforms: string[];
  /** Ano do lançamento e desenvolvedora, dos metadados. */
  year: number | null;
  developer: string | null;
  /** Conquistas desbloqueadas e total; ausente ou null sem conquistas conhecidas. */
  achievements?: { unlocked: number; total: number } | null;
}

/** Lista inteligente: guarda as regras da Busca avançada (JSON), não os jogos. */
export interface SmartList {
  id: number;
  name: string;
  rules: string;
  /** `<chave>_<direção>`, como `sortValue`. */
  sort: string;
  createdAt: number;
}

export type Field =
  | "description"
  | "genres"
  | "release_date"
  | "developer"
  | "publisher"
  | "platforms";

export type ArtKind = "cover" | "background" | "logo" | "icon" | "banner";

export interface ArtFile {
  path: string;
  thumbPath: string | null;
}

export interface SessionInfo {
  id: number;
  startedAt: number;
  /** `null` enquanto a sessão está aberta. */
  endedAt: number | null;
  seconds: number;
  /** Segundos ausente (AFK) dentro da sessão; ausente só em dados de teste. */
  afkSecs?: number;
}

/** Uma sessão da lista (`sessions_list`): tempos em segundos UTC. */
export interface SessionRow {
  id: number;
  /** O id da entrada na biblioteca (junta as lojas). */
  gameId: number;
  startedAt: number;
  /** `null` enquanto a sessão está aberta. */
  endedAt: number | null;
  /** Duração de relógio, sem descontar o AFK. */
  seconds: number;
  afkSecs: number;
  note: string | null;
  /** Escrita à mão. */
  manual: boolean;
  /** Trechos ausentes `[início, fim]`; fim `null` no trecho aberto. */
  afk: [number, number | null][];
}

/** Capturas e conquistas de um jogo num intervalo (`session_events`). */
export interface SessionEvents {
  captures: Capture[];
  achievements: AchievementView[];
}

/** 1 a 3 cores `#rrggbb`; as que faltam vêm da paleta da usuária. */
export type Palette = string[];

/** Item de `get_game`: o jogo mais texto, arte, últimas sessões e edições. */
export interface GameDetail extends Game {
  text: Partial<Record<Field, string>>;
  art: Partial<Record<ArtKind, ArtFile>>;
  palette: Palette | null;
  /** As do último mês (ou as 10 mais recentes, se forem menos); para o gráfico. */
  sessions: SessionInfo[];
  /** Total de sessões do jogo. */
  sessionCount: number;
  overrides: Record<string, string>;
  /** Nome vindo da fonte, sem a edição `name`. */
  importedName: string;
  /** Só na fonte Recomps: se há manual no `recomp.json` e launcher para abrir. */
  recomp?: { manual: boolean; launcher: boolean } | null;
}

export interface AchievementView {
  apiName: string;
  name: string;
  description: string;
  hidden: boolean;
  iconPath: string | null;
  iconLockedPath: string | null;
  /** Porcentagem global (0 a 100). */
  rarity: number | null;
  unlockedAt: number | null;
  /** Desbloqueada só em softcore (RetroAchievements). */
  softcore: boolean;
}

export interface AchievementsView {
  total: number;
  unlocked: number;
  items: AchievementView[];
}

/** Jogo do RetroAchievements como a tela mostra. */
export interface RaGameView {
  id: number;
  title: string;
  iconUrl: string | null;
  achievements: number;
  points: number;
}

/** Como o launcher achou o jogo no RetroAchievements (`off`: sem login, sem sistema aceito ou jogo de loja). */
export interface RaMatch {
  state: "off" | "matched" | "ambiguous" | "none" | "excluded";
  console: string | null;
  method: "manual" | "mark" | "hash" | "title" | null;
  game: RaGameView | null;
  candidates: RaGameView[];
}

/** Como o emulador do jogo conta as conquistas do RA (lido da config dele); nulo: não sei. */
export type RaMode = "hardcore" | "softcore" | "off";

/** Resultado do teste do login. */
export interface RaStatus {
  user: string;
  points: number;
  consoles: number;
}

/** Conquista desbloqueada com o jogo dela (aba Conquistas). */
export interface HighlightItem extends AchievementView {
  gameId: number;
}

/** Lojas achadas neste PC (boas-vindas). `active` é a conta que a importação usa. */
export interface StoreScan {
  steam: { accounts: { id: number; name: string }[]; active: number | null } | null;
  epic: boolean;
  gog: boolean;
  xbox: boolean;
}

/** Resultado do download do Prisma na boas-vindas. */
export type PrismaDownloadOutcome =
  | { kind: "opened"; version: string }
  | { kind: "incompatible"; tag: string }
  | { kind: "badSignature" }
  | { kind: "failed"; message: string };

export interface AchievementHighlights {
  recent: HighlightItem[];
  rarest: HighlightItem[];
}

export type CaptureOrigin = "official" | "steam" | "game_bar" | "prisma" | "folder";
export type CaptureKind = "image" | "video";

export interface Capture {
  origin: CaptureOrigin;
  kind: CaptureKind;
  path: string | null;
  url: string | null;
  thumbPath: string | null;
  /** Data de modificação do arquivo; `null` nas oficiais. */
  takenAt: number | null;
  durationSecs: number | null;
}

export interface Candidate {
  provider: string;
  providerId: string;
  name: string;
  year: number | null;
  coverUrl: string | null;
  confidence: number;
}

/** Um item de "Ignorados" (Configurações › Biblioteca): o que a pessoa disse que não é jogo. */
export interface IgnoredGame {
  source: string;
  sourceId: string;
  /** O exe, a ROM ou a pasta, normalizado; barra o mesmo caminho vindo de outra fonte. */
  path: string | null;
  name: string;
}

export interface Collection {
  id: number;
  name: string;
  gameCount: number;
}

/** `EmuSaveDirs` do launcher-core: pastas `null` quando o Launcher não sabe onde ficam. */
export interface EmuSaveDirs {
  saves: string | null;
  states: string | null;
  version: string;
  files: { name: string; kind: "save" | "state"; changedAt: number }[];
}

export interface PrismaStatus {
  installed: boolean;
  connected: boolean;
  appVersion: string | null;
  caps: string[];
  /** O Prisma fala outro protocolo: as versões não conversam e o Launcher não manda nada. */
  protocolMismatch: boolean;
}

/** O que o PCGamingWiki diz do jogo (Plano 18). */
export type PcgwState = "ok" | "not_found" | "blocked" | "error" | "verify";
export type PcgwTri = "true" | "false" | "limited" | "hackable" | "unknown";
export interface PcgwItem {
  title: string;
  anchor: string;
}
export interface PcgwData {
  /** `dx9`, `dx10`, `dx11`, `dx12`, `vulkan`, `opengl`. */
  api: string[];
  windowed: PcgwTri;
  borderless: PcgwTri;
  ultrawide: PcgwTri;
  hdr: PcgwTri;
  fps: PcgwTri;
  controller: PcgwTri;
  groups: { improvements: PcgwItem[]; fixed: PcgwItem[]; issues: PcgwItem[]; tweaks: PcgwItem[] };
  /** Arquivos de configuração e saves, como o wiki escreve (`%APPDATA%`, `<path-to-game>`). */
  config: PcgwPath[];
  saves: PcgwPath[];
  /** Os links do quadro do wiki; nome vazio usa o do site. */
  links: Link[];
}
export interface PcgwPath {
  /** `Windows`, `Steam`, `GOG.com`… */
  system: string;
  path: string;
}
export interface PcgwView {
  eligible: boolean;
  /** `null`: nunca consultou. */
  state: PcgwState | null;
  /** Página do jogo no wiki, ou a busca pelo nome quando não há página. */
  url: string;
  data: PcgwData | null;
  fetchedAt: number | null;
}

export interface PrismaInvite {
  code: string;
  link: string;
}

/** Páginas que o Prisma abre (`prisma_open_page`). */
export type PrismaPage =
  | "meter"
  | "share"
  | "game_profile"
  | "energy"
  | "fullscreen"
  | "sound"
  | "hdr"
  | "nvidia"
  | "capture"
  | "controllers"
  | "backup"
  | "shaders";

export interface PadOptions {
  profiles: string[];
  active: string;
  mapping: boolean;
  stopped: boolean;
  bridge: boolean;
}

export interface ControllerInfo {
  name: string;
  link: "usb" | "bluetooth" | string;
  battery: number | null;
  charging: boolean;
  wired: boolean;
  rateHz: number | null;
  p99Us: number | null;
}

export interface ControllersState {
  pads: ControllerInfo[];
  pad: PadOptions | null;
}

export type FileTransferState = "queued" | "running" | "done" | "failed" | "canceled" | "unknown";

export interface FileItem {
  id: number;
  name: string;
  isDir: boolean;
  bytes: number;
  fileCount: number;
}

export interface FilePeer {
  id: string;
  name: string;
  online: boolean;
  inSession: boolean;
  role: string;
  route: string;
  allowed: boolean;
  items: FileItem[];
}

export interface FileTransfer {
  id: number;
  peerId: string;
  shareId: number;
  name: string;
  upload: boolean;
  state: FileTransferState;
  doneBytes: number;
  totalBytes: number;
  rateBps: number;
  dest: string | null;
  error: string | null;
}

export interface PrismaFilesStatus {
  active: boolean;
  peers: FilePeer[];
  transfers: FileTransfer[];
}

/** O que a barra do Prisma mostra para um jogo (`prisma_options`). */
export interface PrismaOptions {
  power: { plans: { id: string; name: string }[]; active: string; fixed: string } | null;
  pad: PadOptions | null;
  /** Este jogo está aberto. */
  gameRunning: boolean;
  /** O launcher sabe o exe do jogo; sem ele não há opções por jogo. */
  exeKnown: boolean;
  /** Estado global de gravação ao vivo (mesmo sem exe do jogo). */
  recording?: boolean;
  /** Alvo da gravação ao vivo (`screen` ou `game`). */
  recordingTarget?: ShareMode | null;
  game: GameOptions | null;
}

export type MeterView = "off" | "compact" | "full";
export type FpsLimit = "off" | "auto" | { manual: number };
export type ShareMode = "screen" | "game";
export type ReplayResolution = "native" | "1080p" | "1440p" | "2160p";

export interface ReplayOptions {
  on: boolean;
  secs: number;
  target: ShareMode;
  resolution: ReplayResolution;
  hdr: boolean;
}

export interface AudioDevice {
  id: string;
  name: string;
  default: boolean;
}

export interface GameInvite {
  exe: string;
  state: "armed" | "creating" | "ready" | "failed";
  code: string;
  link: string;
  reason: string;
}

/** Modo de HDR do jogo na aba HDR do Prisma; `auto` e `auto10` são o Auto HDR do Windows (8 e 10 bits). */
export type HdrMode = "default" | "off" | "auto" | "auto10" | "rtx" | "prisma" | "unknown";

/** Opções que o Prisma guarda para o exe do jogo (`Reply::Options`). */
export interface GameOptions {
  meter: MeterView;
  fpsLimit: FpsLimit;
  hdr: boolean | null;
  /** `null`: o Windows decide. */
  autoHdr: boolean | null;
  autoHdrWindows: boolean;
  hdrOnLaunch: boolean;
  hdrMode: HdrMode;
  /** "HDR próprio" marcado no Prisma; `null` é a detecção automática. */
  nativeHdr: boolean | null;
  /** O jogo tem perfil de shader ligado. */
  shaders: boolean;
  /** Preset do jogo, um de `shaderPresets`; vazio sem passes (ou com cadeia montada à mão). */
  shaderPreset: string;
  /** `..\nome.slangp` são presets do jogador; `pasta\nome.slangp`, da biblioteca. */
  shaderPresets: string[];
  audioOut: AudioDevice[];
  audioIn: AudioDevice[];
  audioOutId: string;
  audioInId: string;
  /** Volume guardado; `null` sem volume fixo. */
  volume: number | null;
  muted: boolean;
  eqProfiles: string[];
  eqProfile: string;
  shareMode: ShareMode;
  recording: boolean;
  recordingTarget: ShareMode | null;
  replay: ReplayOptions;
  fullscreenizer: boolean;
  optimize: boolean;
  rev?: number;
  invite: GameInvite | null;
}

/** `SetOption` do Prisma (serde externo: `{ nome: valor }`). */
export type GameOption =
  | { meter: MeterView }
  | { fps_limit: FpsLimit }
  | { auto_hdr: boolean | null }
  | { hdr_on_launch: boolean }
  | { hdr_mode: HdrMode }
  | { native_hdr: boolean | null }
  | { shaders: boolean }
  | { shader_preset: string }
  | { audio_out: string }
  | { audio_in: string }
  | { volume: number | null }
  | { eq_profile: string }
  | { share_mode: ShareMode }
  | { replay: ReplayOptions }
  | { fullscreenizer: boolean }
  | { optimize: boolean };

/** Uma mudança da barra do Prisma (serde: tag `key`, conteúdo `value`). */
export type PrismaSet =
  | { key: "power_plan"; value: string }
  | { key: "pad_profile"; value: string }
  | { key: "pad_map"; value: boolean | null }
  | { key: "pad_stop"; value: boolean | null }
  | { key: "pad_bridge"; value: boolean | null }
  | { key: "keyboard"; value: boolean | null }
  | { key: "game"; value: GameOption }
  | { key: "record"; value: ShareMode }
  | { key: "invite_for_game" }
  | { key: "invite_cancel" };

export interface PrismaSetReply {
  on: boolean | null;
  level: number | null;
}

/** Como terminou a busca de metadados de um jogo na fila. */
export type QueueResult = "done" | "no_data" | "needs_confirm" | "error";

export interface QueueEntry {
  gameId: number;
  name: string;
  /** Só nos que já foram feitos. */
  result: QueueResult | null;
}

/** `metadata_queue`: os últimos feitos (do mais antigo ao mais novo), o atual e os próximos. */
export interface QueueSnapshot {
  recent: QueueEntry[];
  current: QueueEntry | null;
  upcoming: QueueEntry[];
  pending: number;
}

/** Evento `core-event` (serde: tag "type", camelCase). */
export type CoreEvent =
  | { type: "refreshStarted" }
  | { type: "refreshFinished" }
  | { type: "importStarted"; source: SourceId }
  | { type: "importFinished"; source: SourceId; count: number }
  | { type: "importFailed"; source: SourceId; code: string }
  | { type: "libraryChanged" }
  | { type: "metadataUpdated"; gameId: number }
  | { type: "needsConfirmation"; gameId: number }
  | { type: "metadataQueueChanged" }
  | { type: "sessionStarted"; gameId: number }
  | { type: "sessionEnded"; gameId: number; seconds: number }
  | { type: "launchTimedOut"; gameId: number }
  | { type: "prismaChanged"; status: PrismaStatus }
  | { type: "prismaOptionsChanged"; gameId: number }
  | { type: "prismaFilesChanged" }
  | { type: "achievementsUpdated"; gameId: number }
  | { type: "achievementsProgress"; done: number; total: number }
  | { type: "achievementsFinished"; updated: number; failed: number }
  | { type: "capturesUpdated"; gameId: number }
  | { type: "prismaDownloadProgress"; got: number; total: number }
  | { type: "savesChanged" }
  | { type: "savesBackupFailed"; code: string; reason: string }
  | { type: "pcgwChanged"; gameId: number }
  | { type: "storesStarted" }
  | { type: "storesFinished"; added: number }
  | { type: "storeFailed"; store: SourceId; code: string };

export type SaveKeepChoice =
  | { kind: "local"; game: string }
  | { kind: "remote"; game: string; slot: string };

export interface SaveConflict {
  gameId: number;
  gameName: string;
  displayName: string;
  localChangedAt: number;
  slot: import("./saves").SaveSlot;
}

export interface SaveWarning {
  code: string;
  reason: string;
}

export interface LaunchSaveNotices {
  downloadedFrom: string | null;
  emuState: import("./saves").SaveEmulator | null;
  warnings: SaveWarning[];
  syncRan: boolean;
}

export type LaunchOutcome =
  | ({ status: "launched" } & LaunchSaveNotices)
  | ({ status: "conflict" } & SaveConflict);

/** Estado de uma loja (`store_status`): Steam, Epic e GOG. `login` = entra pela janela do Prisma. */
export interface StoreStatus {
  store: SourceId;
  connected: boolean;
  account: string | null;
  login: boolean;
}

/**
 * Erro dos comandos. Códigos: `db`, `not_found` ({id}), `io`, `launch_failed`,
 * `invalid_argument`, `credentials`, `prisma_unavailable` ({}), `prisma_failed` ({reason}),
 * `prisma_needs_admin` ({});
 * os demais trazem {message}.
 */
export interface CommandError {
  code: string;
  params: Record<string, unknown>;
}

export type Lang = "pt-BR" | "en";
export type ThemeSetting = "system" | "light" | "dark";

/** Retrato do trabalho em segundo plano (`library_activity`). */
export interface LibraryActivity {
  refreshing: boolean;
  achievementsRefreshing: boolean;
}

// ---- Editar jogo (spec 5B) ----

/** Valor da integração (`source`) e o editado pela usuária (`edited`, que vence). */
export interface FieldValue<T> {
  source: T | null;
  edited: T | null;
}

export type TermField =
  | "platform"
  | "series"
  | "age_rating"
  | "genres"
  | "region"
  | "developers"
  | "origin"
  | "publishers"
  | "completion"
  | "categories"
  | "features";

export interface Link {
  name: string;
  url: string;
}

export interface GeneralEdit {
  name: FieldValue<string>;
  sortName: FieldValue<string>;
  releaseDate: FieldValue<string>;
  description: FieldValue<string>;
  terms: Partial<Record<TermField, FieldValue<string[]>>>;
  userScore: FieldValue<number>;
  criticScore: FieldValue<number>;
  criticSource: string | null;
  communityScore: FieldValue<number>;
  tags: string[];
  collections: number[];
}

export interface AdvancedEdit {
  lastPlayed: FieldValue<number>;
  playtimeSecs: FieldValue<number>;
  sessionCount: FieldValue<number>;
  version: FieldValue<string>;
  manual: FieldValue<string>;
  notes: FieldValue<string>;
  addedAt: FieldValue<number>;
  modifiedAt: number | null;
  hidden: boolean;
  favorite: boolean;
  hdr: boolean;
  id: number;
  source: SourceId;
  sourceId: string;
  prefText: string | null;
  prefArt: string | null;
}

export interface MediaEdit {
  art: Partial<Record<ArtKind, ArtFile>>;
  /** Artes escolhidas pela usuária. */
  user: ArtKind[];
  /** Artes removidas pela usuária. */
  hidden: ArtKind[];
}

export interface InstallEdit {
  installDir: FieldValue<string>;
  installed: FieldValue<boolean>;
  installSize: number | null;
}

export type ActionKind = "file" | "url" | "emulator";
export type Tracking = "default" | "folder" | "process" | "none";

export interface Action {
  id: number | null;
  name: string;
  isPlay: boolean;
  kind: ActionKind;
  tracking: Tracking;
  path: string;
  args: string;
  workdir: string;
  /** Perfil de emulador da ação do tipo "emulator"; nulo usa o padrão da plataforma. */
  profileId?: number | null;
}

export interface Companion {
  path: string;
  args: string;
  closeOnExit: boolean;
}

export interface ActionsEdit {
  includeIntegration: boolean;
  integration: FieldValue<LaunchSpec>;
  list: Action[];
  companions: Companion[];
}

export interface Script {
  body: string;
  runGlobal: boolean;
}

export type Stage = "pre" | "post_start" | "post_exit";

export interface ScriptsEdit {
  pre: Script;
  postStart: Script;
  postExit: Script;
}

/** `get_game_edit`: tudo o que a tela "Editar jogo" mostra. */
export interface GameEdit {
  general: GeneralEdit;
  advanced: AdvancedEdit;
  media: MediaEdit;
  links: Link[];
  install: InstallEdit;
  actions: ActionsEdit;
  scripts: ScriptsEdit;
}

/** Campo ausente não muda; `null` volta ao original; valor grava. */
export interface GameEditPatch {
  name?: string | null;
  sortName?: string | null;
  releaseDate?: string | null;
  description?: string | null;
  version?: string | null;
  notes?: string | null;
  manual?: string | null;
  userScore?: number | null;
  criticScore?: number | null;
  communityScore?: number | null;
  terms?: Partial<Record<TermField, string[] | null>>;
  tags?: string[];
  collections?: number[];
  hidden?: boolean;
  favorite?: boolean;
  hdr?: boolean;
  playtimeSecs?: number | null;
  sessionCount?: number | null;
  lastPlayed?: number | null;
  addedAt?: number | null;
  installDir?: string | null;
  installed?: boolean | null;
  installSize?: number | null;
  launch?: LaunchSpec | null;
  prefText?: string | null;
  prefArt?: string | null;
  includeIntegration?: boolean;
  links?: Link[];
  actions?: Action[];
  companions?: Companion[];
  scripts?: Partial<Record<Stage, Script>>;
}

export type MetadataSource = "steam" | "steamgriddb" | "igdb";

export interface PreviewRow {
  field: string;
  current: string | null;
  incoming: string;
  source: MetadataSource;
  checked: boolean;
}

export interface MetadataPreview {
  rows: PreviewRow[];
  /** Fontes com mais de um jogo possível: abrir a escolha de candidatos. */
  needsCandidate: MetadataSource[];
}

export interface ArtCandidate {
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
}

/** `"integration"` (a da loja) ou o id da ação da usuária. */
export type ActionRef = "integration" | string;

export interface PlayAction {
  action: ActionRef;
  /** Vazio na ação da loja. */
  name: string;
  isDefault: boolean;
}

export interface ScriptRun {
  code: number | null;
  output: string;
  timedOut: boolean;
}

// Plano 12: emuladores, perfis e pastas de ROMs.
export interface EmulatorProfile {
  id: number | null;
  name: string;
  platforms: string[];
  args: string;
  extensions: string[];
  workdir: string;
  enabled: boolean;
  presetKey: string | null;
}

export interface Emulator {
  id: number | null;
  name: string;
  preset: string | null;
  exe: string;
  profiles: EmulatorProfile[];
}

export type ScanMode = "startup" | "daily" | "manual";

export interface RomFolder {
  id: number | null;
  path: string;
  /** Nulo: a plataforma vem do nome de cada subpasta. */
  platform: string | null;
  /** Nulo: o padrão da plataforma. */
  profileId: number | null;
  scan: ScanMode;
  lastScan: number | null;
}

/** Uma ROM da prévia da pasta, antes de cadastrar. */
export interface RomPreview {
  file: string;
  name: string;
  platform: string;
}

/** Tempos do How Long to Beat, em segundos (0 = o site não tem o dado). */
export interface HltbTimes {
  hltbId: number;
  name: string;
  main: number;
  plus: number;
  full: number;
  all: number;
  fetchedAt: number;
}

/** Backloggd: ligado, sessão do site guardada, fila e estado. */
export interface BackloggdStatus {
  enabled: boolean;
  signedIn: boolean;
  /** Registros esperando para ir à conta. */
  queued: number;
  state: "ok" | "sign_in" | "no_igdb" | "site_changed";
}

/** Os `status_id` do Backloggd: Jogado, Zerado, Aposentado, Na estante, Abandonado. */
export const BACKLOGGD_STATUSES = [5, 0, 3, 4, 2] as const;
export type BackloggdStatusId = (typeof BACKLOGGD_STATUSES)[number];

export interface HltbStatus {
  enabled: boolean;
  /** Nome da conta ligada. */
  user: string | null;
  /** Sessões esperando para ir ao perfil. */
  queued: number;
  state: "ok" | "sign_in" | "site_changed";
}
