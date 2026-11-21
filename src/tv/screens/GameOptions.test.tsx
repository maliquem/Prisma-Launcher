import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameOptions as Opts, PrismaStatus } from "../../data/types";

let status: PrismaStatus;
let game: Opts;
const settings = new Map<string, string>();
vi.mock("../../data/api", () => ({
  prismaStatus: vi.fn(async () => status),
  prismaOptions: vi.fn(async () => ({ power: null, pad: null, gameRunning: false, exeKnown: true, game })),
  prismaSet: vi.fn(async () => ({ on: null, level: null })),
  prismaOpenPage: vi.fn(async () => {}),
  getSetting: vi.fn(async () => settings.get("overlay_games") ?? null),
  setSetting: vi.fn(async (k: string, v: string) => void settings.set(k, v)),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { GameOptions } from "./GameOptions";

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FocusProvider>
        <Grab />
        <GameOptions gameId={7} />
      </FocusProvider>
    </QueryClientProvider>,
  );
}

const row = (label: string) => screen.getByText(label).closest<HTMLElement>(".tv-opt")!;

beforeEach(() => {
  vi.clearAllMocks();
  settings.clear();
  setLang("pt-BR");
  status = { installed: true, connected: true, appVersion: "1", caps: ["options"] };
  game = {
    meter: "off",
    fpsLimit: { manual: 30 },
    hdr: null,
    autoHdr: null,
    autoHdrWindows: false,
    hdrOnLaunch: false,
    audioOut: [{ id: "spk", name: "Alto-falantes", default: true }],
    audioIn: [],
    audioOutId: "spk",
    audioInId: "",
    volume: null,
    muted: false,
    shareMode: "screen",
    replay: { on: false, secs: 30, target: "screen", resolution: "native", hdr: false },
    fullscreenizer: false,
    optimize: false,
    invite: null,
  };
});

describe("GameOptions", () => {
  test("limite de FPS grava { fps_limit: { manual: 60 } }", async () => {
    mount();
    await waitFor(() => expect(row("Limite de FPS").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("Limite de FPS")));
    act(() => void focus.act("right"));
    await waitFor(() =>
      expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { fps_limit: { manual: 60 } } }),
    );
  });

  test("Auto HDR null aparece como Windows", async () => {
    mount();
    await waitFor(() => expect(row("Auto HDR").getAttribute("aria-disabled")).toBeNull());
    expect(row("Auto HDR").textContent).toMatch(/Windows/);
  });

  test("HDR: etiqueta ajustado e Ajustar no Prisma abre o perfil do jogo", async () => {
    status = { ...status, caps: ["options", "page.game_profile"] };
    game = { ...game, hdrOnLaunch: true };
    mount();
    expect(await screen.findByText("ajustado")).toBeTruthy();
    expect(screen.getByText("Shaders")).toBeTruthy();
    const r = row("Ajustar no Prisma");
    await waitFor(() => expect(r.getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(r));
    act(() => void focus.act("confirm"));
    expect(api.prismaOpenPage).toHaveBeenCalledWith("game_profile");
  });

  test("sem Prisma: linhas desativadas e prismaSet não é chamado", async () => {
    status = { installed: false, connected: false, appVersion: null, caps: [] };
    mount();
    expect(await screen.findByText(/Prisma/, { selector: ".tv-note" })).toBeTruthy();
    const rows = [...document.querySelectorAll<HTMLElement>(".tv-opt")];
    expect(rows.length).toBeGreaterThan(0);
    // O overlay do launcher não depende do Prisma.
    for (const r of rows.filter((r) => r !== row("Overlay do launcher")))
      expect(r.getAttribute("aria-disabled")).toBe("true");
    act(() => focus.setFocus(row("Otimizar ao abrir")));
    act(() => void focus.act("confirm"));
    act(() => focus.setFocus(row("Limite de FPS")));
    act(() => void focus.act("right"));
    act(() => focus.setFocus(row("Ajustar no Prisma")));
    act(() => void focus.act("confirm"));
    expect(api.prismaSet).not.toHaveBeenCalled();
    expect(api.prismaOpenPage).not.toHaveBeenCalled();
  });

  test("overlay do launcher liga sem o Prisma e grava a lista de jogos", async () => {
    status = { installed: false, connected: false, appVersion: null, caps: [] };
    mount();
    const r = await waitFor(() => row("Overlay do launcher"));
    expect(r.getAttribute("aria-disabled")).toBeNull();
    act(() => focus.setFocus(r));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("overlay_games", "[7]"));
  });
});
