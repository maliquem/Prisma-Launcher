import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameOptions, PrismaStatus } from "../data/types";

let status: PrismaStatus;
let game: Partial<GameOptions>;
let controllers = { pads: [], pad: null as { profiles: string[]; active: string; mapping: boolean; stopped: boolean; bridge: boolean } | null };
vi.mock("../data/api", () => ({
  prismaStatus: vi.fn(async () => status),
  prismaOptions: vi.fn(async () => ({ power: null, pad: controllers.pad, gameRunning: true, exeKnown: true, game })),
  prismaControllers: vi.fn(async () => controllers),
  prismaSet: vi.fn(async () => ({ on: true, level: null })),
  prismaOpenPage: vi.fn(async () => {}),
}));

import * as api from "../data/api";
import { setLang } from "../data/i18n";
import { PrismaPanel } from "./PrismaPanel";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <PrismaPanel gameId={7} />
    </QueryClientProvider>,
  );
}

const card = (title: string) => screen.getByRole("region", { name: title });

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  status = { installed: true, connected: true, appVersion: "1", caps: ["options", "hdr.on_launch", "page.game_profile", "shaders"], protocolMismatch: false };
  controllers = { pads: [], pad: null };
  game = {
    meter: "off",
    fpsLimit: "off",
    autoHdr: null,
    hdrOnLaunch: false,
    hdrMode: "default",
    nativeHdr: null,
    shaders: false,
    shaderPreset: "",
    shaderPresets: [],
    audioOut: [],
    audioIn: [],
    eqProfiles: [],
    eqProfile: "",
  };
});

describe("PrismaPanel: HDR e shaders", () => {
  test("HDR vale ao abrir, shaders agora, e Ajustar no Prisma abre o perfil do jogo", async () => {
    mount();
    const hdr = await screen.findByRole("region", { name: "HDR e shaders" });
    // Largo, o cartão espalha as linhas lado a lado; aqui é uma opção por linha, como os outros.
    expect(hdr.classList.contains("wide")).toBe(false);
    const hdrRow = screen.getByRole("switch", { name: /HDR ao abrir o jogo/ });
    expect(hdr.contains(hdrRow)).toBe(true);
    expect(hdrRow.textContent).toMatch(/AO ABRIR/);
    expect(screen.getByRole("switch", { name: /Shaders/ }).textContent).toMatch(/AGORA/);
    expect(card("Imagem e controle").textContent).not.toMatch(/HDR/);
    const adjust = screen.getByRole("button", { name: "Ajustar no Prisma" });
    await waitFor(() => expect((adjust as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(adjust);
    expect(api.prismaOpenPage).toHaveBeenCalledWith("game_profile");
  });

  test("modo, HDR próprio, shaders e preset: uma linha cada, só com as capacidades do Prisma", async () => {
    status = { ...status, caps: ["options", "hdr.mode", "hdr.native", "shaders", "shaders.preset", "nvidia"] };
    game = { ...game, hdrMode: "rtx", shaderPresets: [String.raw`crt\crt-lottes.slangp`] };
    mount();
    const hdr = await screen.findByRole("region", { name: "HDR e shaders" });
    await screen.findByRole("button", { name: /Modo/ });
    expect(hdr.textContent).toMatch(/Modo.*RTX HDR \(NVIDIA\)/);
    expect(hdr.textContent).toMatch(/Preset.*Nenhum/);
    expect(hdr.textContent).not.toMatch(/ainda não lê/);
    fireEvent.click(screen.getByRole("switch", { name: /Shaders/ }));
    expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { shaders: true } });
  });

  test("Prisma antigo, sem a página do perfil: botão desligado e o motivo à vista", async () => {
    status = { ...status, caps: ["options"] };
    mount();
    const adjust = await screen.findByRole("button", { name: "Ajustar no Prisma" });
    expect((adjust as HTMLButtonElement).disabled).toBe(true);
    expect(card("HDR e shaders").textContent).toMatch(/versão nova do Prisma/);
    // Sem as capacidades novas, nem o modo nem os shaders aparecem.
    expect(card("HDR e shaders").textContent).not.toMatch(/Preset|Modo/);
  });

  test("equalizador e alternâncias de controle aparecem só com cada capacidade anunciada", async () => {
    status = {
      ...status,
      caps: ["options", "sound.eq", "controllers.mapping", "controllers.bridge", "controllers.keyboard"],
    };
    game = { ...game, eqProfiles: ["FPS"], eqProfile: "" };
    controllers = {
      pads: [],
      pad: { profiles: ["Base"], active: "Base", mapping: true, stopped: false, bridge: true },
    };
    mount();
    const sound = await screen.findByRole("region", { name: "Som" });
    const eqBtn = (await screen.findByRole("button", { name: /^Equalizador/ })) as HTMLButtonElement;
    expect(sound.contains(eqBtn)).toBe(true);
    await waitFor(() => expect(eqBtn.disabled).toBe(false));
    fireEvent.click(eqBtn);
    fireEvent.click(await screen.findByRole("option", { name: "FPS" }));
    expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "game", value: { eq_profile: "FPS" } });

    const img = card("Imagem e controle");
    const mapSw = await waitFor(() => screen.getByRole("switch", { name: "Controle como mouse/teclado" }));
    const stopSw = screen.getByRole("switch", { name: "Pausar mapeamento" });
    expect(img.contains(mapSw)).toBe(true);
    expect(stopSw).toBeEnabled();
    fireEvent.click(mapSw);
    expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "pad_map", value: false });
    fireEvent.click(stopSw);
    expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "pad_stop", value: true });
    const bridgeBtn = screen.getByRole("button", { name: /Ponte Xbox/ });
    expect(bridgeBtn.textContent).toContain("Ligado");
    fireEvent.click(bridgeBtn);
    expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "pad_bridge", value: false });
    fireEvent.click(screen.getByRole("button", { name: /Teclado na tela/ }));
    expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "keyboard", value: null });
  });

  test("perfil do controle fica desabilitado quando o mapeamento está desligado", async () => {
    status = { ...status, caps: ["options", "controllers.mapping"] };
    controllers = {
      pads: [],
      pad: { profiles: ["Base", "Desktop"], active: "", mapping: false, stopped: false, bridge: false },
    };
    mount();
    const padBtn = (await screen.findByRole("button", { name: /Perfil do controle/ })) as HTMLButtonElement;
    expect(padBtn).toBeDisabled();
    fireEvent.click(padBtn);
    expect(api.prismaSet).not.toHaveBeenCalled();
  });
});
