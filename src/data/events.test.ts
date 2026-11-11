import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActivity, resetActivity } from "./activity";
import { handleCoreEvent } from "./events";
import type { CoreEvent, PrismaStatus } from "./types";

const status: PrismaStatus = {
  installed: true,
  connected: true,
  appVersion: "0.16.0",
  caps: [],
};

function invalidated(e: CoreEvent): unknown[][] {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  handleCoreEvent(qc, e);
  return spy.mock.calls.map((c) => [...(c[0]?.queryKey as unknown[])]);
}

describe("handleCoreEvent: invalidações", () => {
  beforeEach(resetActivity);

  it.each<[CoreEvent, unknown[][]]>([
    [{ type: "libraryChanged" }, [["games"], ["game"]]],
    [{ type: "refreshFinished" }, [["games"], ["game"]]],
    [{ type: "metadataUpdated", gameId: 4 }, [["games"], ["game", 4]]],
    [{ type: "needsConfirmation", gameId: 4 }, [["games"], ["game", 4]]],
    [{ type: "sessionStarted", gameId: 4 }, [["games"], ["game", 4]]],
    [{ type: "sessionEnded", gameId: 4, seconds: 60 }, [["games"], ["game", 4]]],
    [{ type: "achievementsUpdated", gameId: 4 }, [["achievements", 4], ["games"]]],
    [{ type: "capturesUpdated", gameId: 4 }, [["captures", 4]]],
    [{ type: "prismaChanged", status }, [["prisma"]]],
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

  it("guarda o jogo cujo lançamento demorou, sem repetir", () => {
    const qc = new QueryClient();
    handleCoreEvent(qc, { type: "launchTimedOut", gameId: 4 });
    handleCoreEvent(qc, { type: "launchTimedOut", gameId: 4 });
    expect(getActivity().launchTimedOut).toEqual([4]);
  });
});
