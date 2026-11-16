import type { QueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { getLibraryActivity } from "./api";
import { refreshMark, seedRefreshing, setRefreshing, updateActivity } from "./activity";
import { keys } from "./keys";
import type { CoreEvent } from "./types";

/** Aplica um evento do núcleo: invalida as consultas afetadas e atualiza a atividade. */
export function handleCoreEvent(qc: QueryClient, e: CoreEvent): void {
  const inv = (queryKey: readonly unknown[]) =>
    void qc.invalidateQueries({ queryKey });

  switch (e.type) {
    case "libraryChanged":
    case "refreshFinished":
      // Sem id: a lista e todos os detalhes abertos.
      inv(keys.games);
      inv(keys.gameAll);
      if (e.type === "refreshFinished") setRefreshing(false);
      break;
    case "metadataUpdated":
    case "needsConfirmation":
      inv(keys.games);
      inv(keys.game(e.gameId));
      // A busca de metadados rodou de novo: a lista guardada de candidatos ficou velha.
      inv(keys.candidates(e.gameId));
      break;
    case "sessionStarted":
    case "sessionEnded":
      inv(keys.games);
      inv(keys.game(e.gameId));
      break;
    case "achievementsUpdated":
      inv(keys.achievements(e.gameId));
      inv(keys.games);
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
    case "prismaChanged":
      inv(keys.prisma);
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

/** Começa a ouvir `core-event` e semeia a atividade. Devolve a função que para de ouvir. */
export async function startCoreEvents(qc: QueryClient): Promise<() => void> {
  const stop = await listen<CoreEvent>("core-event", (ev) =>
    handleCoreEvent(qc, ev.payload),
  );
  // Um fim de atualização entre a primeira leitura da lista e o `listen` se perderia:
  // relê a lista quando o retrato chegar.
  void seedActivity().then(() => qc.invalidateQueries({ queryKey: keys.games }));
  return stop;
}
