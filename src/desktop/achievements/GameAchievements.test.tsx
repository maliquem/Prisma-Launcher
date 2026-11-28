import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";
import type { AchievementsView, AchievementView, GameSummary } from "../../data/types";

const item = (apiName: string, name: string, unlockedAt: number | null = 100): AchievementView => ({
  apiName, name, description: "", hidden: false, iconPath: null, iconLockedPath: null, rarity: null,
  unlockedAt, softcore: false,
});
// 60 conquistas, as pares desbloqueadas: com 3 colunas, bem mais que cabe na tela.
const many = (): AchievementsView => {
  const items = Array.from({ length: 60 }, (_, i) => item(`a${i}`, `Item ${i}`, i % 2 ? null : 1000 - i));
  return { total: 60, unlocked: 30, items };
};
let view: AchievementsView;

vi.mock("../../data/api", () => ({
  getSetting: vi.fn(async () => null),
  getGame: vi.fn(async () => ({ art: {} })),
  getAchievements: vi.fn(async () => view),
}));
vi.mock("../../data/assets", () => ({ assetUrl: () => undefined }));

import { getAchievements } from "../../data/api";
import GameAchievements from "./GameAchievements";

function mount(target: string | null = null) {
  const game = { id: 1, name: "Hollow Tide", source: "steam", coverThumb: null } as unknown as GameSummary;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GameAchievements game={game} target={target} onOpenPage={() => {}} />
    </QueryClientProvider>,
  );
}
const tiles = () => [...document.querySelectorAll<HTMLElement>(".achp-tile")];

beforeEach(() => {
  setLang("pt-BR");
  view = { total: 2, unlocked: 2, items: [item("a", "Primeira luz"), item("b", "Farol")] };
  // O jsdom não tem layout: 1040 px de largura (3 colunas), 800 de altura, fileiras de 104, conteúdo alto o bastante
  // para rolar (sem scrollHeight o virtualizador prende a rolagem em 0); rolar muda o scrollTop.
  for (const [k, v] of [["clientWidth", 1040], ["clientHeight", 800], ["offsetHeight", 104], ["scrollHeight", 5000]] as const)
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
  HTMLElement.prototype.scrollTo = function (this: HTMLElement, o?: ScrollToOptions | number) {
    if (typeof o === "object" && o.top !== undefined) this.scrollTop = o.top;
    this.dispatchEvent(new Event("scroll"));
  } as HTMLElement["scrollTo"];
});

describe("GameAchievements", () => {
  it("com uma conquista pedida (linha do tempo das sessões), o foco vai nela", async () => {
    mount("b");
    await waitFor(() => expect(screen.getByText("Farol").closest("[role=listitem]")).toHaveFocus());
  });

  it("conquista pedida fora da tela: a grade rola até ela e foca", async () => {
    view = many();
    mount("a59");
    await waitFor(() => expect(screen.getByText("Item 59").closest("[role=listitem]")).toHaveFocus());
  });

  it("dados que demoram a chegar ainda entram com a animação na primeira tela", async () => {
    vi.mocked(getAchievements).mockImplementationOnce(() => new Promise((r) => setTimeout(() => r(view), 500)));
    mount();
    await waitFor(() => expect(tiles().length).toBeGreaterThan(0), { timeout: 2000 });
    expect(tiles().some((t) => t.classList.contains("no-enter"))).toBe(false);
  });

  it("virtualizada: só monta o que cabe, e o filtro troca o que aparece", async () => {
    view = many();
    mount();
    await waitFor(() => expect(tiles().length).toBeGreaterThan(0));
    expect(tiles().length).toBeLessThan(60);
    fireEvent.click(screen.getByRole("radio", { name: /^bloqueadas/i }));
    await waitFor(() => expect(tiles().every((t) => t.classList.contains("is-locked"))).toBe(true));
    expect(tiles().length).toBeGreaterThan(0);
    // A primeira da tela é a primeira bloqueada na ordem (Recentes: as bloqueadas vêm na ordem original).
    expect(tiles()[0].dataset.api).toBe("a1");
  });
});
