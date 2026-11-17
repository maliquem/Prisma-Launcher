import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameSummary } from "../../data/types";

let games: GameSummary[] = [];
vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => games),
  getGame: vi.fn(async () => ({ art: {}, text: {} })),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  launchGame: vi.fn(async () => {}),
}));
vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { LibraryProvider } from "../../desktop/LibraryContext";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { Home } from "./Home";

const game = (id: number, name: string, extra: Partial<GameSummary> = {}): GameSummary =>
  ({
    id,
    name,
    source: "steam",
    sourceId: String(id),
    installDir: "",
    launch: { kind: "url", url: "" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 0,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 0,
    tags: [],
    collections: [],
    coverThumb: null,
    iconThumb: null,
    genres: [],
    platforms: [],
    year: null,
    developer: null,
    ...extra,
  }) as GameSummary;

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}

function mount(onOpenGame = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <LibraryProvider>
        <FocusProvider>
          <Grab />
          <Home onOpenGame={onOpenGame} onOpenAchievements={vi.fn()} />
        </FocusProvider>
      </LibraryProvider>
    </QueryClientProvider>,
  );
  return onOpenGame;
}

const card = (id: number) => document.querySelector<HTMLElement>(`[data-g="${id}"]`)!;

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  games = [game(1, "Alpha", { lastPlayed: 100, favorite: true }), game(2, "Beta", { lastPlayed: 50 })];
});

describe("Início da tela cheia", () => {
  test("A no cartão inicia o jogo", async () => {
    mount();
    await waitFor(() => expect(card(2)).toBeTruthy());
    act(() => focus.setFocus(card(2)));
    act(() => void focus.act("confirm"));
    expect(api.launchGame).toHaveBeenCalledWith(2);
  });

  test("X no cartão abre detalhes", async () => {
    const onOpen = mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    act(() => void focus.act("details"));
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  test("biblioteca vazia mostra o texto", async () => {
    games = [];
    mount();
    expect(await screen.findByText("Nenhum jogo por aqui ainda.")).toBeInTheDocument();
    expect(document.querySelector("[data-g]")).toBeNull();
  });

  test("RB troca de seção", async () => {
    mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    expect(screen.getByRole("tab", { name: "Início" })).toHaveAttribute("aria-selected", "true");
    act(() => void focus.act("next"));
    expect(screen.getByRole("tab", { name: "Biblioteca" })).toHaveAttribute("aria-selected", "true");
  });

  test("Amigos é uma aba depois de Capturas", async () => {
    mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    act(() => void focus.act("prev"));
    expect(screen.getByRole("tab", { name: "Amigos" })).toHaveAttribute("aria-selected", "true");
  });
});
