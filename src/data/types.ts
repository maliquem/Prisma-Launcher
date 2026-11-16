// Espelho TypeScript dos tipos serializados pelo núcleo Rust (serde).
// Datas são epoch em segundos. Caminhos de arquivo chegam como string.

export type SourceId = "steam" | "epic" | "gog" | "manual";

export type LaunchSpec =
  | { kind: "uri"; uri: string }
  | { kind: "exe"; path: string; args: string[]; workdir: string | null };

export type MetadataState = "pending" | "done" | "needs_confirm" | "none";

export interface Game {
  id: number;
  source: SourceId;
  sourceId: string;
  name: string;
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
}

/** Item de `list_games`: o jogo mais as miniaturas da lista. */
export interface GameSummary extends Game {
  coverThumb: string | null;
  iconThumb: string | null;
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

export type ArtKind = "cover" | "background" | "logo" | "icon";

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
}

export interface AchievementsView {
  total: number;
  unlocked: number;
  items: AchievementView[];
}

export type CaptureOrigin = "official" | "steam" | "game_bar" | "prisma";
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

export interface Collection {
  id: number;
  name: string;
  gameCount: number;
}

export interface PrismaStatus {
  installed: boolean;
  connected: boolean;
  appVersion: string | null;
  caps: string[];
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
  | "controllers";

/** O que a barra do Prisma deixa mudar daqui (`prisma_options`). */
export interface PrismaOptions {
  meterView: boolean;
  hdr: boolean;
  volume: boolean;
  fullscreen: boolean;
  power: { plans: { id: string; name: string }[]; active: string; fixed: string } | null;
  pad: { profiles: string[]; active: string; mapping: boolean } | null;
  gameRunning: boolean;
}

export type MeterView = "off" | "compact" | "full";

/** Uma mudança da barra do Prisma (serde: tag `key`, conteúdo `value`). */
export type PrismaSet =
  | { key: "meter_view"; value: MeterView }
  | { key: "hdr"; value: boolean }
  | { key: "power_plan"; value: string }
  | { key: "pad_profile"; value: string }
  | { key: "volume"; value: number }
  | { key: "fullscreen" };

export interface PrismaSetReply {
  on: boolean | null;
  level: number | null;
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
  | { type: "sessionStarted"; gameId: number }
  | { type: "sessionEnded"; gameId: number; seconds: number }
  | { type: "launchTimedOut"; gameId: number }
  | { type: "prismaChanged"; status: PrismaStatus }
  | { type: "achievementsUpdated"; gameId: number }
  | { type: "capturesUpdated"; gameId: number };

/**
 * Erro dos comandos. Códigos: `db`, `not_found` ({id}), `io`, `launch_failed`,
 * `invalid_argument`, `credentials`, `prisma_unavailable` ({}), `prisma_failed` ({reason});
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
