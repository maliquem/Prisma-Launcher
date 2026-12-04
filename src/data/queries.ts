import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import * as api from "./api";
import type { ArtKind, Candidate, GameEditPatch, MetadataSource, MetadataState, SourceId, TermField } from "./types";
import { keys } from "./keys";
import { asAfkMode, SESSION_KEYS } from "./sessions";

// ---- Consultas ----

// A lista lida durante a abertura serve à montagem logo depois; passado isso, montar relê como sempre.
export const useGames = () =>
  useQuery({ queryKey: keys.games, queryFn: api.listGames, staleTime: 5_000 });

/**
 * Detalhe do jogo. Com `keepPrevious`, enquanto o novo id carrega, `data` continua sendo o do
 * jogo anterior: serve para a cor do jogo não piscar de volta à paleta da usuária na troca.
 */
export const useGame = (id: number | null, opts: { keepPrevious?: boolean } = {}) =>
  useQuery({
    queryKey: keys.game(id ?? -1),
    queryFn: () => api.getGame(id as number),
    enabled: id !== null,
    staleTime: 5_000,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
  });

/**
 * Página de um jogo ainda sem metadados: busca na hora. Com o alcance "só instalados" a fila deixa os
 * outros de fora; a resposta chega pelo evento `metadataUpdated`.
 */
export function useFetchMetadataOnOpen(id: number | null, state: MetadataState | undefined) {
  useEffect(() => {
    if (id !== null && state === "pending") api.fetchGameMetadata(id).catch(() => {});
  }, [id, state]);
}

export const useAchievements = (id: number | null) =>
  useQuery({
    queryKey: keys.achievements(id ?? -1),
    queryFn: () => api.getAchievements(id as number),
    enabled: id !== null,
    staleTime: 30_000,
  });

/** Qual jogo do RetroAchievements é este; só roda quando a página precisa (`enabled`). */
export const useRaMatch = (id: number | null, enabled = true) =>
  useQuery({
    queryKey: keys.raMatch(id ?? -1),
    queryFn: () => api.raMatch(id as number),
    enabled: enabled && id !== null,
    staleTime: 60_000,
    retry: false,
  });

/** Hardcore, softcore ou desligado no emulador do jogo; só roda quando o jogo tem conjunto do RA. */
export const useRaMode = (id: number, enabled: boolean) =>
  useQuery({
    queryKey: keys.raMode(id),
    queryFn: () => api.raMode(id),
    enabled,
    staleTime: 30_000,
    retry: false,
  });

export const useRaSearch = (id: number, text: string) =>
  useQuery({
    queryKey: ["raSearch", id, text],
    queryFn: () => api.raSearch(id, text),
    placeholderData: keepPreviousData,
  });

/** Fixa o jogo do RA (`0` = sem conquistas, `null` = automático); o core já refaz a busca. */
export function useRaSetGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; raId: number | null }) => api.raSetGame(v.id, v.raId),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: keys.raMatch(v.id) });
      void qc.invalidateQueries({ queryKey: keys.achievements(v.id) });
    },
  });
}

export const useAchievementHighlights = (limit: number) =>
  useQuery({
    queryKey: keys.achievementHighlights,
    queryFn: () => api.achievementHighlights(limit),
  });

export const usePcgw = (id: number | null) =>
  useQuery({
    queryKey: keys.pcgw(id ?? -1),
    queryFn: () => api.getGamePcgw(id as number),
    enabled: id !== null,
    staleTime: 30_000,
  });

export const useCaptures = (id: number | null) =>
  useQuery({
    queryKey: keys.captures(id ?? -1),
    queryFn: () => api.getCaptures(id as number),
    enabled: id !== null,
    staleTime: 10_000,
  });

export const usePrisma = () =>
  useQuery({ queryKey: keys.prisma, queryFn: api.prismaStatus, staleTime: 30_000 });

/**
 * Opções da barra do Prisma para o jogo; atualiza via `watch` (`prismaOptionsChanged`).
 * `refetchInterval` fica desligado por padrão (só usado como último recurso ou enquanto aguarda convite).
 */
export const usePrismaOptions = (gameId: number, enabled: boolean, refetchInterval: number | false = false) =>
  useQuery({
    queryKey: [...keys.prismaOptions, gameId],
    queryFn: () => api.prismaOptions(gameId),
    enabled,
    refetchInterval,
  });

/** Controles conectados e estado do mapeamento no Prisma (`controllers`, `controllers.mapping`). */
export const usePrismaControllers = (enabled: boolean, refetchInterval: number | false = 5000) =>
  useQuery({
    queryKey: keys.prismaControllers,
    queryFn: () => api.prismaControllers(),
    enabled,
    refetchInterval,
  });

export const useTags = () =>
  useQuery({ queryKey: keys.tags, queryFn: api.listTags });

export const useCollections = () =>
  useQuery({ queryKey: keys.collections, queryFn: api.listCollections });

export const useSmartLists = () =>
  useQuery({ queryKey: keys.smartLists, queryFn: api.listSmartLists });

export const useEmulators = () =>
  useQuery({ queryKey: keys.emulators, queryFn: api.listEmulators });

export const useEmulatorDefaults = () =>
  useQuery({ queryKey: keys.emulatorDefaults, queryFn: api.emulatorDefaults });

export const useRomFolders = () =>
  useQuery({ queryKey: keys.romFolders, queryFn: api.listRomFolders });

export const useEmulatorPlatforms = () =>
  useQuery({ queryKey: keys.emulatorPlatforms, queryFn: api.emulatorPlatforms });

/** O ícone do exe do emulador (caminho local), ou nulo para mostrar as iniciais. */
export const useEmulatorIcon = (exe: string) =>
  useQuery({
    queryKey: keys.emulatorIcon(exe),
    queryFn: () => api.emulatorIcon(exe),
    enabled: exe.trim() !== "",
    // Não Infinity: o exe pode ser atualizado com o launcher aberto.
    staleTime: 60_000,
  });

export const useCandidates = (id: number | null, enabled = true) =>
  useQuery({
    queryKey: keys.candidates(id ?? -1),
    queryFn: () => api.metadataCandidates(id as number),
    enabled: enabled && id !== null,
    staleTime: Infinity,
  });

/** "Buscar por outro nome" da Análise manual: os candidatos para `query`; vazio não busca. */
export const useCandidateSearch = (id: number, query: string) =>
  useQuery({
    queryKey: keys.candidateSearch(id, query),
    queryFn: () => api.metadataCandidates(id, query),
    enabled: query.trim() !== "",
    staleTime: Infinity,
  });

/** Configuração do núcleo; `data` é o valor gravado ou `fallback`. */
export function useSetting(key: string, fallback: string) {
  const q = useQuery({
    queryKey: keys.setting(key),
    queryFn: async () => (await api.getSetting(key)) ?? fallback,
    staleTime: Infinity,
  });
  return { ...q, value: q.data ?? fallback };
}

/** Como o tempo ausente (AFK) conta: descontado do jogado, ou mostrado à parte. */
export const useAfkMode = () => asAfkMode(useSetting(SESSION_KEYS.mode, "discount").value);

/** Lojas com jogos comprados e a conta de cada uma. */
export const useStoreStatus = () =>
  useQuery({ queryKey: keys.storeStatus, queryFn: api.storeStatus, staleTime: Infinity });

/** Entra numa loja pela janela do Prisma; depois a lista de lojas e a de jogos se releem. */
export function useStoreLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (store: SourceId) => api.storeLogin(store),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.storeStatus }),
  });
}

export const useStoreLogout = () =>
  useCoreMutation((store: SourceId) => api.storeLogout(store), (qc) => void qc.invalidateQueries({ queryKey: keys.storeStatus }));

/** Abre a instalação do jogo no app da loja; a biblioteca se atualiza quando ele aparece instalado. */
export const useInstallGame = () => useMutation({ mutationFn: (id: number) => api.installGame(id) });

export const useRefreshStores = () => useMutation({ mutationFn: () => api.refreshStores() });

/** Se há credencial guardada para a chave. Nunca lê o valor. */
export const useHasCredential = (key: string) =>
  useQuery({
    queryKey: keys.credential(key),
    queryFn: () => api.hasCredential(key),
    staleTime: Infinity,
  });

/** Estado do How Long to Beat (ligado, conta, fila). Atualiza pelo evento `hltb-changed`. */
export const useHltbStatus = () =>
  useQuery({ queryKey: keys.hltbStatus, queryFn: api.hltbStatus, staleTime: Infinity });

/** Tempos do jogo no How Long to Beat; `data` é `null` sem correspondência e só roda com a integração ligada. */
export function useHltbGame(id: number) {
  const enabled = useHltbStatus().data?.enabled === true;
  return useQuery({
    queryKey: keys.hltbGame(id),
    queryFn: () => api.hltbGame(id),
    enabled,
    staleTime: Infinity,
  });
}

/** Estado do Backloggd. Atualiza pelo evento `backloggd-changed`. */
export const useBackloggdStatus = () =>
  useQuery({ queryKey: keys.backloggdStatus, queryFn: api.backloggdStatus, staleTime: Infinity });

/** O slug do jogo no Backloggd, se já foi achado; só roda com a integração ligada. */
export function useBackloggdGame(id: number) {
  const enabled = useBackloggdStatus().data?.enabled === true;
  return useQuery({
    queryKey: keys.backloggdGame(id),
    queryFn: () => api.backloggdGame(id),
    enabled,
    staleTime: Infinity,
  });
}

/** Teto de `sessions_list`: o ano 2100. */
export const SESSIONS_UNTIL = 4_102_444_800;

/**
 * Todas as sessões (de um jogo, ou de todos com `null`); o período se filtra na tela, porque
 * sequência, recordes e mapa de calor olham a história inteira.
 */
export const useSessions = (gameId: number | null, enabled = true) =>
  useQuery({
    queryKey: keys.sessions(gameId),
    queryFn: () => api.sessionsList(0, SESSIONS_UNTIL, gameId),
    enabled,
  });

export const useSessionEvents = (gameId: number, from: number, to: number) =>
  useQuery({
    queryKey: keys.sessionEvents(gameId, from, to),
    queryFn: () => api.sessionEvents(gameId, from, to),
  });

// ---- Mutações (cada uma invalida o que muda) ----

type Invalidate = (qc: QueryClient) => void;

function useCoreMutation<V, R = unknown>(
  fn: (v: V) => Promise<R>,
  inv: Invalidate,
) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => inv(qc) });
}

const games = (qc: QueryClient) =>
  void qc.invalidateQueries({ queryKey: keys.games });
const gameAndList = (qc: QueryClient, id: number) => {
  games(qc);
  void qc.invalidateQueries({ queryKey: keys.game(id) });
};
const collections = (qc: QueryClient) => {
  games(qc);
  void qc.invalidateQueries({ queryKey: keys.collections });
};

export function useSetFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; on: boolean }) =>
      api.setFavorite(v.id, v.on),
    onSuccess: (_d, v) => gameAndList(qc, v.id),
  });
}

// Lojas da entrada: mudam a lista, os detalhes abertos e a contagem das coleções.
const entries = (qc: QueryClient) => {
  collections(qc);
  void qc.invalidateQueries({ queryKey: keys.gameAll });
};
export const useJoinGames = () =>
  useCoreMutation((v: { into: number; other: number }) => api.joinGames(v.into, v.other), entries);
export const useSeparateGame = () => useCoreMutation((id: number) => api.separateGame(id), entries);
export const useSetStoreOff = () =>
  useCoreMutation((v: { id: number; off: boolean }) => api.setStoreOff(v.id, v.off), entries);
export const useSetDefaultStore = () =>
  useCoreMutation((v: { entry: number; store: number | null }) => api.setDefaultStore(v.entry, v.store), entries);

const sessions = (qc: QueryClient) => {
  games(qc);
  void qc.invalidateQueries({ queryKey: keys.gameAll });
  void qc.invalidateQueries({ queryKey: keys.sessionsAll });
};
export const useSessionAdd = () =>
  useCoreMutation(
    (v: { gameId: number; startedAt: number; endedAt: number; note: string | null }) =>
      api.sessionAdd(v.gameId, v.startedAt, v.endedAt, v.note),
    sessions,
  );
export const useSessionEdit = () =>
  useCoreMutation(
    (v: { id: number; startedAt: number; endedAt: number; note: string | null }) =>
      api.sessionEdit(v.id, v.startedAt, v.endedAt, v.note),
    sessions,
  );
export const useSessionDelete = () => useCoreMutation((id: number) => api.sessionDelete(id), sessions);

export function useSetHidden() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; on: boolean }) => api.setHidden(v.id, v.on),
    onSuccess: (_d, v) => gameAndList(qc, v.id),
  });
}

/** Pastas e lojas que desinstalam, só enquanto o menu do jogo está aberto. */
export function useGameMenuInfo(id: number, enabled: boolean) {
  return useQuery({
    queryKey: keys.gameMenu(id),
    queryFn: () => api.gameMenuInfo(id),
    enabled,
    staleTime: 0,
  });
}

export function useRemoveGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.removeGame(id),
    onSuccess: () => {
      games(qc);
      void qc.invalidateQueries({ queryKey: keys.collections });
    },
  });
}

/** "Não é jogo · Ignorar". */
export function useIgnoreGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.ignoreGame(id),
    onSuccess: () => {
      games(qc);
      void qc.invalidateQueries({ queryKey: keys.collections });
      void qc.invalidateQueries({ queryKey: keys.ignored });
    },
  });
}

export const useIgnoredGames = () => useQuery({ queryKey: keys.ignored, queryFn: api.ignoredGames });

/**
 * "Voltar a mostrar" (e o Desfazer do Ignorar): tira da lista e atualiza a biblioteca para o jogo voltar.
 * Jogo manual não volta pela importação: com `exe`, é adicionado de novo.
 */
export function useUnignoreGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { source: string; sourceId: string; exe?: string; name?: string }) => {
      await api.unignoreGame(v.source, v.sourceId);
      if (v.source === "manual" && v.exe) await api.addManualGame(v.exe, v.name ?? null);
      else await api.refreshLibrary();
    },
    onSuccess: () => {
      games(qc);
      void qc.invalidateQueries({ queryKey: keys.ignored });
    },
  });
}

/** O "Sim" (ou a escolha) da Análise manual. */
export function useConfirmCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; candidate: Candidate }) => api.metadataConfirm(v.id, v.candidate),
    onSuccess: (_d, v) => {
      gameAndList(qc, v.id);
      void qc.invalidateQueries({ queryKey: keys.metadataQueue });
    },
  });
}

export function useSetOverride() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; key: string; value: string | null }) =>
      api.setOverride(v.id, v.key, v.value),
    onSuccess: (_d, v) => gameAndList(qc, v.id),
  });
}

export function useTagGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; name: string }) => api.tagGame(v.id, v.name),
    onSuccess: (_d, v) => {
      gameAndList(qc, v.id);
      void qc.invalidateQueries({ queryKey: keys.tags });
    },
  });
}

export function useUntagGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; name: string }) =>
      api.untagGame(v.id, v.name),
    onSuccess: (_d, v) => {
      gameAndList(qc, v.id);
      void qc.invalidateQueries({ queryKey: keys.tags });
    },
  });
}

export function useAddManualGame() {
  return useCoreMutation(
    (v: { exe: string; name?: string | null }) =>
      api.addManualGame(v.exe, v.name ?? null),
    games,
  );
}

export function useChooseCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; provider: string; providerId: string }) =>
      api.chooseCandidate(v.id, v.provider, v.providerId),
    onSuccess: (_d, v) => gameAndList(qc, v.id),
  });
}

const smartLists = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: keys.smartLists });

export const useSaveSmartList = () =>
  useCoreMutation(
    (v: { id: number | null; name: string; rules: string; sort: string }) =>
      api.saveSmartList(v.id, v.name, v.rules, v.sort),
    smartLists,
  );

export const useDeleteSmartList = () =>
  useCoreMutation((id: number) => api.deleteSmartList(id), smartLists);

const emulators = (qc: QueryClient) => {
  void qc.invalidateQueries({ queryKey: keys.emulators });
  void qc.invalidateQueries({ queryKey: keys.emulatorPlatforms });
  void qc.invalidateQueries({ queryKey: keys.emulatorDefaults });
};
const romFolders = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: keys.romFolders });

export const useSaveEmulator = () => useCoreMutation(api.saveEmulator, emulators);
export const useDeleteEmulator = () => useCoreMutation(api.deleteEmulator, emulators);
export const useSetEmulatorDefault = () =>
  useCoreMutation(
    (v: { platform: string; profile: number | null }) => api.setEmulatorDefault(v.platform, v.profile),
    emulators,
  );
export const useSaveRomFolder = () => useCoreMutation(api.saveRomFolder, romFolders);
export const useDeleteRomFolder = () =>
  useCoreMutation(api.deleteRomFolder, (qc) => {
    romFolders(qc);
    games(qc);
  });
export const useScanRoms = () =>
  useCoreMutation(api.scanRoms, (qc) => {
    romFolders(qc);
    games(qc);
  });

export const useCreateCollection = () =>
  useCoreMutation((name: string) => api.createCollection(name), collections);

export const useRenameCollection = () =>
  useCoreMutation(
    (v: { id: number; name: string }) => api.renameCollection(v.id, v.name),
    collections,
  );

export const useDeleteCollection = () =>
  useCoreMutation((id: number) => api.deleteCollection(id), (qc) => {
    collections(qc);
    void qc.invalidateQueries({ queryKey: keys.gameAll });
  });

export const useAddToCollection = () =>
  useCoreMutation(
    (v: { id: number; gameId: number }) =>
      api.addToCollection(v.id, v.gameId),
    (qc) => {
      collections(qc);
      void qc.invalidateQueries({ queryKey: keys.gameAll });
    },
  );

export const useRemoveFromCollection = () =>
  useCoreMutation(
    (v: { id: number; gameId: number }) =>
      api.removeFromCollection(v.id, v.gameId),
    (qc) => {
      collections(qc);
      void qc.invalidateQueries({ queryKey: keys.gameAll });
    },
  );

export function useSetSetting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: string; value: string }) =>
      api.setSetting(v.key, v.value),
    onSuccess: (_d, v) =>
      void qc.invalidateQueries({ queryKey: keys.setting(v.key) }),
  });
}

export const useRefreshLibrary = () =>
  useMutation({ mutationFn: () => api.refreshLibrary() });

/** A fila de metadados; só consulta com o popover aberto, e o evento `metadataQueueChanged` a refaz. */
export const useMetadataQueue = (enabled: boolean) =>
  useQuery({ queryKey: keys.metadataQueue, queryFn: api.metadataQueue, enabled });

/** Apagar os metadados e rebuscar: os jogos voltam para a fila e o contador da barra recomeça. */
export const useClearMetadata = () =>
  useCoreMutation(() => api.clearMetadata(), (qc) => {
    games(qc);
    void qc.invalidateQueries({ queryKey: keys.metadataQueue });
  });

export const useRequeueMissingMetadata = () =>
  useCoreMutation(() => api.requeueMissingMetadata(), (qc) => {
    games(qc);
    void qc.invalidateQueries({ queryKey: keys.metadataQueue });
  });

/** Chave nova ou removida muda o que os provedores devolvem: a lista de candidatos é refeita. */
function credentialChanged(qc: QueryClient, key: string) {
  void qc.invalidateQueries({ queryKey: keys.credential(key) });
  void qc.invalidateQueries({ queryKey: keys.candidatesAll });
}

export function useSetCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { key: string; value: string }) =>
      api.setCredential(v.key, v.value),
    onSuccess: (_d, v) => credentialChanged(qc, v.key),
  });
}

export function useClearCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => api.clearCredential(key),
    onSuccess: (_d, key) => credentialChanged(qc, key),
  });
}

// ---- Editar jogo ----

export const useGameEdit = (id: number | null) =>
  useQuery({
    queryKey: keys.gameEdit(id ?? -1),
    queryFn: () => api.getGameEdit(id as number),
    enabled: id !== null,
    // O rascunho parte desta leitura: não relê por baixo da edição.
    staleTime: Infinity,
  });

/** Salva o rascunho; relê o jogo, a lista, a edição, as ações e os termos (podem ter surgido novos). */
export function useSaveGameEdit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; patch: GameEditPatch }) => api.saveGameEdit(v.id, v.patch),
    onSuccess: (_d, v) => {
      gameAndList(qc, v.id);
      void qc.invalidateQueries({ queryKey: keys.gameEdit(v.id) });
      void qc.invalidateQueries({ queryKey: keys.playActions(v.id) });
      void qc.invalidateQueries({ queryKey: keys.termsAll });
      void qc.invalidateQueries({ queryKey: keys.tags });
      void qc.invalidateQueries({ queryKey: keys.collections });
    },
  });
}

export const useTerms = (field: TermField) =>
  useQuery({ queryKey: keys.terms(field), queryFn: () => api.listTerms(field) });

/** Prévia de "Baixar metadados": só lê, nada é gravado. */
export const useMetadataPreview = () =>
  useMutation({
    mutationFn: (v: {
      id: number;
      sources: MetadataSource[];
      picks?: Partial<Record<MetadataSource, string>>;
    }) => api.fetchMetadataPreview(v.id, v.sources, v.picks),
  });

export const useArtSearch = (id: number, kind: ArtKind, enabled: boolean) =>
  useQuery({
    queryKey: keys.artSearch(id, kind),
    queryFn: () => api.searchArt(id, kind),
    enabled,
    staleTime: Infinity,
  });

export const usePlayActions = (id: number | null) =>
  useQuery({
    queryKey: keys.playActions(id ?? -1),
    queryFn: () => api.listPlayActions(id as number),
    enabled: id !== null,
  });

/** Arte da tela de edição: aplica na hora (não espera o Salvar) e recarrega jogo, lista e edição. */
export function useArtChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; run: () => Promise<void> }) => v.run(),
    onSuccess: (_d, v) => {
      gameAndList(qc, v.id);
      void qc.invalidateQueries({ queryKey: keys.gameEdit(v.id) });
    },
  });
}

/** Largura e altura de uma imagem local. */
export const useArtInfo = (path: string | null) =>
  useQuery({
    queryKey: ["artInfo", path],
    queryFn: () => api.artInfo(path!),
    enabled: !!path,
    staleTime: Infinity,
  });
