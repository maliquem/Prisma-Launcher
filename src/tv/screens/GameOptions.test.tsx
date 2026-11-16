import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameOptions as Opts, PrismaStatus } from "../../data/types";

let status: PrismaStatus;
let game: Opts;
vi.mock("../../data/api", () => ({
  prismaStatus: vi.fn(async () => status),
  prismaOptions: vi.fn(async () => ({ power: null, pad: null, gameRunning: false, exeKnown: true, game })),
  prismaSet: vi.fn(async () => ({ on: null, level: null })),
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

  test("sem Prisma: linhas desativadas e prismaSet não é chamado", async () => {
    status = { installed: false, connected: false, appVersion: null, caps: [] };
    mount();
    expect(await screen.findByText(/Prisma/, { selector: ".tv-note" })).toBeTruthy();
    const rows = [...document.querySelectorAll<HTMLElement>(".tv-opt")];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.getAttribute("aria-disabled")).toBe("true");
    act(() => focus.setFocus(row("Otimizar ao abrir")));
    act(() => void focus.act("confirm"));
    act(() => focus.setFocus(row("Limite de FPS")));
    act(() => void focus.act("right"));
    expect(api.prismaSet).not.toHaveBeenCalled();
  });
});
