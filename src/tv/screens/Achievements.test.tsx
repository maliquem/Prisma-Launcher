import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { AchievementsView, GameSummary } from "../../data/types";

const two: AchievementsView = {
  total: 2,
  unlocked: 1,
  items: [
    { apiName: "a1", name: "Primeiro passo", description: "d1", hidden: false, iconPath: null, iconLockedPath: null, rarity: 3.2, unlockedAt: 1_700_000_000, softcore: false },
    { apiName: "a2", name: "Escondida", description: "segredo", hidden: true, iconPath: null, iconLockedPath: null, rarity: 40, unlockedAt: null, softcore: false },
  ],
};
let achievements = two;
/** `n` conquistas `a0`…; com `unlockedEven`, as pares desbloqueadas (a maior primeiro em Recentes). */
const many = (n: number, unlockedEven = false): AchievementsView => {
  const items = Array.from({ length: n }, (_, i) => ({
    apiName: `a${i}`, name: `Item ${i}`, description: "", hidden: false, iconPath: null, iconLockedPath: null,
    rarity: null, unlockedAt: unlockedEven && i % 2 === 0 ? 1000 + i : null, softcore: false,
  }));
  return { total: n, unlocked: items.filter((a) => a.unlockedAt !== null).length, items };
};
const game = (id: number, name: string, unlocked: number, total: number) =>
  ({ id, name, source: "steam", coverThumb: null, iconThumb: null, bannerThumb: null, achievements: { unlocked, total } }) as unknown as GameSummary;
const games = [game(1, "Alfa", 1, 2), game(2, "Beta", 2, 2)];

vi.mock("../../data/api", () => ({
  getAchievements: vi.fn(async () => achievements),
  getGame: vi.fn(async () => null),
}));
vi.mock("../../data/assets", () => ({ assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined) }));
vi.mock("../../desktop/LibraryContext", () => ({ useLibrary: () => ({ games }) }));

import { setLang } from "../../data/i18n";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { Achievements } from "./Achievements";

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}
function mount(startGame: number | null) {
  const onBack = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FocusProvider>
        <Grab />
        <Achievements startGame={startGame} onBack={onBack} />
      </FocusProvider>
    </QueryClientProvider>,
  );
  return onBack;
}

beforeEach(() => {
  setLang("pt-BR");
  achievements = two;
  // Grade de 800 px de altura: o virtualizador monta umas 5 fileiras de 4.
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 800 });
});
afterEach(() => vi.restoreAllMocks());

/** Layout falso da grade para o motor de foco: 4 colunas de 260 px, fileiras onde o virtualizador as pôs. */
function layout() {
  const rect = (x: number, y: number, w: number, h: number) =>
    ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON() {} }) as DOMRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const grid = this.closest<HTMLElement>(".tv-atiles");
    if (this === grid) return rect(0, 0, 1040, 800);
    const row = this.closest<HTMLElement>(".tv-atiles-row");
    if (!grid || !row || !this.classList.contains("tv-at")) return rect(0, 0, 0, 0);
    const y = Number(/translateY\((-?[\d.]+)px\)/.exec(row.style.transform)?.[1] ?? 0) - grid.scrollTop;
    return rect([...row.children].indexOf(this) * 260, y, 236, 236);
  });
  // O `reveal` do foco rola a grade; o virtualizador ouve o evento.
  HTMLElement.prototype.scrollBy = function (this: HTMLElement, o?: ScrollToOptions | number) {
    if (typeof o === "object") this.scrollTop += o.top ?? 0;
    this.dispatchEvent(new Event("scroll"));
  } as HTMLElement["scrollBy"];
}
/** Desce enquanto houver para onde; devolve quantos passos deu. */
function downToEnd() {
  let steps = 0;
  for (let moved = true; moved && steps < 100; ) {
    act(() => void (moved = focus.move("down")));
    if (moved) steps++;
  }
  return steps;
}

describe("Conquistas (TV)", () => {
  test("do menu: cartão abre o jogo, Y troca o filtro, A revela secreta, B volta à visão geral e depois sai", async () => {
    const onBack = mount(null);
    // Visão geral: maior porcentagem primeiro, foco no primeiro cartão.
    await waitFor(() => expect(focus.focused?.textContent).toContain("Beta"));
    act(() => focus.setFocus(screen.getByText("Alfa").closest("button")));
    act(() => void focus.act("confirm"));
    expect(await screen.findByRole("heading", { name: "Alfa" })).toBeInTheDocument();

    const secret = await screen.findByText("Conquista oculta");
    act(() => focus.setFocus(secret.closest("button")));
    act(() => void focus.act("confirm"));
    expect(await screen.findAllByText("Escondida")).not.toHaveLength(0);

    act(() => void focus.act("filters"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Escondida/ })).toBeNull());

    act(() => void focus.act("back"));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Alfa" })).toBeNull());
    await waitFor(() => expect(focus.focused?.textContent).toContain("Alfa"));
    expect(onBack).not.toHaveBeenCalled();
    act(() => void focus.act("back"));
    expect(onBack).toHaveBeenCalled();
  });

  test("da página do jogo: RB troca de jogo e B volta direto à página", async () => {
    const onBack = mount(1);
    expect(await screen.findByRole("heading", { name: "Alfa" })).toBeInTheDocument();
    await waitFor(() => expect(focus.focused).not.toBeNull());
    act(() => void focus.act("next"));
    expect(await screen.findByRole("heading", { name: "Beta" })).toBeInTheDocument();
    await waitFor(() => expect(focus.focused?.isConnected).toBe(true));
    act(() => void focus.act("back"));
    expect(onBack).toHaveBeenCalled();
  });

  test("trocar a ordem leva o foco ao primeiro item sem recriar a grade", async () => {
    mount(1);
    const first = (await screen.findAllByText("Primeiro passo")).map((e) => e.closest("button.tv-at")).find(Boolean)!;
    await waitFor(() => expect(focus.focused).toBe(first));
    act(() => focus.setFocus(screen.getByText("Conquista oculta", { selector: ".tv-at b" }).closest("button")));
    act(() => void focus.act("details"));
    expect(focus.focused).toBe(first);
    expect(first.isConnected).toBe(true);
  });

  test("grade virtualizada: o direcional chega ao último item", async () => {
    achievements = many(30);
    layout();
    mount(1);
    await waitFor(() => expect(focus.focused?.dataset.api).toBe("a0"));
    expect(document.querySelectorAll(".tv-at").length).toBeLessThan(30);
    // 30 itens em 4 colunas: 8 fileiras, 7 passos para baixo até a28, e a29 à direita.
    expect(downToEnd()).toBe(7);
    expect(focus.focused?.dataset.api).toBe("a28");
    act(() => void focus.move("right"));
    expect(focus.focused?.dataset.api).toBe("a29");
    expect(focus.focused?.isConnected).toBe(true);
  });

  test("grade virtualizada: filtrar lá embaixo leva o foco ao primeiro do filtro", async () => {
    achievements = many(40, true);
    layout();
    mount(1);
    // Recentes: as desbloqueadas (pares) primeiro, a maior data na frente.
    await waitFor(() => expect(focus.focused?.dataset.api).toBe("a38"));
    downToEnd();
    expect(document.querySelector<HTMLElement>(".tv-atiles")!.scrollTop).toBeGreaterThan(1000);
    act(() => void focus.act("filters"));
    await waitFor(() => expect(focus.focused?.dataset.api).toBe("a38"));
    expect([...document.querySelectorAll(".tv-at")].every((t) => !t.classList.contains("is-locked"))).toBe(true);
    act(() => void focus.act("filters"));
    await waitFor(() => expect(focus.focused?.dataset.api).toBe("a1"));
    expect([...document.querySelectorAll(".tv-at")].every((t) => t.classList.contains("is-locked"))).toBe(true);
  });

  test("mouse: clicar num filtro escolhe ele", async () => {
    mount(1);
    expect(await screen.findByRole("heading", { name: "Alfa" })).toBeInTheDocument();
    const chip = (re: RegExp) => screen.getAllByRole("button").find((b) => b.classList.contains("tv-achip") && re.test(b.textContent ?? ""))!;
    fireEvent.click(chip(/^bloqueadas/i));
    expect(chip(/^bloqueadas/i)).toHaveAttribute("aria-pressed", "true");
    expect(chip(/^todas/i)).toHaveAttribute("aria-pressed", "false");
  });

  test("ícone bloqueado sem iconLockedPath cai no iconPath e onError oculta imagem quebrada", async () => {
    achievements = {
      total: 1,
      unlocked: 0,
      items: [
        { apiName: "a1", name: "Bloqueada", description: "d", hidden: false, iconPath: "C:\\ok.png", iconLockedPath: null, rarity: 10, unlockedAt: null, softcore: false },
      ],
    };
    mount(1);
    const tile = await waitFor(() => {
      const el = document.querySelector<HTMLElement>(".tv-at[data-api=a1]");
      expect(el).not.toBeNull();
      return el!;
    });
    const img = tile.querySelector("img")!;
    expect(img).toBeInTheDocument();
    fireEvent.error(img);
    expect(tile.querySelector("img")).toBeNull();
  });
});
