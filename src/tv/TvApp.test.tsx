import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, expect, test, vi } from "vitest";
import type { GameSummary } from "../data/types";

const summary = (id: number, name: string) =>
  ({
    id,
    name,
    source: "steam",
    sourceId: String(id),
    installDir: "",
    launch: { kind: "uri", uri: "" },
    installed: true,
    hidden: false,
    favorite: true,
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
let games = [summary(1, "Alpha"), summary(2, "Beta")];

vi.mock("../data/api", () => ({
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
  listGames: vi.fn(async () => games),
  getGameEdit: vi.fn(async () => (await import("../desktop/edit/game/fixture")).makeEdit()),
  getGame: vi.fn(async (id: number) => ({ ...games[id - 1], text: {}, art: {}, sessionCount: 0, overrides: {} })),
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  launchGame: vi.fn(async () => {}),
  listTags: vi.fn(async () => []),
  prismaStatus: vi.fn(async () => ({ installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false })),
  prismaPadBase: vi.fn(async () => {}),
}));
vi.mock("../data/assets", () => ({ assetUrl: () => undefined }));

import * as api from "../data/api";
import { setLang } from "../data/i18n";
import { notifyPadManual } from "./ui/Rows";
import TvApp from "./TvApp";

const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k })));
const focused = () => document.querySelector<HTMLElement>(".is-f");

beforeEach(() => {
  games = [summary(1, "Alpha"), summary(2, "Beta")];
  setLang("pt-BR");
  // Caixas falsas: cartões lado a lado numa fileira; o resto no alto da tela.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    // Contêineres roláveis sem caixa: não recortam nada aqui.
    if (this.dataset.sx !== undefined || this.dataset.sy !== undefined)
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
    const g = this.dataset.g ? Number(this.dataset.g) : 0;
    const x = g * 300;
    const top = g ? 500 : 100;
    return { left: x, top, right: x + 200, bottom: top + 300, width: 200, height: 300, x, y: top, toJSON() {} } as DOMRect;
  });
});

test("o controle fica no perfil Base do Prisma enquanto a tela cheia está aberta", async () => {
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const pad = vi.mocked(api.prismaPadBase);
  pad.mockClear();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { unmount } = render(
    <QueryClientProvider client={qc}>
      <TvApp />
    </QueryClientProvider>,
  );
  expect(pad).toHaveBeenLastCalledWith(true);
  unmount();
  expect(pad).toHaveBeenLastCalledWith(false);
  focus.mockRestore();
});

test("usePadBase para de impor Base após troca manual de pad_profile ou pad_map", async () => {
  vi.useFakeTimers();
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const pad = vi.mocked(api.prismaPadBase);
  pad.mockClear();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { unmount } = render(
    <QueryClientProvider client={qc}>
      <TvApp />
    </QueryClientProvider>,
  );
  expect(pad).toHaveBeenCalledTimes(1);
  expect(pad).toHaveBeenLastCalledWith(true);

  act(() => notifyPadManual());
  await act(async () => {
    vi.advanceTimersByTime(2000);
  });
  // Depois da escolha manual, o timer não volta a chamar prismaPadBase(true).
  expect(pad).toHaveBeenCalledTimes(1);

  unmount();
  // Ao sair da TV, libera o hold no Rust (que preserva a escolha manual sem sobrescrevê-la).
  expect(pad).toHaveBeenCalledTimes(2);
  expect(pad).toHaveBeenLastCalledWith(false);
  focus.mockRestore();
  vi.useRealTimers();
});

test("X abre a página e B devolve o foco ao cartão que a abriu", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <TvApp />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  // vai para o segundo cartão, para o retorno não acertar por cair no primeiro
  key("ArrowRight");
  expect(focused()?.dataset.g).toBe("2");
  const id = "2";
  key("x");
  await screen.findByRole("region", { name: "Opções do jogo" });
  key("Backspace");
  await waitFor(() => expect(focused()?.dataset.g).toBe(id));
  expect(focused()?.closest(".tv-home")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Opções do jogo" })).toBeNull();
});

function mountApp() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <TvApp />
    </QueryClientProvider>,
  );
}

test("Configurações do menu abrem a tela e B volta ao cartão", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("ArrowRight");
  key("m");
  fireEvent.click(await screen.findByText("Configurações", { selector: ".tv-menu *" }));
  await waitFor(() => expect(focused()?.closest(".tv-lines")).toBeTruthy());
  expect(screen.getByRole("heading", { name: "Configurações" })).toBeTruthy();
  key("Backspace");
  await waitFor(() => expect(focused()?.dataset.g).toBe("2"));
  expect(document.querySelector(".tv-lines")).toBeNull();
});

test("Editar jogo abre a edição e B volta à página do jogo", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("x");
  fireEvent.click(await screen.findByText("Editar jogo", { selector: ".tv-game *" }));
  await waitFor(() => expect(focused()?.closest(".tv-lines")).toBeTruthy());
  key("Backspace");
  // O clique é o A: foca Editar jogo, e B devolve o foco a ele (a quem abriu).
  await waitFor(() => expect(focused()?.closest(".tv-game")).toBeTruthy());
  expect(focused()?.textContent).toContain("Editar jogo");
  expect(document.querySelector(".tv-lines")).toBeNull();
});

test("Configurações aberta da página do jogo: B fecha", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("x");
  await screen.findByRole("region", { name: "Opções do jogo" });
  key("m");
  fireEvent.click(await screen.findByText("Configurações", { selector: ".tv-menu *" }));
  await waitFor(() => expect(focused()?.closest(".tv-lines")).toBeTruthy());
  key("Backspace");
  await waitFor(() => expect(document.querySelector(".tv-lines")).toBeNull());
});

test("Configurações a partir da edição: o próximo jogo abre na página, não na edição", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("x");
  fireEvent.click(await screen.findByText("Editar jogo", { selector: ".tv-game *" }));
  await waitFor(() => expect(focused()?.closest(".tv-lines")).toBeTruthy());
  key("m");
  fireEvent.click(await screen.findByText("Configurações", { selector: ".tv-menu *" }));
  await screen.findByRole("heading", { name: "Configurações" });
  key("Backspace");
  await waitFor(() => expect(document.querySelector(".tv-lines")).toBeNull());
  // X num cartão abre a página do jogo (clicar no cartão joga).
  if (!focused()?.dataset.g) key("ArrowDown");
  await waitFor(() => expect(focused()?.dataset.g).toBeTruthy());
  key("x");
  await screen.findByRole("region", { name: "Opções do jogo" });
  expect(document.querySelector(".tv-lines")).toBeNull();
});

test("Cima do cartão leva ao herói e o foco fica lá", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("ArrowUp");
  expect(focused()?.closest(".tv-hero")).toBeTruthy();
  await act(async () => {});
  expect(focused()?.closest(".tv-hero")).toBeTruthy();
});

test("biblioteca vazia: o texto segura o foco e LB/RB trocam a seção", async () => {
  games = [];
  mountApp();
  await waitFor(() => expect(focused()?.classList.contains("tv-empty")).toBe(true));
  const tab = () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
  const before = tab();
  key("e");
  await waitFor(() => expect(tab()).not.toBe(before));
  await waitFor(() => expect(focused()?.classList.contains("tv-empty")).toBe(true));
});

test("LB do Início abre a aba Amigos e B volta ao Início", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("q");
  // Amigos vem num pedaço à parte: a primeira importação no vitest ainda transforma o módulo.
  await waitFor(() => expect(document.querySelector(".social-tv")).toBeTruthy(), { timeout: 5000 });
  // Sob carga a aba monta antes de pegar o foco; o B só vale com o foco nela.
  await waitFor(() => expect(focused()?.closest(".social-tv")).toBeTruthy(), { timeout: 5000 });
  key("Backspace");
  await waitFor(() => expect(document.querySelector(".social-tv")).toBeNull());
  expect(screen.getByRole("tab", { name: "Início" })).toHaveAttribute("aria-selected", "true");
  await waitFor(() => expect(focused()?.dataset.g).toBeTruthy());
});

test("B enquanto a página do jogo carrega volta ao Início", async () => {
  const real = vi.mocked(api.getGame).getMockImplementation()!;
  // O jogo 2 nunca termina de carregar (nem no herói, nem na página).
  vi.mocked(api.getGame).mockImplementation((id) => (id === 2 ? new Promise(() => {}) : real(id)));
  try {
    mountApp();
    await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
    key("ArrowRight");
    key("x");
    await waitFor(() => expect(document.querySelector(".tv-game")).toBeTruthy());
    expect(screen.queryByRole("region", { name: "Opções do jogo" })).toBeNull();
    key("Backspace");
    await waitFor(() => expect(document.querySelector(".tv-game")).toBeNull());
    await waitFor(() => expect(focused()?.dataset.g).toBe("2"));
  } finally {
    vi.mocked(api.getGame).mockImplementation(real);
  }
});

test("buscar por cima das Configurações abre o jogo sem a tela atrás", async () => {
  mountApp();
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  key("m");
  fireEvent.click(await screen.findByText("Configurações", { selector: ".tv-menu *" }));
  await waitFor(() => expect(focused()?.closest(".tv-lines")).toBeTruthy());
  key("m");
  fireEvent.click(await screen.findByText("Buscar", { selector: ".tv-menu *" }));
  fireEvent.click(await screen.findByRole("button", { name: "B" }));
  fireEvent.click(screen.getByRole("button", { name: "OK" }));
  await waitFor(() => expect(focused()?.closest(".tv-res")).toBeTruthy());
  key("x");
  await screen.findByRole("region", { name: "Opções do jogo" });
  expect(document.querySelector(".tv-lines")).toBeNull();
  expect(document.querySelector(".tv-search")).toBeNull();
});
