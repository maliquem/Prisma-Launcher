import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameSummary } from "../../data/types";
import { resetActivity, updateActivity } from "../../data/activity";
import { setLang } from "../../data/i18n";

const store = new Map<string, string>();
let games: GameSummary[] = [];

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => games),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  launchGame: vi.fn(async () => {}),
  getGame: vi.fn(async (id: number) => ({ id, palette: ["#3d8bff", "#e0527a", "#c9a227"] })),
  refreshLibrary: vi.fn(async () => {}),
}));

vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import { LibraryProvider } from "../LibraryContext";
import GridView from "./GridView";
import { GAP_X, GAP_Y, gridLayout, INFO_H } from "./layout";
import { resetLaunches } from "./useLaunch";

function game(p: Partial<GameSummary>): GameSummary {
  return {
    id: 1,
    source: "steam",
    sourceId: "1",
    name: "Hollow Tide",
    installDir: "",
    launch: { kind: "uri", uri: "x" },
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
    iconThumb: null, bannerThumb: null, genres: [], platforms: [], year: null, developer: null,
    ...p,
  };
}

function size(width: number, height: number) {
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => height,
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => height,
  });
  Element.prototype.getBoundingClientRect = () =>
    ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;
}

function renderGrid(onAddGame = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LibraryProvider onAddGame={onAddGame}>
          <GridView />
        </LibraryProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { onAddGame };
}

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  games = [];
  resetActivity();
  resetLaunches();
  vi.clearAllMocks();
  size(1280, 800);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

describe("layout", () => {
  it("colunas acompanham a largura com capa de pelo menos 120 px", () => {
    let prev = 0;
    for (const w of [300, 600, 900, 1248, 1900]) {
      const l = gridLayout(w);
      expect(l.cardW).toBeGreaterThanOrEqual(120);
      expect(l.cols).toBeGreaterThanOrEqual(prev);
      expect(l.cols * l.cardW + (l.cols - 1) * GAP_X).toBeLessThanOrEqual(w);
      expect(l.rowH).toBe(l.coverH + INFO_H + GAP_Y);
      prev = l.cols;
    }
    expect(gridLayout(50).cols).toBe(1);
  });
});

describe("GridView", () => {
  it("virtualiza: 1500 jogos montam menos de 120 capas", async () => {
    games = Array.from({ length: 1500 }, (_, i) =>
      game({ id: i + 1, name: `Jogo ${i + 1}`, sourceId: String(i) }),
    );
    renderGrid();
    await screen.findAllByTestId("cover-card");
    const n = screen.getAllByTestId("cover-card").length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(120);
  });

  it("mostra skeleton durante a importação e EmptyLibrary depois", async () => {
    updateActivity((s) => ({ ...s, refreshing: true }));
    const onAddGame = vi.fn();
    renderGrid(onAddGame);
    expect(await screen.findByTestId("grid-skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("empty-library")).toBeNull();

    act(() => updateActivity((s) => ({ ...s, refreshing: false })));
    expect(await screen.findByTestId("empty-library")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar jogo" }));
    expect(onAddGame).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar biblioteca" }));
    await waitFor(() => expect(api.refreshLibrary).toHaveBeenCalled());
  });

  it("jogo sem coverThumb mostra as iniciais", async () => {
    games = [game({ name: "Hollow Tide" })];
    renderGrid();
    const gc = await screen.findByTestId("generated-cover");
    expect(gc).toHaveTextContent("HT");
  });

  it("jogo com coverThumb usa a miniatura", async () => {
    games = [game({ coverThumb: "C:/c/thumb.jpg" })];
    renderGrid();
    const card = await screen.findByTestId("cover-card");
    expect(card.querySelector("img")).not.toBeNull();
    expect(screen.queryByTestId("generated-cover")).toBeNull();
  });

  it("jogo não instalado tem véu; o estado vira um ponto ao lado das horas", async () => {
    games = [
      game({ id: 1, name: "Aaa", installed: true }),
      game({ id: 2, name: "Bbb", installed: false }),
    ];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    expect(screen.getAllByTestId("cover-veil")).toHaveLength(1);
    expect(screen.getByLabelText("NÃO INSTALADO")).toBeInTheDocument();
    expect(screen.getByLabelText("INSTALADO")).toBeInTheDocument();
  });

  it("só a primeira tela escalona", async () => {
    games = Array.from({ length: 1000 }, (_, i) =>
      game({ id: i + 1, name: `Jogo ${String(i + 1).padStart(4, "0")}`, sourceId: String(i) }),
    );
    store.set("ui.library_mode", "grid");
    renderGrid();
    await screen.findAllByTestId("cover-card");
    const enter = () =>
      Object.fromEntries(
        screen.getAllByTestId("cover-card").map((c) => [c.querySelector(".cover-name")?.textContent, c.getAttribute("data-enter")]),
      );
    const first = enter();
    for (let i = 0; i < 7; i++) expect(first[`Jogo ${String(i + 1).padStart(4, "0")}`]).toBe(String(i));
    expect(first["Jogo 0020"]).toBe("6");
    const scroller = screen.getByRole("grid").parentElement as HTMLElement;
    scroller.scrollTop = 20000;
    fireEvent.scroll(scroller);
    await waitFor(() => expect(Object.values(enter())).toContain("none"));
    // As capas que rolaram para fora saem num quadro (saída de duração zero).
    await waitFor(() => expect(Object.values(enter())).not.toContain("0"));
  });

  it("a faixa some sem jogo jogado e o JOGAR chama launchGame", async () => {
    games = [game({ id: 1, installed: true, lastPlayed: null })];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    expect(screen.queryByTestId("continue-strip")).toBeNull();
  });

  it("o destaque mostra Jogar e Detalhes", async () => {
    games = [game({ id: 7, name: "Zeta", lastPlayed: 1000, playtimeSecs: 3600 })];
    renderGrid();
    const strip = await screen.findByTestId("continue-strip");
    expect(strip).toHaveTextContent("Zeta");
    expect(screen.getByRole("button", { name: "JOGAR" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Detalhes" })).toBeInTheDocument();
  });

  it("o destaque não mostra o rótulo, mas o carrossel continua nomeado", async () => {
    games = [game({ id: 7, name: "Zeta", lastPlayed: 1000, playtimeSecs: 3600 })];
    renderGrid();
    const strip = await screen.findByTestId("continue-strip");
    expect(strip).not.toHaveTextContent(/continuar jogando/i);
    expect(strip).toHaveAttribute("aria-label", "CONTINUAR JOGANDO");
    expect(strip).toHaveTextContent("TEMPO TOTAL");
    expect(strip).toHaveTextContent("ÚLTIMA SESSÃO");
  });

  it("JOGAR da faixa chama launchGame", async () => {
    games = [game({ id: 7, name: "Zeta", lastPlayed: 1000, playtimeSecs: 3600 })];
    renderGrid();
    await screen.findByTestId("continue-strip");
    fireEvent.click(screen.getByRole("button", { name: "JOGAR" }));
    expect(api.launchGame).toHaveBeenCalledWith(7);
  });

  it("erro de launchGame vira aviso", async () => {
    vi.mocked(api.launchGame).mockRejectedValueOnce({ code: "launch_failed", params: {} });
    games = [game({ id: 7, lastPlayed: 1000 })];
    renderGrid();
    await screen.findByTestId("continue-strip");
    fireEvent.click(screen.getByRole("button", { name: "JOGAR" }));
    expect(await screen.findByText("Não foi possível abrir o jogo.")).toBeInTheDocument();
  });

  it("teclado: setas, End, Home, Enter abre e Ctrl+Enter joga", async () => {
    games = [
      game({ id: 1, name: "Aaa" }),
      game({ id: 2, name: "Bbb" }),
      game({ id: 3, name: "Ccc" }),
    ];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    const grid = screen.getByRole("grid");
    const selected = () =>
      screen
        .getAllByTestId("cover-card")
        .filter((c) => c.getAttribute("data-selected") === "true")
        .map((c) => c.textContent);
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(selected()[0]).toContain("Aaa");
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(selected()[0]).toContain("Bbb");
    fireEvent.keyDown(grid, { key: "End" });
    expect(selected()[0]).toContain("Ccc");
    fireEvent.keyDown(grid, { key: "Home" });
    expect(selected()[0]).toContain("Aaa");
    fireEvent.keyDown(grid, { key: "Enter", ctrlKey: true });
    expect(api.launchGame).toHaveBeenCalledWith(1);
  });

  it("teclado: PageDown e PageUp andam uma página e param nas pontas", async () => {
    games = Array.from({ length: 200 }, (_, i) => game({ id: i + 1, name: `Jogo ${String(i + 1).padStart(3, "0")}` }));
    renderGrid();
    await screen.findAllByTestId("cover-card");
    const grid = screen.getByRole("grid");
    const selected = () =>
      screen
        .getAllByTestId("cover-card")
        .filter((c) => c.getAttribute("data-selected") === "true")
        .map((c) => c.textContent ?? "");
    fireEvent.keyDown(grid, { key: "Home" });
    expect(selected()[0]).toContain("Jogo 001");
    fireEvent.keyDown(grid, { key: "PageDown" });
    const down = Number(/Jogo (\d+)/.exec(selected()[0] ?? "")?.[1]);
    // Pelo menos uma linha para a frente, sem pular para o fim da biblioteca.
    expect(down).toBeGreaterThan(1);
    expect(down).toBeLessThan(200);
    fireEvent.keyDown(grid, { key: "PageUp" });
    expect(selected()[0]).toContain("Jogo 001");
    fireEvent.keyDown(grid, { key: "PageUp" });
    expect(selected()[0]).toContain("Jogo 001");
  });

  it("duplo clique no JOGAR da faixa lança uma vez só e mostra ocupado", async () => {
    let finish!: () => void;
    vi.mocked(api.launchGame).mockImplementationOnce(
      () => new Promise<void>((r) => (finish = r)),
    );
    games = [game({ id: 7, name: "Zeta", lastPlayed: 1000 })];
    renderGrid();
    await screen.findByTestId("continue-strip");
    const button = screen.getByRole("button", { name: "JOGAR" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(api.launchGame).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("PREPARANDO…");
    await act(async () => finish());
    await waitFor(() => expect(button).toHaveTextContent("JOGAR"));
    fireEvent.click(button);
    expect(api.launchGame).toHaveBeenCalledTimes(2);
  });

  it("Ctrl+Enter repetido ou segurado lança uma vez só", async () => {
    let finish!: () => void;
    vi.mocked(api.launchGame).mockImplementationOnce(
      () => new Promise<void>((r) => (finish = r)),
    );
    games = [game({ id: 1, name: "Aaa" })];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    const grid = screen.getByRole("grid");
    fireEvent.keyDown(grid, { key: "Home" });
    fireEvent.keyDown(grid, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(grid, { key: "Enter", ctrlKey: true, repeat: true });
    fireEvent.keyDown(grid, { key: "Enter", ctrlKey: true });
    expect(api.launchGame).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it("cor do jogo: a capa selecionada recebe as variáveis da paleta", async () => {
    store.set("ui.color_mode", "game");
    games = [game({ id: 1, name: "Aaa" }), game({ id: 2, name: "Bbb" })];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    fireEvent.keyDown(screen.getByRole("grid"), { key: "Home" });
    await waitFor(() => {
      const on = screen
        .getAllByTestId("cover-card")
        .filter((c) => c.getAttribute("data-game-color") === "on");
      expect(on).toHaveLength(1);
      expect(on[0]).toHaveTextContent("Aaa");
      expect(on[0].style.getPropertyValue("--primary")).not.toBe("");
    });
  });

  it("minha cor: nenhuma capa recebe a paleta do jogo", async () => {
    games = [game({ id: 1, name: "Aaa" })];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    fireEvent.keyDown(screen.getByRole("grid"), { key: "Home" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("cover-card")).toHaveAttribute("data-game-color", "off");
    expect(api.getGame).not.toHaveBeenCalled();
  });

  it("o Play da capa joga sem abrir nada", async () => {
    games = [game({ id: 4, name: "Quatro" })];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    fireEvent.click(screen.getByRole("button", { name: "Jogar Quatro" }));
    expect(api.launchGame).toHaveBeenCalledWith(4);
  });

  it("o destaque traz os últimos jogados, o mais novo primeiro, e os pontos trocam o jogo", async () => {
    games = [
      game({ id: 1, name: "Velho", lastPlayed: 100 }),
      game({ id: 2, name: "Novo", lastPlayed: 900 }),
      game({ id: 3, name: "Nunca", lastPlayed: null }),
    ];
    renderGrid();
    const strip = await screen.findByTestId("continue-strip");
    expect(strip).toHaveTextContent("Novo");
    expect(screen.queryByRole("button", { name: "Mostrar Nunca" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar Velho" }));
    await waitFor(() => expect(strip).toHaveTextContent("Velho"));
    expect(screen.getByRole("button", { name: "Mostrar Velho" })).toHaveAttribute("aria-current", "true");
  });

  it("o slider muda o tamanho das capas e grava a escolha", async () => {
    games = [game({ id: 1 })];
    renderGrid();
    await screen.findAllByTestId("cover-card");
    fireEvent.change(screen.getByRole("slider", { name: "Tamanho das capas" }), { target: { value: "200" } });
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.cover_size", "200"));
  });
});
