import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { AchievementsView, GameSummary } from "../../data/types";

const achievements: AchievementsView = {
  total: 2,
  unlocked: 1,
  items: [
    { apiName: "a1", name: "Primeiro passo", description: "d1", hidden: false, iconPath: null, iconLockedPath: null, rarity: 3.2, unlockedAt: 1_700_000_000, softcore: false },
    { apiName: "a2", name: "Escondida", description: "segredo", hidden: true, iconPath: null, iconLockedPath: null, rarity: 40, unlockedAt: null, softcore: false },
  ],
};
const game = (id: number, name: string, unlocked: number, total: number) =>
  ({ id, name, source: "steam", coverThumb: null, iconThumb: null, bannerThumb: null, achievements: { unlocked, total } }) as unknown as GameSummary;
const games = [game(1, "Alfa", 1, 2), game(2, "Beta", 2, 2)];

vi.mock("../../data/api", () => ({
  getAchievements: vi.fn(async () => achievements),
  getGame: vi.fn(async () => null),
}));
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

beforeEach(() => setLang("pt-BR"));

describe("Conquistas (TV)", () => {
  test("do menu: cartão abre o jogo, RB troca o filtro, A revela secreta, B volta à visão geral e depois sai", async () => {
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

    act(() => void focus.act("next"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Escondida/ })).toBeNull());

    act(() => void focus.act("back"));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Alfa" })).toBeNull());
    await waitFor(() => expect(focus.focused?.textContent).toContain("Alfa"));
    expect(onBack).not.toHaveBeenCalled();
    act(() => void focus.act("back"));
    expect(onBack).toHaveBeenCalled();
  });

  test("da página do jogo: RT troca de jogo e B volta direto à página", async () => {
    const onBack = mount(1);
    expect(await screen.findByRole("heading", { name: "Alfa" })).toBeInTheDocument();
    await waitFor(() => expect(focus.focused).not.toBeNull());
    act(() => void focus.act("nextGame"));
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

  test("mouse: clicar num filtro escolhe ele", async () => {
    mount(1);
    expect(await screen.findByRole("heading", { name: "Alfa" })).toBeInTheDocument();
    const chip = (re: RegExp) => screen.getAllByRole("button").find((b) => b.classList.contains("tv-achip") && re.test(b.textContent ?? ""))!;
    fireEvent.click(chip(/^bloqueadas/i));
    expect(chip(/^bloqueadas/i)).toHaveAttribute("aria-pressed", "true");
    expect(chip(/^todas/i)).toHaveAttribute("aria-pressed", "false");
  });
});
