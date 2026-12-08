import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameOptions as Opts, PrismaOptions, PrismaStatus } from "../../data/types";

let status: PrismaStatus;
let game: Opts;
let power: PrismaOptions["power"] = null;
let pad: PrismaOptions["pad"] = null;
const settings = new Map<string, string>();
vi.mock("../../data/api", () => ({
  prismaStatus: vi.fn(async () => status),
  prismaReconnect: vi.fn(async () => status),
  prismaLearnMore: vi.fn(async () => {}),
  prismaOptions: vi.fn(async () => ({ power, pad, gameRunning: false, exeKnown: true, game })),
  prismaSet: vi.fn(async (_gameId: number, c: import("../../data/types").PrismaSet) => {
    if (c.key === "power_plan" && power) power = { ...power, fixed: c.value };
    if (c.key === "pad_profile" && pad) pad = { ...pad, active: c.value };
    if (c.key === "game") {
      const v = c.value;
      if ("audio_out" in v) game = { ...game, audioOutId: v.audio_out };
      if ("audio_in" in v) game = { ...game, audioInId: v.audio_in };
      if ("replay" in v) game = { ...game, replay: v.replay };
    }
    return { on: null, level: null };
  }),
  prismaSaveReplay: vi.fn(async () => {}),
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
  power = null;
  pad = null;
  status = { installed: true, connected: true, appVersion: "1", caps: ["options"], protocolMismatch: false };
  game = {
    meter: "off",
    fpsLimit: { manual: 30 },
    hdr: null,
    autoHdr: null,
    autoHdrWindows: false,
    hdrOnLaunch: false,
    hdrMode: "default",
    nativeHdr: null,
    shaders: false,
    shaderPreset: "",
    shaderPresets: [],
    audioOut: [{ id: "spk", name: "Alto-falantes", default: true }],
    audioIn: [],
    audioOutId: "spk",
    audioInId: "",
    volume: null,
    muted: false,
    eqProfiles: [],
    eqProfile: "",
    shareMode: "screen",
    recording: false,
    recordingTarget: null,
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
    status = { ...status, caps: ["options", "page.game_profile", "shaders"] };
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

  test("HDR e shaders: modo cicla, shaders liga e o preset aparece pelo nome", async () => {
    status = { ...status, caps: ["options", "hdr.mode", "hdr.native", "shaders", "shaders.preset", "nvidia"] };
    game = { ...game, shaderPresets: [String.raw`..\meu-crt.slangp`, String.raw`crt\crt-lottes.slangp`] };
    mount();
    await waitFor(() => expect(row("Modo").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("Modo")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { hdr_mode: "off" } }));
    act(() => focus.setFocus(row("Shaders ligados")));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { shaders: true } }));
    act(() => focus.setFocus(row("Preset")));
    act(() => void focus.act("right"));
    await waitFor(() =>
      expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { shader_preset: String.raw`..\meu-crt.slangp` } }),
    );
    expect(screen.queryByText(/ainda não lê/)).toBeNull();
  });

  test("HDR próprio: Detectar grava null, e sem a capacidade a linha não aparece", async () => {
    status = { ...status, caps: ["options", "hdr.native"] };
    game = { ...game, nativeHdr: true };
    mount();
    await waitFor(() => expect(row("HDR próprio do jogo").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("HDR próprio do jogo")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { native_hdr: false } }));
    expect(screen.queryByText("Modo")).toBeNull();
    expect(screen.queryByText("Preset")).toBeNull();
  });

  test("sem Prisma: não expõe controles mortos e oferece conhecer/reconectar", async () => {
    status = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    mount();
    const learn = (await screen.findByText("Conhecer o Prisma")).closest<HTMLElement>(".tv-opt")!;
    expect(screen.getByText(/Prisma/, { selector: ".tv-note" })).toBeTruthy();
    expect(screen.queryByText("Otimizar ao abrir")).toBeNull();
    expect(screen.queryByText("Limite de FPS")).toBeNull();
    expect(screen.queryByText("Ajustar no Prisma")).toBeNull();
    expect(row("Overlay do launcher").getAttribute("aria-disabled")).toBeNull();
    act(() => focus.setFocus(learn));
    act(() => void focus.act("confirm"));
    expect(api.prismaLearnMore).toHaveBeenCalledTimes(1);
    expect(api.prismaSet).not.toHaveBeenCalled();

    cleanup();
    status = { installed: true, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    mount();
    const recon = (await screen.findByText("Reconectar ao Prisma")).closest<HTMLElement>(".tv-opt")!;
    act(() => focus.setFocus(recon));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.prismaReconnect).toHaveBeenCalledTimes(1));
  });

  test("overlay do launcher liga sem o Prisma e grava a lista de jogos", async () => {
    status = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    mount();
    const r = await waitFor(() => row("Overlay do launcher"));
    expect(r.getAttribute("aria-disabled")).toBeNull();
    act(() => focus.setFocus(r));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("overlay_games", "[7]"));
  });

  test("equalizador só aparece com sound.eq e envia eq_profile ao trocar", async () => {
    status = { ...status, caps: ["options"] };
    game = { ...game, eqProfiles: ["FPS", "Música"] };
    mount();
    await waitFor(() => expect(row("Limite de FPS").getAttribute("aria-disabled")).toBeNull());
    expect(screen.queryByText("Equalizador")).toBeNull();

    cleanup();
    status = { ...status, caps: ["options", "sound.eq"] };
    mount();
    await waitFor(() => expect(row("Equalizador").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("Equalizador")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { eq_profile: "FPS" } }));
  });

  test("áudio inclui Padrão do Windows ('') na saída e na entrada", async () => {
    status = { ...status, caps: ["options", "sound.devices"] };
    game = {
      ...game,
      audioIn: [{ id: "mic", name: "Microfone", default: true }],
      audioInId: "",
    };
    mount();
    await waitFor(() => expect(row("Saída de áudio").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("Saída de áudio")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { audio_out: "" } }));
    await waitFor(() => expect(row("Saída de áudio")).toHaveTextContent(/Padrão do Windows/));

    act(() => focus.setFocus(row("Entrada de áudio")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { audio_in: "mic" } }));

    // Sem sound.devices, linhas mostradas pelos aparelhos ficam desabilitadas.
    cleanup();
    status = { ...status, caps: ["options"] };
    mount();
    await waitFor(() => expect(row("Saída de áudio")).toHaveAttribute("aria-disabled", "true"));
    expect(row("Entrada de áudio")).toHaveAttribute("aria-disabled", "true");
  });

  test("plano de energia e perfil do controle (com mapping ativo) enviam prismaSet", async () => {
    power = { active: "", fixed: "", plans: [{ id: "high", name: "Alto desempenho" }] };
    pad = { active: "", profiles: ["FPS Pad"], mapping: true, stopped: false, bridge: false };
    mount();
    await waitFor(() => expect(row("Energia").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("Energia")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "power_plan", value: "high" }));

    act(() => focus.setFocus(row("Perfil do controle")));
    act(() => void focus.act("right"));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "pad_profile", value: "FPS Pad" }));

    // Com mapping desligado, Perfil do controle fica desabilitado e não envia prismaSet.
    cleanup();
    vi.mocked(api.prismaSet).mockClear();
    pad = { active: "", profiles: ["FPS Pad"], mapping: false, stopped: false, bridge: false };
    mount();
    const padRow = await waitFor(() => row("Perfil do controle"));
    expect(padRow).toHaveAttribute("aria-disabled", "true");
    act(() => focus.setFocus(padRow));
    expect(focus.act("right")).toBe(false);
    expect(api.prismaSet).not.toHaveBeenCalled();
  });

  test("replay e salvar replay funcionam pelo controle", async () => {
    status = { ...status, caps: ["options", "replay.options", "save_replay"] };
    mount();
    await waitFor(() => expect(row("Replay em segundo plano").getAttribute("aria-disabled")).toBeNull());
    act(() => focus.setFocus(row("Replay em segundo plano")));
    act(() => void focus.act("confirm"));
    await waitFor(() =>
      expect(api.prismaSet).toHaveBeenCalledWith(7, {
        key: "game",
        value: { replay: { on: true, secs: 30, target: "screen", resolution: "native", hdr: false } },
      }),
    );

    act(() => focus.setFocus(row("Salvar replay")));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.prismaSaveReplay).toHaveBeenCalled());
  });
});
