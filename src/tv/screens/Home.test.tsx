import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameSummary } from "../../data/types";

let games: GameSummary[] = [];
let prismaStatusMock = { installed: false, connected: false, appVersion: null as string | null, caps: [] as string[], protocolMismatch: false };
let prismaControllersMock = { pads: [] as { name: string; link: string; battery: number | null; charging: boolean; wired: boolean; rateHz: number | null; p99Us: number | null }[], pad: null };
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
  prismaStatus: vi.fn(async () => prismaStatusMock),
  prismaControllers: vi.fn(async () => prismaControllersMock),
}));
vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { LibraryProvider } from "../../desktop/LibraryContext";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { InputProvider } from "../input/useInput";
import { Home, libraryRows } from "./Home";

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
    bannerThumb: null,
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

const card = (id: number) => document.querySelector<HTMLElement>(`.tv-card[data-g="${id}"]`)!;

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  prismaStatusMock = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
  prismaControllersMock = { pads: [], pad: null };
  games = [game(1, "Alpha", { lastPlayed: 100, favorite: true }), game(2, "Beta", { lastPlayed: 50 })];
});

describe("Início da tela cheia", () => {
  test("o destaque traz a faixa de dados sem rótulo acima", async () => {
    mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    await waitFor(() => expect(document.querySelector(".tv-hero .band-meta")).not.toBeNull());
    expect(document.querySelector(".tv-hero .tv-brow .band-stats")).toHaveTextContent("TEMPO TOTAL");
    expect(document.querySelector(".tv-hero .tv-read")).toBeNull();
  });

  test("lista \"jogado nos últimos N dias\" aparece no Início", async () => {
    const now = Math.floor(Date.now() / 1000);
    games = [game(1, "Alpha", { lastPlayed: now - 3600 }), game(2, "Beta", { lastPlayed: now - 30 * 86400 })];
    vi.mocked(api.listSmartLists).mockResolvedValueOnce([
      { id: 5, name: "Na semana", rules: JSON.stringify({ v: 1, playedWithinDays: 7 }), sort: "name_asc", createdAt: 0 },
    ]);
    mount();
    const row = await screen.findByRole("region", { name: "Na semana" });
    expect([...row.querySelectorAll<HTMLElement>(".tv-card")].map((c) => c.dataset.g)).toEqual(["1"]);
  });

  test("Coleções: uma fileira por coleção com os jogos dela; a vazia some", async () => {
    games = [game(1, "Alpha", { collections: [10, 11] }), game(2, "Beta", { collections: [10] }), game(3, "Gama")];
    vi.mocked(api.listCollections).mockResolvedValueOnce(
      [10, 11, 12].map((id) => ({ id, name: `Col ${id}`, gameCount: 0 })),
    );
    mount();
    fireEvent.click(screen.getByRole("tab", { name: "Coleções" }));
    await screen.findByRole("region", { name: "Col 10" });
    const rows = [...document.querySelectorAll<HTMLElement>(".tv-row")].map((r) => [
      r.getAttribute("aria-label"),
      [...r.querySelectorAll<HTMLElement>(".tv-card")].map((c) => c.dataset.g),
    ]);
    expect(rows).toEqual([
      ["Col 10", ["1", "2"]],
      ["Col 11", ["1"]],
    ]);
  });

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

  test("cartão largo usa o banner e cai na capa sem ele; o estreito fica na capa", async () => {
    games = [
      game(1, "Alpha", { lastPlayed: 100, favorite: true, coverThumb: "c1.jpg", bannerThumb: "b1.jpg" }),
      game(2, "Beta", { lastPlayed: 50, coverThumb: "c2.jpg" }),
    ];
    mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    const src = (sel: string) => document.querySelector<HTMLImageElement>(`${sel} img`)?.getAttribute("src");
    expect(src('.tv-card.wide[data-g="1"]')).toBe("asset://b1.jpg");
    expect(src('.tv-card.wide[data-g="2"]')).toBe("asset://c2.jpg");
    expect(src('.tv-card:not(.wide)[data-g="1"]')).toBe("asset://c1.jpg");
    expect(document.querySelector(".tv-card.wide .tv-cover")).toHaveClass("banner");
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

  test("mouse: clicar numa aba ou no ícone do RB troca a seção", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LibraryProvider>
          <FocusProvider>
            <Grab />
            <InputProvider onAction={(a) => void focus.act(a)}>
              <Home onOpenGame={vi.fn()} onOpenAchievements={vi.fn()} />
            </InputProvider>
          </FocusProvider>
        </LibraryProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    fireEvent.click(screen.getByRole("tab", { name: "Capturas" }));
    expect(screen.getByRole("tab", { name: "Capturas" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(document.querySelector(".tv-navw [aria-label=RB]")!);
    expect(screen.getByRole("tab", { name: "Amigos" })).toHaveAttribute("aria-selected", "true");
  });

  test("Amigos é uma aba depois de Capturas", async () => {
    mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    act(() => void focus.act("prev"));
    expect(screen.getByRole("tab", { name: "Amigos" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("Home: biblioteca em fileiras", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => game(i + 1, `G${String(i + 1).padStart(3, "0")}`));

  test("rótulo: letras na ordem por nome, posições nas outras", () => {
    const gs = [game(1, "alpha"), game(2, "😀 Smile"), game(3, ""), ...many(6)];
    expect(libraryRows(gs, { key: "name", dir: "asc" }).map((r) => r.label)).toEqual(["A–G", "G–G"]);
    expect(libraryRows(gs, { key: "last_played", dir: "desc" }).map((r) => r.label)).toEqual(["1–7", "8–9"]);
    expect(libraryRows([game(1, "😀"), game(2, "")], { key: "name", dir: "asc" })[0].label).toBe("😀–#");
  });

  test("monta só as fileiras perto do foco", async () => {
    games = many(140); // 20 fileiras
    games[0] = { ...games[0], favorite: true, lastPlayed: 100 }; // algo na Home para começar
    mount();
    await waitFor(() => expect(card(1)).toBeTruthy());
    act(() => focus.setFocus(card(1)));
    act(() => void focus.act("next"));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Biblioteca" })).toHaveAttribute("aria-selected", "true"));
    expect(card(35)).toBeTruthy(); // fileira 4
    expect(card(36)).toBeNull(); // fileira 5, fora da janela
    expect(document.querySelectorAll(".tv-row").length).toBe(20);
    await waitFor(() => expect(card(29)).toBeTruthy());
    act(() => focus.setFocus(card(29)));
    await waitFor(() => expect(card(63)).toBeTruthy()); // fileira 8
    expect(card(64)).toBeNull();
  });

  test("cabeçalho da TV mostra bateria, conexão e Hz quando controllers está anunciada", async () => {
    prismaStatusMock = { installed: true, connected: true, appVersion: "2.0", caps: ["controllers"], protocolMismatch: false };
    prismaControllersMock = {
      pads: [{ name: "DualSense", link: "bluetooth", battery: 80, charging: true, wired: false, rateHz: 500, p99Us: 2000 }],
      pad: null,
    };
    mount();
    const hud = await screen.findByRole("status", { name: "Controles conectados" });
    expect(hud.textContent).toMatch(/BT · 80% · 500 Hz/);
    expect(document.querySelector(".tv-bar .pad-chg")).not.toBeNull();
  });
});
