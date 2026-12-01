import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameSummary, PrismaStatus } from "../../data/types";

const summary = (id: number, name: string) =>
  ({
    id,
    name,
    source: "steam",
    sourceId: String(id),
    installDir: "C:\\Games\\x",
    launch: { kind: "uri", uri: "" },
    installed: true,
    hidden: false,
    favorite: false,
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
const games = [summary(1, "Alpha"), summary(2, "Breath of Fire")];
let prisma: PrismaStatus;
let options: unknown = null;

// O que a gaveta não usa cai no original, que falha sem o Tauri (a consulta só fica com erro).
vi.mock("../../data/api", async (orig) => ({
  ...(await orig<typeof import("../../data/api")>()),
  listGames: vi.fn(async () => games),
  getGame: vi.fn(async (id: number) => ({ ...games[id - 1], text: {}, art: {}, sessionCount: 0, overrides: {} })),
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  launchGame: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => prisma),
  prismaOptions: vi.fn(async () => options),
  prismaPadBase: vi.fn(async () => {}),
  gameMenuInfo: vi.fn(async () => ({ folders: ["install"], uninstall: [] })),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdGame: vi.fn(async () => null),
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbGame: vi.fn(async () => null),
  raMatch: vi.fn(async () => null),
  getGamePcgw: vi.fn(async () => ({ eligible: false, state: "ok", data: null })),
  removeGame: vi.fn(async () => {}),
  requeueGamesMetadata: vi.fn(async () => 1),
}));
vi.mock("../../data/assets", () => ({ assetUrl: () => undefined }));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import TvApp from "../TvApp";

const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: k })));
const focused = () => document.querySelector<HTMLElement>(".is-f");
const drawer = () => document.querySelector<HTMLElement>(".tv-gmenu");
const title = () => drawer()?.querySelector("h2")?.textContent;
const labels = () => [...(drawer()?.querySelectorAll(".tv-gm-l") ?? [])].map((e) => e.textContent);
const row = (label: string) => screen.getByText(label, { selector: ".tv-gmenu .tv-gm-l" });

async function openOnCard(id: number) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TvApp />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(focused()?.dataset.g).toBe("1"));
  if (id === 2) key("ArrowRight");
  key("v");
  await waitFor(() => expect(labels()).toContain("Jogar"));
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  prisma = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
  options = null;
  // Caixas falsas: cartões lado a lado numa fileira; o resto no alto da tela.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const g = this.classList.contains("tv-card") ? Number(this.dataset.g) : 0;
    const x = g * 300;
    const top = g ? 500 : 100;
    return { left: x, top, right: x + 200, bottom: top + 300, width: 200, height: 300, x, y: top, toJSON() {} } as DOMRect;
  });
});

describe("gaveta do Select", () => {
  test("abre para o cartão em foco com os itens da janela, menos os só da janela", async () => {
    await openOnCard(2);
    expect(title()).toBe("Breath of Fire");
    expect(focused()?.textContent).toContain("Jogar");
    expect(labels()).toEqual(
      expect.arrayContaining(["Adicionar aos favoritos", "Adicionar à coleção", "Editar…", "Baixar metadados que faltam", "Remover da biblioteca…"]),
    );
    for (const only of ["Copiar nome", "Abrir pasta", "Criar atalho na área de trabalho", "Trocar arte", "Prisma"])
      expect(labels()).not.toContain(only);
  });

  test("submenu vira nível: B volta ao item que abriu, B de novo fecha e o foco volta ao cartão", async () => {
    await openOnCard(2);
    fireEvent.click(row("Adicionar à coleção"));
    await waitFor(() => expect(title()).toBe("Adicionar à coleção"));
    expect(focused()?.textContent).toContain("Nova coleção…");
    key("Backspace");
    await waitFor(() => expect(title()).toBe("Breath of Fire"));
    expect(focused()?.textContent).toContain("Adicionar à coleção");
    key("Backspace");
    await waitFor(() => expect(drawer()).toBeNull());
    expect(focused()?.dataset.g).toBe("2");
  });

  test("na página do jogo abre para o jogo aberto", async () => {
    await openOnCard(2);
    key("Backspace");
    await waitFor(() => expect(drawer()).toBeNull());
    key("x");
    await waitFor(() => expect(document.querySelector(".tv-under")).toBeTruthy());
    await waitFor(() => expect(focused()?.closest(".tv-under")).toBeTruthy());
    key("v");
    await waitFor(() => expect(title()).toBe("Breath of Fire"));
  });

  test("Select fecha a gaveta", async () => {
    await openOnCard(1);
    key("v");
    await waitFor(() => expect(drawer()).toBeNull());
  });

  test("remover confirma na gaveta, com o foco em Cancelar", async () => {
    await openOnCard(1);
    fireEvent.click(row("Remover da biblioteca…"));
    await waitFor(() => expect(title()).toBe("Remover Alpha da biblioteca?"));
    expect(focused()?.textContent).toContain("Cancelar");
    expect(api.removeGame).not.toHaveBeenCalled();
    fireEvent.click(row("Remover"));
    await waitFor(() => expect(api.removeGame).toHaveBeenCalledWith(1));
    expect(drawer()).toBeNull();
  });

  test("Editar… abre a edição do jogo do cartão", async () => {
    await openOnCard(2);
    fireEvent.click(row("Editar…"));
    await waitFor(() => expect(document.querySelector("[data-tv-edit]")).toBeTruthy());
    expect(drawer()).toBeNull();
    expect(api.getGame).toHaveBeenCalledWith(2);
  });

  test("remover o jogo da página aberta volta ao Início", async () => {
    await openOnCard(1);
    key("Backspace");
    await waitFor(() => expect(drawer()).toBeNull());
    key("x");
    await waitFor(() => expect(focused()?.closest(".tv-under")).toBeTruthy());
    key("v");
    await waitFor(() => expect(title()).toBe("Alpha"));
    fireEvent.click(row("Remover da biblioteca…"));
    await waitFor(() => expect(title()).toBe("Remover Alpha da biblioteca?"));
    fireEvent.click(row("Remover"));
    await waitFor(() => expect(document.querySelector(".tv-under")).toBeNull());
  });

  test("Select com o teclado do nome aberto não fecha a gaveta", async () => {
    await openOnCard(1);
    fireEvent.click(row("Adicionar à coleção"));
    fireEvent.click(await waitFor(() => row("Nova coleção…")));
    await waitFor(() => expect(document.querySelector(".tv-kb")).toBeTruthy());
    key("v");
    expect(document.querySelector(".tv-kb")).toBeTruthy();
    expect(drawer()).toBeTruthy();
  });

  test("ação simples roda e fecha", async () => {
    await openOnCard(1);
    fireEvent.click(row("Baixar metadados que faltam"));
    await waitFor(() => expect(api.requeueGamesMetadata).toHaveBeenCalledWith([1]));
    expect(drawer()).toBeNull();
  });

  test("Prisma abre as linhas das opções do jogo dentro da gaveta", async () => {
    prisma = { installed: true, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    await openOnCard(1);
    fireEvent.click(await waitFor(() => row("Prisma")));
    await waitFor(() => expect(title()).toBe("Prisma"));
    expect(drawer()?.querySelector(".tv-opts")).toBeTruthy();
    key("Backspace");
    await waitFor(() => expect(focused()?.textContent).toContain("Prisma"));
  });

  test("a gaveta mostra Modo, HDR próprio, Shaders ligados e Preset só com a capacidade do Prisma", async () => {
    prisma = { installed: true, connected: true, appVersion: "1", caps: ["options", "hdr.mode", "hdr.native", "shaders", "shaders.preset"], protocolMismatch: false };
    options = {
      pad: null,
      game: {
        meter: "off", fpsLimit: "off", hdr: null, autoHdr: null, autoHdrWindows: false, hdrOnLaunch: false,
        hdrMode: "default", nativeHdr: null, shaders: false, shaderPreset: "", shaderPresets: [],
        audioOut: [], audioIn: [], audioOutId: "", audioInId: "", volume: null, muted: false, eqProfiles: [], eqProfile: "", shareMode: "screen",
        recording: false, recordingTarget: null,
        replay: { on: false, secs: 30, target: "screen", resolution: "native", hdr: false },
        fullscreenizer: false, optimize: false, invite: null,
      },
    };
    await openOnCard(1);
    fireEvent.click(await waitFor(() => row("Prisma")));
    await waitFor(() => expect(title()).toBe("Prisma"));
    const text = () => drawer()?.textContent ?? "";
    await waitFor(() => expect(text()).toContain("Modo"));
    for (const l of ["HDR próprio do jogo", "Shaders ligados", "Preset"]) expect(text()).toContain(l);
  });
});
