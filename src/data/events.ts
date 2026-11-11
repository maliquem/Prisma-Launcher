import type { QueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { updateActivity } from "./activity";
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
      if (e.type === "refreshFinished") {
        updateActivity((s) => ({ ...s, refreshing: false, importing: [] }));
      }
      break;
    case "metadataUpdated":
    case "needsConfirmation":
    case "sessionStarted":
    case "sessionEnded":
      inv(keys.games);
      inv(keys.game(e.gameId));
      break;
    case "achievementsUpdated":
      inv(keys.achievements(e.gameId));
      inv(keys.games);
      break;
    case "capturesUpdated":
      inv(keys.captures(e.gameId));
      break;
    case "prismaChanged":
      inv(keys.prisma);
      break;
    case "refreshStarted":
      updateActivity((s) => ({ ...s, refreshing: true, importFailures: {} }));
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

/** Começa a ouvir `core-event`. Devolve a função que para de ouvir. */
export async function startCoreEvents(qc: QueryClient): Promise<() => void> {
  return listen<CoreEvent>("core-event", (ev) =>
    handleCoreEvent(qc, ev.payload),
  );
}
