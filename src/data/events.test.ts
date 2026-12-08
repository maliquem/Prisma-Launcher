import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActivity, resetActivity } from "./activity";
import { GAMES_BATCH_MS, handleCoreEvent, refreshPrismaOnFocus, seedActivity } from "./events";
import type { CoreEvent, PrismaStatus } from "./types";

const status: PrismaStatus = {
  installed: true,
  connected: true,
  protocolMismatch: false,
  appVersion: "0.16.0",
  caps: [],
};

function invalidated(e: CoreEvent): unknown[][] {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  handleCoreEvent(qc, e);
  return spy.mock.calls.map((c) => [...(c[0]?.queryKey as unknown[])]);
}

describe("refreshPrismaOnFocus", () => {
  it("relê as opções do Prisma quando a janela volta ao foco, até parar", () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const stop = refreshPrismaOnFocus(qc);
    window.dispatchEvent(new Event("focus"));
    expect(spy).toHaveBeenCalledWith({ queryKey: ["prismaOptions"] });
    stop();
    window.dispatchEvent(new Event("focus"));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("não relê no foco quando o Prisma avisa sozinho (watch)", () => {
    const qc = new QueryClient();
    qc.setQueryData(["prisma"], { ...status, caps: ["watch"] });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const stop = refreshPrismaOnFocus(qc);
    window.dispatchEvent(new Event("focus"));
    expect(spy).not.toHaveBeenCalled();
    stop();
  });
});

describe("handleCoreEvent: invalidações", () => {
  beforeEach(resetActivity);

  it.each<[CoreEvent, unknown[][]]>([
    [{ type: "libraryChanged" }, [["games"], ["game"], ["sessions"]]],
    [{ type: "refreshFinished" }, [["games"], ["game"], ["sessions"]]],
    [{ type: "metadataUpdated", gameId: 4 }, [["game", 4], ["candidates", 4]]],
    [{ type: "needsConfirmation", gameId: 4 }, [["game", 4], ["candidates", 4]]],
    [{ type: "metadataQueueChanged" }, [["metadataQueue"]]],
    [{ type: "storesFinished", added: 2 }, [["storeStatus"], ["setting", "stores.last_run"]]],
    [{ type: "storeFailed", store: "epic", code: "session_expired" }, [["storeStatus"]]],
    [{ type: "sessionStarted", gameId: 4 }, [["games"], ["game"], ["sessions"]]],
    [{ type: "sessionEnded", gameId: 4, seconds: 60 }, [["games"], ["game"], ["sessions"]]],
    [
      { type: "achievementsUpdated", gameId: 4 },
      [["achievements", 4], ["achievementHighlights"]],
    ],
    [{ type: "capturesUpdated", gameId: 4 }, [["captures", 4]]],
    [{ type: "prismaChanged", status }, [["prisma"], ["prismaOptions"], ["prismaControllers"], ["prismaFiles"]]],
    [{ type: "prismaChanged", status: { ...status, connected: false } }, [["prisma"]]],
    [{ type: "prismaOptionsChanged", gameId: 4 }, [["prismaOptions", 4]]],
    [{ type: "prismaOptionsChanged", gameId: 0 }, [["prismaOptions"], ["prismaControllers"]]],
    [{ type: "prismaFilesChanged" }, [["prismaFiles"]]],
  ])("%j", (e, expected) => {
    expect(invalidated(e)).toEqual(expected);
  });

  it.each<CoreEvent>([
    { type: "importStarted", source: "steam" },
    { type: "importFinished", source: "steam", count: 3 },
    { type: "importFailed", source: "gog", code: "io" },
    { type: "refreshStarted" },
    { type: "launchTimedOut", gameId: 4 },
  ])("não invalida nada: %j", (e) => {
    expect(invalidated(e)).toEqual([]);
  });
});

describe("handleCoreEvent: lista agrupada", () => {
  it("uma rajada de eventos relê a lista uma vez, no fim da janela", () => {
    vi.useFakeTimers();
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const games = () => spy.mock.calls.filter((c) => c[0]?.queryKey?.[0] === "games").length;
    for (let id = 1; id <= 50; id++) handleCoreEvent(qc, { type: "metadataUpdated", gameId: id });
    handleCoreEvent(qc, { type: "achievementsUpdated", gameId: 2 });
    expect(games()).toBe(0);
    vi.advanceTimersByTime(GAMES_BATCH_MS);
    expect(games()).toBe(1);
    // Uma releitura imediata cancela a que estava na fila.
    handleCoreEvent(qc, { type: "metadataUpdated", gameId: 3 });
    handleCoreEvent(qc, { type: "libraryChanged" });
    vi.advanceTimersByTime(GAMES_BATCH_MS);
    expect(games()).toBe(2);
    vi.useRealTimers();
  });
});

describe("handleCoreEvent: atividade", () => {
  beforeEach(resetActivity);

  it("acompanha a atualização e as importações", () => {
    const qc = new QueryClient();
    handleCoreEvent(qc, { type: "refreshStarted" });
    handleCoreEvent(qc, { type: "importStarted", source: "steam" });
    expect(getActivity().refreshing).toBe(true);
    expect(getActivity().importing).toEqual(["steam"]);
    handleCoreEvent(qc, { type: "importFinished", source: "steam", count: 12 });
    handleCoreEvent(qc, { type: "importFailed", source: "gog", code: "io" });
    expect(getActivity().importing).toEqual([]);
    expect(getActivity().importCounts.steam).toBe(12);
    expect(getActivity().importFailures.gog).toBe("io");
    handleCoreEvent(qc, { type: "refreshFinished" });
    expect(getActivity().refreshing).toBe(false);
  });

  it("acompanha o progresso das conquistas e zera as falhas ao recomeçar", () => {
    const qc = new QueryClient();
    handleCoreEvent(qc, { type: "achievementsProgress", done: 0, total: 3 });
    handleCoreEvent(qc, { type: "achievementsProgress", done: 2, total: 3 });
    expect(getActivity().achievements).toEqual({ done: 2, total: 3 });
    handleCoreEvent(qc, { type: "prismaDownloadProgress", got: 5, total: 10 });
    expect(getActivity().prismaDownload).toEqual({ got: 5, total: 10 });
    handleCoreEvent(qc, { type: "achievementsFinished", updated: 1, failed: 1 });
    expect(getActivity().achievements).toBeNull();
    expect(getActivity().achievementsFailed).toBe(1);
    handleCoreEvent(qc, { type: "achievementsProgress", done: 0, total: 3 });
    expect(getActivity().achievementsFailed).toBe(0);
  });

  it("acompanha a atualização das lojas e guarda a falha de cada uma", () => {
    const qc = new QueryClient();
    handleCoreEvent(qc, { type: "storeFailed", store: "gog", code: "network" });
    handleCoreEvent(qc, { type: "storesStarted" });
    expect(getActivity().storesRefreshing).toBe(true);
    expect(getActivity().storeFailures).toEqual({});
    handleCoreEvent(qc, { type: "storeFailed", store: "epic", code: "session_expired" });
    expect(getActivity().storeFailures).toEqual({ epic: "session_expired" });
    handleCoreEvent(qc, { type: "storesFinished", added: 3 });
    expect(getActivity().storesRefreshing).toBe(false);
  });

  it("guarda o jogo cujo lançamento demorou, sem repetir", () => {
    const qc = new QueryClient();
    handleCoreEvent(qc, { type: "launchTimedOut", gameId: 4 });
    handleCoreEvent(qc, { type: "launchTimedOut", gameId: 4 });
    expect(getActivity().launchTimedOut).toEqual([4]);
  });
});

describe("seedActivity: atualização que começou antes de a janela ouvir", () => {
  beforeEach(resetActivity);

  function deferred() {
    let resolve!: (v: { refreshing: boolean }) => void;
    const promise = new Promise<{ refreshing: boolean }>((r) => (resolve = r));
    return { promise, resolve };
  }

  it("semeia 'atualizando' com o retrato do núcleo", async () => {
    await seedActivity(() => Promise.resolve({ refreshing: true }));
    expect(getActivity().refreshing).toBe(true);
    handleCoreEvent(new QueryClient(), { type: "refreshFinished" });
    expect(getActivity().refreshing).toBe(false);
  });

  it("fim que chega antes da resposta vence o retrato antigo", async () => {
    const d = deferred();
    const seeding = seedActivity(() => d.promise);
    handleCoreEvent(new QueryClient(), { type: "refreshFinished" });
    d.resolve({ refreshing: true });
    await seeding;
    expect(getActivity().refreshing).toBe(false);
  });

  it("fim que chega depois da resposta solta o estado", async () => {
    const d = deferred();
    const seeding = seedActivity(() => d.promise);
    d.resolve({ refreshing: true });
    await seeding;
    expect(getActivity().refreshing).toBe(true);
    handleCoreEvent(new QueryClient(), { type: "refreshFinished" });
    expect(getActivity().refreshing).toBe(false);
  });

  it("início que chega antes da resposta vence um retrato parado", async () => {
    const d = deferred();
    const seeding = seedActivity(() => d.promise);
    handleCoreEvent(new QueryClient(), { type: "refreshStarted" });
    d.resolve({ refreshing: false });
    await seeding;
    expect(getActivity().refreshing).toBe(true);
  });

  it("falha na leitura não muda nada", async () => {
    await seedActivity(() => Promise.reject(new Error("fora do Tauri")));
    expect(getActivity().refreshing).toBe(false);
  });
});
