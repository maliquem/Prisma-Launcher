/**
 * Backup de saves (mock 2026-11-28, direção A "Cofre"). O Prisma faz o backup e a restauração; o
 * Launcher só pede, pelo `prisma-link` (capacidade `saves`; pedidos `SaveBackup`, `SaveSync`,
 * `SaveSlots`, `SaveRestore`, `SaveConfig` e `SaveStatus`, contrato da S1 de 2026-11-28). As telas só
 * falam com `SavesProvider` pelos hooks daqui; hoje quem responde é o exemplo em memória.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { keys } from "./keys";
import { normalize } from "../desktop/library";
import { sampleSaves } from "./savesSample";

/** Como o Prisma está para o backup: sem Prisma, sem conta do Google, ou pronto. */
export type SavesBridge = "noPrisma" | "noLogin" | "ready";

/** Estado de um jogo com backup, na lista e no chip (bolinha + texto). */
export type SaveState = "ok" | "newer" | "conflict" | "up" | "nopath";

/** Quem e quando. `at` em segundos desde 1970. */
export interface SaveStamp {
  at: number;
  pc: string;
}

/**
 * Um slot (`SaveSlot` do prisma-link): um .zip em `Game Saves/Jogos de PC/<jogo>/`. `name` é o nome
 * do .zip e o id do slot; `at` é o `taken_at`.
 */
export interface SaveSlot extends SaveStamp {
  name: string;
  size: number;
  /** O save de antes de restaurar, que não conta no limite. */
  beforeRestore: boolean;
  /** Igual ao save deste PC. */
  sameAsLocal: boolean;
}

/** Um jogo de PC com backup ligado. */
export interface SaveGame {
  /** Nome completo do jogo: a chave na ponte e a pasta no Drive. */
  name: string;
  /** O jogo na biblioteca; `null` deixa a tela achar pelo nome. */
  gameId: number | null;
  /** "Steam", "GOG", "Recomp"... */
  source: string;
  /** Limite próprio de slots (`keep`); `null` usa o geral. */
  keep: number | null;
  /** Pasta do save, portátil (`%APPDATA%\…`, `<user-id>`): o Prisma resolve. `null` = falta escolher. */
  savePath: string | null;
  /** A pasta veio do PCGamingWiki (e não escolhida à mão). */
  fromPcgw: boolean;
  /** Quando o Prisma desligou o Steam Cloud deste jogo (`steam_cloud_off`); `null` = ligado ou não é Steam. */
  steamCloudOffAt: number | null;
  state: SaveState;
  last: SaveStamp | null;
  /** Quantos slots normais estão no Drive. */
  slotCount: number;
  driveBytes: number;
  /** Save mais novo de outro PC (`newer`, `conflict`). */
  remote?: SaveStamp;
  /** Quando este PC mudou o save depois do último slot (`conflict`). */
  localChangedAt?: number;
  /** Bytes do .zip subindo (`up`). */
  uploading?: number;
}

/** Arquivo de save de emulador (sem slots: a versão mais nova de cada um). */
export interface SaveFile {
  name: string;
  kind: "save" | "state";
  changedAt: number;
  pc?: string;
}

/** Um emulador e o backup dele. */
export interface SaveEmulator {
  /** Id do perfil de emulador do Launcher. */
  id: string;
  name: string;
  version: string;
  /** `null` = ainda não escolhido. */
  saves: boolean | null;
  states: boolean;
  /** De onde lê, como aparece para a usuária. */
  dir: string;
  last: SaveStamp | null;
  // shortcut: o Prisma não lista arquivos de emulador nesta versão; a ponte lê a pasta local (sem o PC).
  files: SaveFile[];
}

/** Configuração geral. `pc` e `keepDefault` são do Prisma; as outras duas ficam só no Launcher. */
export interface SaveConfig {
  pc: string;
  /** Slots por jogo, 1 a 50. */
  keepDefault: number;
  syncBeforeLaunch: boolean;
  disableSteamCloud: boolean;
}

/** Tudo o que a aba Saves mostra de uma vez. */
export interface SavesOverview {
  bridge: SavesBridge;
  /** O Prisma está aberto agora (fechado, o Launcher o abre com `--background` quando precisa). */
  prismaOpen: boolean;
  /** O Drive não respondeu (`code: drive`): desde quando valem os slots mostrados. `null` = tudo certo. */
  driveErrorAt: number | null;
  /** A Steam está aberta: desligar o Steam Cloud espera ela fechar. */
  steamRunning: boolean;
  config: SaveConfig;
  games: SaveGame[];
  emulators: SaveEmulator[];
}

/** Códigos do `Failed{code, reason}` (`prisma_link::fail`). */
export type SaveFailCode = "no_login" | "drive" | "not_found" | "steam_open" | "invalid" | "failed" | "busy";

/** Falha de um pedido de saves. */
export class SaveError extends Error {
  constructor(
    readonly code: SaveFailCode,
    reason = code,
  ) {
    super(reason);
  }
}

/** Resposta do `SaveSync` antes de abrir o jogo (o estado `done`/`ask` do `SaveJob`). */
export type SaveSyncAnswer =
  | { kind: "upToDate" }
  | { kind: "downloaded"; slot: SaveSlot }
  | { kind: "ask"; localChangedAt: number; slot: SaveSlot };

/**
 * O que a ponte precisa responder. Os pedidos do Prisma são trabalhos (`SaveJob`): a ponte pergunta
 * com `SaveStatus` a cada ~0,5 s e só resolve a promessa no `done`; `failed` vira `SaveError`.
 */
export interface SavesProvider {
  overview(): Promise<SavesOverview>;
  /** `SaveSlots{game}`: do mais novo para o mais velho. */
  slots(game: string): Promise<SaveSlot[]>;
  /** `SaveBackup`: o slot novo, ou `null` se o save é igual ao último. Passou do limite, o mais velho vai para a lixeira do Drive. */
  backup(game: string): Promise<SaveSlot | null>;
  /** `SaveRestore`: troca a pasta pelo slot e devolve o slot "Antes de restaurar". */
  restore(game: string, slot: string): Promise<SaveSlot>;
  /** `SaveSync`: antes de abrir o jogo. Escolha no `ask`: manter este PC = `backup`; usar o outro = `restore`. */
  sync(game: string): Promise<SaveSyncAnswer>;
  /** `SaveConfig` sem alvo, mais o que fica só no Launcher. */
  setConfig(patch: Partial<SaveConfig>): Promise<void>;
  /** `SaveConfig{target, on: true}`: faz o 1º slot e desliga o Steam Cloud do jogo. */
  enable(game: { name: string; gameId: number | null; source: string; savePath: string | null }): Promise<void>;
  /** `SaveConfig{target, on?, keep?}` (`keep: null` volta ao geral) e a pasta. Desligar não apaga os slots. */
  setGame(game: string, patch: { on?: boolean; keep?: number | null; savePath?: string; steamCloud?: boolean }): Promise<void>;
  /** Saves e save states de um emulador (a lista fica no Launcher). */
  setEmulator(id: string, patch: { saves?: boolean; states?: boolean }): Promise<void>;
  /** Abre o Prisma na página Backup (login do Google, conta). */
  openPrisma(): Promise<void>;
  /** Abre a pasta do save no Explorer (o Prisma resolve o caminho portável). */
  openFolder(game: string): Promise<void>;
}

// shortcut: o provedor de exemplo responde tudo em memória; a ponte do prisma-link (S2) entra aqui,
// com `setSavesProvider`, sem mexer nas telas.
let current: SavesProvider | null = null;
const provider = () => (current ??= sampleSaves());

/** Troca quem responde (a ponte real, ou um provedor de teste). */
export function setSavesProvider(p: SavesProvider) {
  current = p;
}

export const SLOTS_MIN = 1;
export const SLOTS_MAX = 50;
export const SLOTS_DEFAULT = 10;

/** O limite que vale para o jogo. */
export const slotLimit = (g: Pick<SaveGame, "keep">, cfg: Pick<SaveConfig, "keepDefault">) => g.keep ?? cfg.keepDefault;

/** Os slots que ficam com o limite `n`: os `n` normais mais novos e os "Antes de restaurar". */
export function trimSlots(slots: readonly SaveSlot[], n: number): SaveSlot[] {
  const sorted = [...slots].sort((a, b) => b.at - a.at);
  let kept = 0;
  return sorted.filter((s) => s.beforeRestore || kept++ < n);
}

/** O registro de backup do jogo da biblioteca, pelo id ou, sem ele, pelo nome. */
export function saveOf(overview: SavesOverview | undefined, game: { id: number; name: string }): SaveGame | undefined {
  const list = overview?.games ?? [];
  // shortcut: o nome casa os jogos do exemplo com a biblioteca; a ponte real devolve o `gameId`.
  return list.find((g) => g.gameId === game.id) ?? list.find((g) => g.gameId === null && normalize(g.name) === normalize(game.name));
}

export const useSaves = () => useQuery({ queryKey: keys.saves, queryFn: () => provider().overview() });

export const useSaveSlots = (game: string | null) =>
  useQuery({
    queryKey: keys.saveSlots(game ?? ""),
    queryFn: () => provider().slots(game as string),
    enabled: game !== null,
  });

function useSavesMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => void qc.invalidateQueries({ queryKey: keys.savesAll }) });
}

export const useSaveBackup = () => useSavesMutation((game: string) => provider().backup(game));
export const useSaveRestore = () =>
  useSavesMutation(({ game, slot }: { game: string; slot: string }) => provider().restore(game, slot));
export const useSaveConfig = () => useSavesMutation((patch: Partial<SaveConfig>) => provider().setConfig(patch));
export const useSaveEnable = () => useSavesMutation((g: Parameters<SavesProvider["enable"]>[0]) => provider().enable(g));
export const useSaveGame = () =>
  useSavesMutation(({ game, ...patch }: { game: string } & Parameters<SavesProvider["setGame"]>[1]) =>
    provider().setGame(game, patch),
  );
export const openSavesPrisma = () => provider().openPrisma();
export const openSaveFolder = (game: string) => provider().openFolder(game);
export const useSavesEmulator = () =>
  useSavesMutation(({ id, ...patch }: { id: string; saves?: boolean; states?: boolean }) => provider().setEmulator(id, patch));
