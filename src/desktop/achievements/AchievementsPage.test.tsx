import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";
import type { GameSummary } from "../../data/types";

function game(id: number, name: string): GameSummary {
  return {
    id, source: "steam", sourceId: String(id), name, installDir: "C:/Games", launch: { kind: "uri", uri: "x" },
    installed: true, hidden: false, favorite: false, addedAt: 0, lastPlayed: null, metadataState: "done",
    playtimeSecs: 0, tags: [], collections: [], coverThumb: null, iconThumb: null, bannerThumb: null,
    genres: [], platforms: [], year: null, developer: null, achievements: { total: 10, unlocked: 5 },
  };
}

const games = [game(1, "Hollow Tide"), game(2, "Ember Court")];

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => games),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  achievementHighlights: vi.fn(async () => ({ recent: [{ gameId: 1 }] })),
}));
vi.mock("./GameAchievements", () => ({ default: ({ game: g }: { game: GameSummary }) => <div data-testid="detail">{g.name}</div> }));

import { LibraryProvider } from "../LibraryContext";
import AchievementsPage from "./AchievementsPage";

function renderPage(initialId?: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LibraryProvider>
        <AchievementsPage onOpenPage={() => {}} initialId={initialId} />
      </LibraryProvider>
    </QueryClientProvider>,
  );
}

describe("aba Conquistas", () => {
  beforeEach(() => setLang("pt-BR"));

  it("sem jogo pedido, abre no jogo da conquista mais recente", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId("detail").textContent).toBe("Hollow Tide"));
  });

  it("com jogo pedido (Ir para › Conquistas), abre já nele", async () => {
    renderPage(2);
    await waitFor(() => expect(screen.getByTestId("detail").textContent).toBe("Ember Court"));
    expect(screen.getByRole("button", { name: /Ember Court/ }).getAttribute("aria-pressed")).toBe("true");
  });
});
