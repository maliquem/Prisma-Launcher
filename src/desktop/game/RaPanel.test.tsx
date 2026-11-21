import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AchievementView, RaGameView, RaMatch } from "../../data/types";
import { setLang, t } from "../../data/i18n";

let match: RaMatch;
let items: AchievementView[];
const sonic: RaGameView = { id: 7, title: "Sonic", iconUrl: null, achievements: 12, points: 300 };
const sonic2: RaGameView = { id: 8, title: "Sonic 2", iconUrl: null, achievements: 1, points: 5 };

vi.mock("../../data/api", () => ({
  getAchievements: vi.fn(async () => ({ total: items.length, unlocked: 0, items })),
  raMatch: vi.fn(async () => match),
  raSearch: vi.fn(async () => [sonic, sonic2]),
  raSetGame: vi.fn(async () => {}),
  refreshAchievements: vi.fn(async () => {}),
}));
vi.mock("../../data/assets", () => ({ assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined) }));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import AchievementsSection from "./AchievementsSection";

const ach: AchievementView = {
  apiName: "1", name: "A", description: "d", hidden: false,
  iconPath: null, iconLockedPath: null, rarity: null, unlockedAt: null, softcore: false,
};

function show(id: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AchievementsSection id={id} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
  items = [ach];
  match = { state: "matched", console: "PlayStation", method: "title", game: sonic, candidates: [sonic] };
});

describe("painel do RetroAchievements na página do jogo", () => {
  it("mostra a origem e atualiza ao abrir a página", async () => {
    show(101);
    expect(await screen.findByText(/achado pelo título/)).toBeTruthy();
    await waitFor(() => expect(api.refreshAchievements).toHaveBeenCalledWith(101));
  });

  it("não atualiza de novo dentro de 10 minutos", async () => {
    const first = show(102);
    await waitFor(() => expect(api.refreshAchievements).toHaveBeenCalledTimes(1));
    first.unmount();
    show(102);
    await screen.findByText(/achado pelo título/);
    expect(api.refreshAchievements).toHaveBeenCalledTimes(1);
  });

  it("Trocar jogo abre o seletor e grava a escolha", async () => {
    show(103);
    fireEvent.click(await screen.findByText(t("ra.change")));
    fireEvent.click(await screen.findByText("Sonic 2"));
    await waitFor(() => expect(api.raSetGame).toHaveBeenCalledWith(103, 8));
  });

  it("ambíguo: pede para escolher, mesmo sem conquistas", async () => {
    items = [];
    match = { state: "ambiguous", console: "PlayStation", method: null, game: null, candidates: [sonic, sonic2] };
    show(104);
    expect(await screen.findByText(t("ra.ambiguous"))).toBeTruthy();
    expect(screen.getByRole("button", { name: t("ra.choose") })).toBeTruthy();
    expect(api.refreshAchievements).not.toHaveBeenCalled();
  });

  it("achado mas sem conquistas no site: mantém o Trocar jogo", async () => {
    items = [];
    match = { ...match, game: { ...sonic, achievements: 0 } };
    show(106);
    expect(await screen.findByText(t("ra.noAchievements"))).toBeTruthy();
    expect(screen.getByText(t("ra.change"))).toBeTruthy();
  });

  it("sem login (off): painel antigo, sem linha do RA", async () => {
    match = { state: "off", console: null, method: null, game: null, candidates: [] };
    show(105);
    expect(await screen.findByTestId("ach-count")).toBeTruthy();
    expect(screen.queryByText(t("ra.change"))).toBeNull();
    expect(api.refreshAchievements).not.toHaveBeenCalled();
  });
});
