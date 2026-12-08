import type { QueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getLibraryActivity, listGames } from "./api";
import { refreshMark, seedRefreshing, setRefreshing, updateActivity } from "./activity";
import { keys } from "./keys";
import { setRunning } from "./running";
import type { CoreEvent, LaunchSaveNotices, PrismaStatus, SaveConflict } from "./types";

/** Janela em que os pedidos de reler a lista inteira viram um só. */
export const GAMES_BATCH_MS = 500;
const pendingGames = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();

/**
 * Relê a lista de jogos no fim da janela: uma varredura de metadados ou conquistas manda um
 * evento por jogo, e cada um relendo milhares de linhas trava a biblioteca.
 */
function invGamesSoon(qc: QueryClient): void {
  if (pendingGames.has(qc)) return;
  pendingGames.set(
    qc,
    setTimeout(() => {
      pendingGames.delete(qc);
      void qc.invalidateQueries({ queryKey: keys.games });
    }, GAMES_BATCH_MS),
  );
}

/** Uma sessão abriu, fechou, ganhou AFK ou foi editada: os tempos jogados mudam junto. */
export function handleSessionChanged(qc: QueryClient): void {
  for (const queryKey of [keys.sessionsAll, keys.games, keys.gameAll]) void qc.invalidateQueries({ queryKey });
}

/** O overlay não roda `startCoreEvents`: só escuta as sessões, para o cartão Sessão reler o AFK. */
export function listenSessionChanged(qc: QueryClient): () => void {
  const off = listen("session-changed", () => handleSessionChanged(qc));
  return () => void off.then((f) => f());
}

/** O overlay não roda `startCoreEvents`: escuta eventos do núcleo (`prismaChanged`, `prismaOptionsChanged`, saves) sem polling. */
export function listenOverlayCoreEvents(qc: QueryClient): () => void {
  const off = listen<CoreEvent>("core-event", ({ payload: e }) => handleCoreEvent(qc, e)).catch(() => () => {});
  return () => void off.then((f) => f());
}

/** Falha do backup de saves ao fechar o jogo no núcleo: o aviso na tela ouve isto. */
export function listenSavesBackupFailed(cb: (err: { code: string; reason: string }) => void): () => void {
  const off = listen<CoreEvent>("core-event", ({ payload: e }) => {
    if (e.type === "savesBackupFailed") cb({ code: e.code, reason: e.reason });
  }).catch(() => () => {});
  return () => void off.then((f) => f());
}

/** Conflito pendente deixado por um atalho a frio antes da WebView montar. */
export function takeLaunchConflict(): Promise<SaveConflict | null> {
  return invoke<SaveConflict | null>("take_launch_conflict").catch(() => null);
}

/** Avisos de sync deixados por um atalho a frio antes da WebView montar. */
export function takeLaunchNotices(): Promise<LaunchSaveNotices | null> {
  return invoke<LaunchSaveNotices | null>("take_launch_notices").catch(() => null);
}

/** Erro de lançamento deixado por um atalho a frio antes da WebView montar. */
export function takeLaunchError(): Promise<unknown | null> {
  return invoke<unknown | null>("take_launch_error").catch(() => null);
}

/** Aplica um evento do núcleo: invalida as consultas afetadas e atualiza a atividade. */
export function handleCoreEvent(qc: QueryClient, e: CoreEvent): void {
  const inv = (queryKey: readonly unknown[]) => {
    if (queryKey === keys.games) {
      // Releitura imediata cobre a que estava na fila.
      clearTimeout(pendingGames.get(qc));
      pendingGames.delete(qc);
    }
    void qc.invalidateQueries({ queryKey });
  };

  switch (e.type) {
    case "libraryChanged":
    case "refreshFinished":
      // Sem id: a lista e todos os detalhes abertos.
      inv(keys.games);
      inv(keys.gameAll);
      inv(keys.sessionsAll);
      if (e.type === "refreshFinished") setRefreshing(false);
      break;
    case "metadataUpdated":
    case "needsConfirmation":
      invGamesSoon(qc);
      inv(keys.game(e.gameId));
      // A busca de metadados rodou de novo: a lista guardada de candidatos ficou velha.
      inv(keys.candidates(e.gameId));
      break;
    case "metadataQueueChanged":
      inv(keys.metadataQueue);
      break;
    case "sessionStarted":
    case "sessionEnded":
      setRunning(e.gameId, e.type === "sessionStarted");
      inv(keys.games);
      // A sessão é da loja (linha); a entrada aberta pode ter outro id.
      inv(keys.gameAll);
      inv(keys.sessionsAll);
      break;
    case "achievementsUpdated":
      inv(keys.achievements(e.gameId));
      invGamesSoon(qc);
      inv(keys.achievementHighlights);
      break;
    case "achievementsProgress":
      updateActivity((s) => ({
        ...s,
        achievements: { done: e.done, total: e.total },
        achievementsFailed: e.done === 0 ? 0 : s.achievementsFailed,
      }));
      break;
    case "achievementsFinished":
      updateActivity((s) => ({ ...s, achievements: null, achievementsFailed: e.failed }));
      break;
    case "prismaDownloadProgress":
      updateActivity((s) => ({ ...s, prismaDownload: { got: e.got, total: e.total } }));
      break;
    case "capturesUpdated":
      inv(keys.captures(e.gameId));
      break;
    case "pcgwChanged":
      inv(keys.pcgw(e.gameId));
      // O wiki pode ter dito que o jogo é DX9: o aviso do overlay relê.
      inv(["graphics-api", e.gameId]);
      break;
    case "prismaChanged":
      inv(keys.prisma);
      if (e.status.connected) {
        inv(keys.prismaOptions);
        inv(keys.prismaControllers);
        inv(keys.prismaFiles);
      }
      break;
    case "savesChanged":
      inv(keys.savesAll);
      break;
    case "prismaOptionsChanged":
      if (e.gameId) {
        inv([...keys.prismaOptions, e.gameId]);
      } else {
        // exe == "": mudança global (energia, perfil de controle, gravação ao vivo).
        inv(keys.prismaOptions);
        inv(keys.prismaControllers);
      }
      break;
    case "prismaFilesChanged":
      inv(keys.prismaFiles);
      break;
    case "refreshStarted":
      setRefreshing(true);
      break;
    case "importStarted":
      updateActivity((s) => ({
        ...s,
        importing: [...s.importing.filter((x) => x !== e.source), e.source],
      }));
      break;
    case "importFinished":
      updateActivity((s) => ({
        ...s,
        importing: s.importing.filter((x) => x !== e.source),
        importCounts: { ...s.importCounts, [e.source]: e.count },
      }));
      break;
    case "importFailed":
      updateActivity((s) => ({
        ...s,
        importing: s.importing.filter((x) => x !== e.source),
        importFailures: { ...s.importFailures, [e.source]: e.code },
      }));
      break;
    case "storesStarted":
      updateActivity((s) => ({ ...s, storesRefreshing: true, storeFailures: {} }));
      break;
    case "storesFinished":
      updateActivity((s) => ({ ...s, storesRefreshing: false }));
      inv(keys.storeStatus);
      inv(keys.setting("stores.last_run"));
      break;
    case "storeFailed":
      updateActivity((s) => ({ ...s, storeFailures: { ...s.storeFailures, [e.store]: e.code } }));
      // Sessão vencida: a loja passa a aparecer como desconectada.
      inv(keys.storeStatus);
      break;
    case "launchTimedOut":
      updateActivity((s) => ({
        ...s,
        launchTimedOut: [
          ...s.launchTimedOut.filter((g) => g !== e.gameId),
          e.gameId,
        ],
      }));
      break;
  }
}

/**
 * Lê uma vez o que já roda no núcleo e semeia a atividade. Chame depois de começar a ouvir:
 * a atualização de abertura emite `refreshStarted` antes de a janela ouvir.
 */
export async function seedActivity(
  read: () => Promise<{ refreshing: boolean }> = getLibraryActivity,
): Promise<void> {
  const mark = refreshMark();
  try {
    const now = await read();
    seedRefreshing(now.refreshing, mark);
  } catch {
    // Sem o retrato, os eventos seguintes ainda corrigem o estado.
  }
}

/**
 * Prisma antigo, sem `watch`, não avisa das opções mudadas no app dele: relê ao voltar para o
 * launcher. Com `watch` o aviso chega como `prismaOptionsChanged`.
 */
export function refreshPrismaOnFocus(qc: QueryClient): () => void {
  const on = () => {
    if (qc.getQueryData<PrismaStatus>(keys.prisma)?.caps.includes("watch")) return;
    void qc.invalidateQueries({ queryKey: keys.prismaOptions });
  };
  window.addEventListener("focus", on);
  return () => window.removeEventListener("focus", on);
}

/** Começa a ouvir `core-event` e semeia a atividade. Devolve a função que para de ouvir. */
export async function startCoreEvents(qc: QueryClient): Promise<() => void> {
  const stop = await listen<CoreEvent>("core-event", (ev) =>
    handleCoreEvent(qc, ev.payload),
  );
  // Um fim de atualização entre a primeira leitura da lista e o `listen` se perderia: relê a lista
  // quando o retrato chegar. É também a leitura que o app encontra pronta ao montar depois da abertura.
  void seedActivity()
    .then(() => qc.fetchQuery({ queryKey: keys.games, queryFn: listGames }))
    .catch(() => {});
  // How Long to Beat: conta, fila ou tempos mudaram.
  const stopHltb = await listen("hltb-changed", () => void qc.invalidateQueries({ queryKey: keys.hltbAll }));
  const stopBackloggd = await listen("backloggd-changed", () =>
    void qc.invalidateQueries({ queryKey: keys.backloggdAll }),
  );
  const stopSessions = await listen("session-changed", () => handleSessionChanged(qc));
  const stopFocus = refreshPrismaOnFocus(qc);
  return () => {
    stop();
    stopHltb();
    stopBackloggd();
    stopSessions();
    stopFocus();
  };
}
