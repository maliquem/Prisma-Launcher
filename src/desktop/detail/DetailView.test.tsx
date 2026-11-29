import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameDetail, GameSummary } from "../../data/types";
import { resetActivity } from "../../data/activity";
import { setLang } from "../../data/i18n";
import { resetLaunches } from "../grid/useLaunch";

const store = new Map<string, string>();
let details: Record<number, GameDetail>;
/** Jogos cuja resposta de getGame fica pendente até `release(id)`. */
const held = new Map<number, () => void>();

vi.mock("../../data/api", () => ({
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbGame: vi.fn(async () => null),
  hltbSetEnabled: vi.fn(async () => {}),
  hltbLogin: vi.fn(async () => {}),
  hltbLogout: vi.fn(async () => {}),
  hltbClear: vi.fn(async () => {}),
  hltbFlush: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdGame: vi.fn(async () => null),
  backloggdSetEnabled: vi.fn(async () => {}),
  backloggdLogin: vi.fn(async () => {}),
  backloggdLogout: vi.fn(async () => {}),
  backloggdClear: vi.fn(async () => {}),
  backloggdFlush: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdMark: vi.fn(async () => {}),
  openBackloggdPage: vi.fn(async () => {}),
  openHltbPage: vi.fn(async () => {}),
  listGames: vi.fn(async () => Object.values(details).map(summary)),
  getGame: vi.fn(
    (id: number) =>
      new Promise<GameDetail>((resolve) => {
        const done = () => resolve(details[id]);
        if (held.has(id)) held.set(id, done);
        else done();
      }),
  ),
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  prismaStatus: vi.fn(async () => ({ installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false })),
  launchGame: vi.fn(() => new Promise<void>(() => {})),
  refreshLibrary: vi.fn(async () => {}),
}));

vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import { LibraryProvider, useLibrary } from "../LibraryContext";
import TopBar from "../TopBar";
import DetailView from "./DetailView";

function makeDetail(p: Partial<GameDetail>): GameDetail {
  return {
    id: 1,
    source: "steam",
    sourceId: "1",
    name: "Hollow Tide",
    installDir: "C:\\Jogos\\Hollow",
    launch: { kind: "uri", uri: "x" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 1_700_000_000,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 0,
    tags: [],
    collections: [],
    text: {},
    art: {},
    palette: null,
    sessions: [],
    sessionCount: 0,
    overrides: {},
    importedName: "Hollow Tide",
    ...p,
  };
}

function summary(d: GameDetail): GameSummary {
  return { ...d, coverThumb: null, iconThumb: null, bannerThumb: null, genres: [], platforms: [], year: null, developer: null };
}

/** Troca a seleção como a lista faria. */
function Pick() {
  const lib = useLibrary();
  return (
    <>
      <button type="button" onClick={() => lib.select(1)}>
        pick-1
      </button>
      <button type="button" onClick={() => lib.select(2)}>
        pick-2
      </button>
      <button type="button" onClick={() => lib.select(3)}>
        pick-3
      </button>
      <button type="button" onClick={() => lib.openPage(1)}>
        open-1
      </button>
    </>
  );
}

function renderDetail({ withTopBar = false, detail = true } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LibraryProvider>
          <Pick />
          {withTopBar && <TopBar />}
          {detail && <DetailView />}
        </LibraryProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const pagePrimary = () =>
  (document.querySelector(".detail-page") as HTMLElement).style.getPropertyValue("--primary");

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  held.clear();
  resetActivity();
  resetLaunches();
  vi.clearAllMocks();
  store.set("ui.library_mode", "detail");
  details = {
    1: makeDetail({ id: 1, name: "Aaa", palette: ["#aa3311", "#22aa88", "#ccbb22"] }),
    2: makeDetail({ id: 2, name: "Bbb", palette: ["#3d8bff", "#e0527a", "#c9a227"] }),
  };
});

describe("DetailView: troca de jogo", () => {
  it("a cor do jogo anterior fica até a do novo chegar", async () => {
    store.set("ui.color_mode", "game");
    renderDetail();
    fireEvent.click(await screen.findByText("pick-1"));
    await screen.findByRole("heading", { name: "Aaa" });
    await waitFor(() => expect(pagePrimary()).not.toBe(""));
    const first = pagePrimary();

    held.set(2, () => {});
    fireEvent.click(screen.getByText("pick-2"));
    await waitFor(() => expect(api.getGame).toHaveBeenCalledWith(2));
    // Skeleton da página nova, mas a cor continua a do jogo anterior.
    expect(screen.queryByRole("heading", { name: "Aaa" })).toBeNull();
    expect(pagePrimary()).toBe(first);

    await act(async () => held.get(2)?.());
    await screen.findByRole("heading", { name: "Bbb" });
    await waitFor(() => expect(pagePrimary()).not.toBe(first));
    expect(pagePrimary()).not.toBe("");
  });

  it("o lançamento de um jogo não deixa ocupado o JOGAR do próximo", async () => {
    renderDetail();
    fireEvent.click(await screen.findByText("pick-1"));
    await screen.findByRole("heading", { name: "Aaa" });
    fireEvent.click(screen.getByTestId("play-button"));
    await waitFor(() => expect(screen.getByTestId("play-button")).toBeDisabled());

    fireEvent.click(screen.getByText("pick-2"));
    await screen.findByRole("heading", { name: "Bbb" });
    expect(screen.getByTestId("play-button")).not.toBeDisabled();
  });
});

describe("DetailView: trocas rápidas", () => {
  it("três trocas rápidas de jogo mostram o último", async () => {
    details[3] = makeDetail({ id: 3, name: "Ccc" });
    renderDetail();
    await screen.findByRole("heading", { name: "Aaa" });
    fireEvent.click(screen.getByText("pick-1"));
    fireEvent.click(screen.getByText("pick-2"));
    fireEvent.click(screen.getByText("pick-3"));
    await screen.findByRole("heading", { name: "Ccc" });
    await act(async () => new Promise((r) => setTimeout(r, 400)));
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Ccc"]);
  });
});

describe("DetailView: lista", () => {
  it("a linha selecionada tem aria-selected e o marcador", async () => {
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 600 });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 300 });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 300 });
    Element.prototype.getBoundingClientRect = () =>
      ({ width: 300, height: 600, top: 0, left: 0, right: 300, bottom: 600, x: 0, y: 0 }) as DOMRect;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    renderDetail();
    fireEvent.click(await screen.findByText("pick-2"));
    const row = await screen.findByRole("option", { name: /Bbb/ });
    await waitFor(() => expect(row).toHaveAttribute("aria-selected", "true"));
    expect(row.querySelector(".list-marker")).not.toBeNull();
    const other = screen.getByRole("option", { name: /Aaa/ });
    expect(other).toHaveAttribute("aria-selected", "false");
    expect(other.querySelector(".list-marker")).toBeNull();
  });
});

/** O escopo de cor (display: contents) logo acima de um elemento. */
const scopeOf = (sel: string) => document.querySelector(sel)?.parentElement as HTMLElement;

function stubListSize() {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 300 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 300 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

describe("DetailView: barras com a cor do jogo", () => {
  it("cor do jogo sem a opção: a lista usa a paleta da usuária", async () => {
    stubListSize();
    store.set("ui.color_mode", "game");
    renderDetail({ withTopBar: true });
    fireEvent.click(await screen.findByText("pick-1"));
    await screen.findByRole("heading", { name: "Aaa" });
    await waitFor(() => expect(pagePrimary()).not.toBe(""));
    expect(scopeOf(".game-list")).toHaveAttribute("data-game-color", "off");
    expect(scopeOf(".topbar")).toHaveAttribute("data-game-color", "off");
  });

  it("com a opção: lista e barra de cima usam a paleta do jogo", async () => {
    stubListSize();
    store.set("ui.color_mode", "game");
    store.set("ui.color_chrome", "true");
    renderDetail({ withTopBar: true });
    fireEvent.click(await screen.findByText("pick-1"));
    await screen.findByRole("heading", { name: "Aaa" });
    await waitFor(() => expect(scopeOf(".game-list")).toHaveAttribute("data-game-color", "on"));
    expect(scopeOf(".topbar")).toHaveAttribute("data-game-color", "on");
    expect(scopeOf(".topbar").style.getPropertyValue("--primary")).toBe(pagePrimary());
  });

  it("na Grade sem página aberta, a barra de cima usa a paleta da usuária", async () => {
    store.set("ui.library_mode", "grid");
    store.set("ui.color_mode", "game");
    store.set("ui.color_chrome", "true");
    renderDetail({ withTopBar: true, detail: false });
    fireEvent.click(await screen.findByText("pick-1"));
    await waitFor(() => expect(api.getGame).not.toHaveBeenCalled());
    expect(scopeOf(".topbar")).toHaveAttribute("data-game-color", "off");
    fireEvent.click(screen.getByText("open-1"));
    await waitFor(() => expect(scopeOf(".topbar")).toHaveAttribute("data-game-color", "on"));
  });
});

describe("DetailView: largura da lista", () => {
  it("a alça usa a largura salva e as setas gravam a nova", async () => {
    store.set("ui.list_width", "300");
    renderDetail();
    const handle = await screen.findByRole("separator", { name: "Largura da lista" });
    await waitFor(() => expect(handle).toHaveAttribute("aria-valuenow", "300"));
    expect((document.querySelector(".detail-view") as HTMLElement).style.getPropertyValue("--list-w")).toBe("300px");
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    const { setSetting } = await import("../../data/api");
    expect(setSetting).toHaveBeenCalledWith("ui.list_width", "316");
  });
});
