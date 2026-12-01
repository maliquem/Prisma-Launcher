/**
 * Backup de saves (mock 2026-11-28, direção A "Cofre"). O Prisma faz o backup e a restauração; o
 * Launcher só pede, pelo `prisma-link` (capacidade `saves`; pedidos `SaveBackup`, `SaveSync`,
 * `SaveSlots`, `SaveRestore`, `SaveConfig` e `SaveStatus`, contrato da S1 de 2026-11-28). As telas só
 * falam com `SavesProvider` pelos hooks daqui; quem responde é a ponte (`savesBridge`), e nos testes o exemplo em memória.
 */
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { keys } from "./keys";
import type { SourceId } from "./types";
import { normalize } from "../desktop/library";
import { savesBridge } from "./savesBridge";

/** Nome legível da fonte para o campo `source` do backup de saves. */
export const SOURCE_LABEL: Partial<Record<SourceId, string>> = {
  steam: "Steam",
  gog: "GOG",
  epic: "Epic",
  xbox: "Xbox",
  manual: "PC",
  recomp: "Recomp",
};

/** Como o Prisma está para o backup: sem Prisma, sem conta do Google, função Backup desligada no Prisma, ou pronto. */
export type SavesBridge = "noPrisma" | "noLogin" | "disabled" | "ready";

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
  /** Nome dado pela pessoa (`label`); `null` mostra só a data e a hora. Fica no Drive, vale em todo PC. */
  label: string | null;
  /** Fixo (`pinned`): a rotação nunca apaga e não conta nos N. */
  pinned: boolean;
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
  /** Modo próprio do Steam Cloud (só jogos da Steam); `null` usa o geral. */
  steamMode: SteamMode | null;
  /**
   * Quando o Prisma desligou o Steam Cloud deste jogo; `null` = ligado ou não é Steam.
   * shortcut: a ponte manda só `steam_cloud_off: bool`; sem a data, preencher com a hora em que o Launcher viu, até ela mandar.
   */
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
  /** O emulador tem pasta de save state (Cemu, Ryujinx, Eden, Xenia não têm; Snes9x e Flycast guardam junto dos saves). */
  hasStates: boolean;
  /** De onde lê, como aparece para a usuária; vazio: o emulador guarda ao lado da ROM e a pasta é escolhida à mão. */
  dir: string;
  last: SaveStamp | null;
  /**
   * Quem subiu o save state mais novo e com qual versão do emulador; `null` sem state no Drive.
   * Ponte (contrato 5.5.5): `SaveState::Done.state_from` no fim do SaveSync e do SaveBackup do emulador;
   * o provider guarda o último. `null` também com Prisma antigo; `version` vazio: o Launcher de lá não
   * mandou. Os pedidos levam `SaveEmulator.version` (a versão daqui, como o Launcher mostra).
   */
  stateFrom: { pc: string; version: string } | null;
  // shortcut: o Prisma não lista arquivos de emulador nesta versão; a ponte lê a pasta local (sem o PC).
  files: SaveFile[];
}

/**
 * Steam Cloud nos jogos da Steam com backup:
 * - `together`: o Steam Cloud fica ligado e sincroniza; o backup só guarda versões e nunca troca o
 *   save sozinho. Restaurar (com a Steam fechada, senão `steam_open`) desliga o Steam Cloud do jogo;
 *   o Prisma religa na próxima vez que a Steam estiver fechada, e a Steam sobe o save restaurado.
 * - `launcherOnly`: o Steam Cloud fica desligado; antes de abrir, o save mais novo (Drive ou PC) vale.
 * Jogos fora da Steam funcionam sempre como `launcherOnly`.
 */
export type SteamMode = "together" | "launcherOnly"; // ponte: "together" | "launcher_only" ("general" = null)

/** Configuração geral. `pc` e `keepDefault` são do Prisma; as outras duas ficam só no Launcher. */
export interface SaveConfig {
  pc: string;
  /** Slots por jogo, 1 a 50. */
  keepDefault: number;
  /** Sincroniza antes de abrir; não vale nos jogos da Steam em `together` (a Steam sincroniza). */
  syncBeforeLaunch: boolean;
  steamMode: SteamMode;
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
  /** O Prisma sabe baixar um slot (o Hello trouxe a cap `saves.download`); Prisma velho não responde ao pedido. */
  canDownload: boolean;
  /** A versão do Prisma conectado, para o aviso de atualizar (vazia: sem Prisma). */
  prismaVersion: string;
  /** Prisma aberto sem o backup (`bridge: noPrisma`): a versão dele e se fala outro protocolo. `null`: não instalado. */
  oldPrisma: { version: string; mismatch: boolean } | null;
  config: SaveConfig;
  games: SaveGame[];
  emulators: SaveEmulator[];
  /** Jogos encontrados no Drive (`SaveGames`) ainda não configurados neste PC. */
  driveGames: string[];
}

/** O modo que vale para o jogo; `null` fora da Steam. */
export const steamModeOf = (g: Pick<SaveGame, "source" | "steamMode">, c: Pick<SaveConfig, "steamMode">): SteamMode | null =>
  g.source === "Steam" ? (g.steamMode ?? c.steamMode) : null;

/** Códigos do `Failed{code, reason}` (`prisma_link::fail`). */
export type SaveFailCode = "no_login" | "drive" | "not_found" | "steam_open" | "invalid" | "failed" | "not_supported" | "busy" | "disabled";

/** Falha de um pedido de saves. O `reason` do Prisma é detalhe em português, só para o log: a tela usa o `code`. */
export class SaveError extends Error {
  constructor(
    readonly code: SaveFailCode,
    reason: string = code,
  ) {
    super(reason);
  }
}

/**
 * Arquivos do save que faltam na pasta e o Steam Cloud guarda: a Steam os baixa de volta, sem aviso, ao abrir
 * o jogo. Contrato 5.5.5: `steam_back` no `done` do `SaveRestore` e no `Reply::SaveConfig` (a troca que religa
 * o Steam Cloud); ausente = vazio. Num jogo vêm só os nomes; na troca geral, `"<jogo>: <arquivo>"`.
 */
export type SteamBack = string[];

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
  /**
   * `SaveSlots{game}` (~4 s): do mais novo para o mais velho. Também lê o N do Drive, então vem antes das
   * configurações do jogo (a resposta do `SaveConfig` traz o último N lido).
   */
  slots(game: string): Promise<SaveSlot[]>;
  /** `SaveBackup`: o slot novo, ou `null` se o save é igual ao último. Passou do limite, o mais velho vai para a lixeira do Drive. */
  backup(game: string): Promise<SaveSlot | null>;
  /**
   * `SaveRestore`: troca a pasta pelo slot e devolve o slot "Antes de restaurar". Jogo da Steam em
   * `together`: o Prisma desliga o Steam Cloud do jogo e religa quando a Steam fechar de novo.
   * `steamBack`: `SaveState::Done.steam_back` (só em `together`; ausente = vazio).
   */
  restore(game: string, slot: string): Promise<{ before: SaveSlot; steamBack: SteamBack }>;
  /**
   * `SaveSlotEdit{game, slot, label?, pinned?}` (um `SaveJob`, ~2,5 s): nome e fixo de um slot. Aqui `label: null`
   * apaga; na ponte isso vai como `label: ""` (ausente ou `null` lá = não mexe). Mais de 60 letras volta `invalid`.
   */
  setSlot(game: string, slot: string, patch: { label?: string | null; pinned?: boolean }): Promise<void>;
  /** `SaveSync`: antes de abrir o jogo (só em `launcherOnly`). Escolha no `ask`: manter este PC = `backup`; usar o outro = `restore`. */
  sync(game: string): Promise<SaveSyncAnswer>;
  /**
   * `SaveDownload{game, slot, dest}` (um `SaveJob`): copia o .zip do slot para a pasta `dest` (absoluta, que existe) e
   * devolve o caminho gravado (`path` do `done`). O Prisma dá o nome `<jogo> - <slot sem .zip>.zip` e nunca grava por
   * cima (` (2)`, ` (3)`...). Só baixa: não mexe no save nem nos slots. Só com `canDownload`.
   */
  download(game: string, slot: string, dest: string): Promise<string>;
  /** `SaveConfig` sem alvo, mais o que fica só no Launcher. O `keepDefault` fica no Drive (vale em todos os PCs). */
  setConfig(patch: Partial<SaveConfig>): Promise<SteamBack>;
  /** `SaveConfig{target, on: true}`: faz o 1º slot; em `launcherOnly`, desliga o Steam Cloud do jogo. */
  enable(game: { name: string; gameId: number | null; source: string; savePath: string | null }): Promise<void>;
  /**
   * `SaveConfig{target, on?, keep?}` (`keep: null` volta ao geral), a pasta e o modo do Steam Cloud
   * (`steamMode: null` volta ao geral; o Prisma liga ou desliga o Steam Cloud do jogo). Desligar não apaga os slots.
   * Contrato 5.5.5: o N fica no Drive e vale em todos os PCs (sem login, só neste); `keep` vai num `SaveConfig`
   * sozinho, senão o `job` é o do ligar e a falha do N some. `on: false` em jogo da Steam abre um `Align` que religa
   * o Steam Cloud: o `steam_open` dele não é falha daqui (o Prisma refaz com a Steam fechada), a promessa resolve.
   */
  setGame(
    game: string,
    patch: { on?: boolean; keep?: number | null; savePath?: string; steamMode?: SteamMode | null },
  ): Promise<SteamBack>;
  /** Saves e save states de um emulador (a lista fica no Launcher); `dir` troca a pasta que ele lê. */
  setEmulator(id: string, patch: { saves?: boolean; states?: boolean; dir?: string }): Promise<void>;
  /** Ponte: `SaveBackup { target: Emulator }` (sobe o que mudou na pasta do emulador). */
  /** Envia agora os arquivos do emulador que mudaram. */
  backupEmulator(id: string): Promise<void>;
  /** Ponte: `SaveSync { target: Emulator }` antes de abrir um jogo dele (baixa os arquivos mais novos do Drive). */
  syncEmulator(id: string): Promise<void>;
  /** Abre o Prisma na página Backup (login do Google, conta). */
  openPrisma(): Promise<void>;
  /** Abre a pasta do save no Explorer (o Prisma resolve o caminho portável). */
  openFolder(game: string): Promise<void>;
}

// A ponte do prisma-link; os testes trocam pelo exemplo (`sampleSaves`) com `setSavesProvider`.
let current: SavesProvider | null = null;
const provider = () => (current ??= savesBridge());

/** O resumo fora do React (o aviso de versão do save state ao abrir um jogo de emulador). */
export const savesOverview = () => provider().overview();

/** Troca quem responde (a ponte real, ou um provedor de teste). */
export function setSavesProvider(p: SavesProvider) {
  current = p;
}

export const SLOTS_MIN = 1;
// Teto do contrato (SaveConfig.keep): um N maior gravado por outro PC não é cortado aqui.
export const SLOTS_MAX = 1000;
export const SLOTS_DEFAULT = 10;

/** O limite que vale para o jogo. */
export const slotLimit = (g: Pick<SaveGame, "keep">, cfg: Pick<SaveConfig, "keepDefault">) => g.keep ?? cfg.keepDefault;

/** Os slots que ficam com o limite `n`: os `n` normais mais novos e os "Antes de restaurar". */
export function trimSlots(slots: readonly SaveSlot[], n: number): SaveSlot[] {
  const sorted = [...slots].sort((a, b) => b.at - a.at);
  let kept = 0;
  return sorted.filter((s) => s.beforeRestore || s.pinned || kept++ < n);
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** Ordem da lista: os fixos no topo em ordem alfabética (os sem nome depois, do mais novo), e o resto do mais novo para o mais velho. */
export function orderSlots(slots: readonly SaveSlot[]): SaveSlot[] {
  return [...slots].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.pinned && (a.label || b.label)) {
      if (!a.label || !b.label) return a.label ? -1 : 1;
      const c = byName.compare(a.label, b.label);
      if (c) return c;
    }
    return b.at - a.at;
  });
}

export const LABEL_MAX = 60;
/** O nome como vai para a ponte: sem espaço nas pontas, até {@link LABEL_MAX}; vazio apaga (`null`). */
export const cleanLabel = (raw: string): string | null => raw.trim().slice(0, LABEL_MAX) || null;

/** O registro de backup do jogo da biblioteca, pelo id ou, sem ele, pelo nome. */
export function saveOf(overview: SavesOverview | undefined, game: { id: number; name: string }): SaveGame | undefined {
  const list = overview?.games ?? [];
  // O nome casa os jogos do exemplo e os ligados sem id (pela página Saves) com a biblioteca.
  return list.find((g) => g.gameId === game.id) ?? list.find((g) => g.gameId === null && normalize(g.name) === normalize(game.name));
}

/**
 * O backup que sincroniza antes de abrir (o de fechar vale para todo jogo com pasta): ligado, com pasta e fora do `together` (lá a Steam
 * sincroniza). Jogo fora da Steam conta como `launcherOnly`.
 */
export function launchSave(o: SavesOverview | undefined, game: { id: number; name: string }): SaveGame | undefined {
  if (o?.bridge !== "ready") return undefined;
  const s = saveOf(o, game);
  return s && s.state !== "nopath" && steamModeOf(s, o.config) !== "together" ? s : undefined;
}

export const savesQuery = { queryKey: keys.saves, queryFn: () => provider().overview() };
export function useSaves() {
  const q = useQuery(savesQuery);
  const disabled = q.data?.bridge === "disabled";
  const refetch = q.refetch;
  useEffect(() => {
    if (!disabled) return;
    const onFocus = () => void refetch();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [disabled, refetch]);
  return q;
}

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
export const useSaveSlotEdit = () =>
  useSavesMutation(({ game, slot, ...patch }: { game: string; slot: string; label?: string | null; pinned?: boolean }) =>
    provider().setSlot(game, slot, patch),
  );
export const useSaveConfig = () => useSavesMutation((patch: Partial<SaveConfig>) => provider().setConfig(patch));
export const useSaveEnable = () => useSavesMutation((g: Parameters<SavesProvider["enable"]>[0]) => provider().enable(g));
export const useSaveGame = () =>
  useSavesMutation(({ game, ...patch }: { game: string } & Parameters<SavesProvider["setGame"]>[1]) =>
    provider().setGame(game, patch),
  );
export const syncSave = (game: string) => provider().sync(game);
export const backupSave = (game: string) => provider().backup(game);
export const restoreSave = (game: string, slot: string) => provider().restore(game, slot);
export const downloadSlot = (game: string, slot: string, dest: string) => provider().download(game, slot, dest);
export const openSavesPrisma = () => provider().openPrisma();
export const openSaveFolder = (game: string) => provider().openFolder(game);
export const useSavesEmulator = () =>
  useSavesMutation(({ id, ...patch }: { id: string; saves?: boolean; states?: boolean; dir?: string }) => provider().setEmulator(id, patch));
export const syncEmuSave = (id: string) => provider().syncEmulator(id);
export const backupEmuSave = (id: string) => provider().backupEmulator(id);
export const useSaveEmuBackup = () => useSavesMutation((id: string) => provider().backupEmulator(id));
