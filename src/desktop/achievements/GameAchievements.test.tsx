import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { AchievementView, GameSummary } from "../../data/types";

const item = (apiName: string, name: string): AchievementView => ({
  apiName, name, description: "", hidden: false, iconPath: null, iconLockedPath: null, rarity: null,
  unlockedAt: 100, softcore: false,
});

vi.mock("../../data/api", () => ({
  getSetting: vi.fn(async () => null),
  getGame: vi.fn(async () => ({ art: {} })),
  getAchievements: vi.fn(async () => ({ total: 2, unlocked: 2, items: [item("a", "Primeira luz"), item("b", "Farol")] })),
}));
vi.mock("../../data/assets", () => ({ assetUrl: () => undefined }));

import GameAchievements from "./GameAchievements";

describe("GameAchievements", () => {
  it("com uma conquista pedida (linha do tempo das sessões), o foco vai nela", async () => {
    const game = { id: 1, name: "Hollow Tide", source: "steam", coverThumb: null } as unknown as GameSummary;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GameAchievements game={game} target="b" onOpenPage={() => {}} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText("Farol").closest("li")).toHaveFocus());
  });
});
