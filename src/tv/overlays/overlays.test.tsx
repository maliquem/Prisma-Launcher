import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameSummary } from "../../data/types";

const summary = (id: number, name: string, favorite = false) =>
  ({
    id,
    name,
    source: "steam",
    sourceId: String(id),
    installDir: "",
    launch: { kind: "uri", uri: "" },
    installed: true,
    hidden: false,
    favorite,
    addedAt: 0,
    lastPlayed: 100 - id,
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
  }) as GameSummary;
const games = [summary(1, "Alpha", true), summary(2, "Breath of Fire"), summary(3, "Celeste")];

let prismaStatusMock = { installed: false, connected: false, appVersion: null as string | null, caps: [] as string[], protocolMismatch: false };
let prismaControllersMock = { pads: [], pad: null as { profiles: string[]; active: string; mapping: boolean; stopped: boolean; bridge: boolean } | null };

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => games),
  getGame: vi.fn(async (id: number) => ({ ...games[id - 1], text: {}, art: {}, sessionCount: 0 })),
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  launchGame: vi.fn(async () => {}),
  quitLauncher: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => prismaStatusMock),
  prismaControllers: vi.fn(async () => prismaControllersMock),
  prismaSet: vi.fn(async () => ({ on: true, level: null })),
  prismaPadBase: vi.fn(async () => {}),
}));
vi.mock("../../data/assets", () => ({ assetUrl: () => undefined }));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { LibraryProvider } from "../../desktop/LibraryContext";
import { FocusProvider } from "../focus/Focus";
import TvApp from "../TvApp";
import { Menu } from "./Menu";

const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k })));
const focused = () => document.querySelector<HTMLElement>(".is-f");
const homeIds = () => [...new Set([...document.querySelectorAll<HTMLElement>(".tv-home .tv-card[data-g]")].map((e) => e.dataset.g))];
const row = (label: string) => screen.getByText(label, { selector: ".tv-drawer *" }).closest<HTMLElement>("[data-f]")!;

function mountApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <TvApp />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  prismaStatusMock = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
  prismaControllersMock = { pads: [], pad: null };
  // Caixas falsas: cartões lado a lado numa fileira; o resto no alto da tela.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const g = this.dataset.g ? Number(this.dataset.g) : 0;
    const x = g * 300;
    const top = g ? 500 : 100;
    return { left: x, top, right: x + 200, bottom: top + 300, width: 200, height: 300, x, y: top, toJSON() {} } as DOMRect;
  });
});

describe("filtros", () => {
  test("Y abre filtros e marcar Favoritos filtra o Início", async () => {
    mountApp();
    await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
    expect(homeIds()).toContain("2");
    key("y");
    const fav = await screen.findByText("Favoritos", { selector: ".tv-drawer *" });
    fireEvent.click(fav);
    key("Backspace");
    await waitFor(() => expect(document.querySelector(".tv-drawer")).toBeNull());
    expect(homeIds()).toEqual(["1"]);
  });

  test("X nos filtros limpa", async () => {
    mountApp();
    await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
    key("y");
    fireEvent.click(await screen.findByText("Favoritos", { selector: ".tv-drawer *" }));
    await waitFor(() => expect(row("Favoritos").getAttribute("aria-pressed")).toBe("true"));
    key("x");
    await waitFor(() => expect(row("Favoritos").getAttribute("aria-pressed")).toBe("false"));
  });

  test("B fecha e o foco volta ao cartão", async () => {
    mountApp();
    await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
    key("ArrowRight");
    expect(focused()?.dataset.g).toBe("2");
    key("y");
    await waitFor(() => expect(focused()?.closest(".tv-drawer")).toBeTruthy());
    key("Backspace");
    await waitFor(() => expect(focused()?.dataset.g).toBe("2"));
  });
});

describe("busca", () => {
  test("busca: digitar 'bre' deixa só Breath of Fire", async () => {
    mountApp();
    await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
    key("m");
    fireEvent.click(await screen.findByText("Buscar", { selector: ".tv-menu *" }));
    const kb = await waitFor(() => document.querySelector<HTMLElement>(".tv-search .tv-kb")!);
    for (const k of ["B", "R", "E"]) fireEvent.click([...kb.querySelectorAll("button")].find((b) => b.textContent === k)!);
    await waitFor(() =>
      expect([...document.querySelectorAll(".tv-search .tv-card .tv-cn")].map((e) => e.textContent)).toEqual([
        "Breath of Fire",
      ]),
    );
  });
});

describe("menu", () => {
  test("menu: Voltar ao desktop chama exit", async () => {
    const onExit = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <LibraryProvider>
          <FocusProvider>
            <Menu onClose={vi.fn()} onSearch={vi.fn()} onLibrary={vi.fn()} onAddGame={vi.fn()} onSettings={vi.fn()} onFriends={vi.fn()} onAchievements={vi.fn()} onExit={onExit} />
          </FocusProvider>
        </LibraryProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Voltar ao desktop"));
    expect(onExit).toHaveBeenCalled();
  });

  test("menu: Adicionar jogo chama onAddGame", () => {
    const onAddGame = vi.fn();
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <LibraryProvider>
          <FocusProvider>
            <Menu onClose={vi.fn()} onSearch={vi.fn()} onLibrary={vi.fn()} onAddGame={onAddGame} onSettings={vi.fn()} onFriends={vi.fn()} onAchievements={vi.fn()} onExit={vi.fn()} />
          </FocusProvider>
        </LibraryProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByText("Adicionar jogo"));
    expect(onAddGame).toHaveBeenCalled();
  });

  test("menu: alternâncias rápidas de controle aparecem por cap e enviam prismaSet", async () => {
    prismaStatusMock = {
      installed: true,
      connected: true,
      appVersion: "2.0",
      caps: ["controllers.mapping", "controllers.bridge", "controllers.keyboard"],
      protocolMismatch: false,
    };
    prismaControllersMock = {
      pads: [],
      pad: { profiles: ["Base"], active: "Base", mapping: true, stopped: false, bridge: true },
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LibraryProvider>
          <FocusProvider>
            <Menu onClose={vi.fn()} onSearch={vi.fn()} onLibrary={vi.fn()} onAddGame={vi.fn()} onSettings={vi.fn()} onFriends={vi.fn()} onAchievements={vi.fn()} onExit={vi.fn()} />
          </FocusProvider>
        </LibraryProvider>
      </QueryClientProvider>,
    );
    const manualSpy = vi.fn();
    window.addEventListener("prisma-tv-pad-manual", manualSpy);
    const nav = document.querySelector<HTMLElement>(".tv-drawer.left");
    expect(nav?.dataset.sy).toBeDefined();
    const mapBtn = await screen.findByRole("button", { name: /Controle como mouse\/teclado/ });
    await waitFor(() => expect(mapBtn.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(mapBtn);
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(null, { key: "pad_map", value: false }));
    expect(manualSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("prisma-tv-pad-manual", manualSpy);
    fireEvent.click(screen.getByRole("button", { name: /Pausar mapeamento/ }));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(null, { key: "pad_stop", value: true }));
    const bridgeBtn = screen.getByRole("button", { name: /Ponte Xbox/ });
    expect(bridgeBtn.textContent).toContain("Ligado");
    fireEvent.click(bridgeBtn);
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(null, { key: "pad_bridge", value: false }));
    fireEvent.click(screen.getByRole("button", { name: /Teclado na tela/ }));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(null, { key: "keyboard", value: null }));
  });
});
