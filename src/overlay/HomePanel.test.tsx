import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { GameOptions, PrismaStatus } from "../data/types";

let status: PrismaStatus;
let game: GameOptions;
let gameRunning: boolean;

vi.mock("../data/api", async (orig) => ({
  ...(await orig<typeof import("../data/api")>()),
  prismaStatus: vi.fn(async () => status),
  prismaOptions: vi.fn(async () => ({ power: null, pad: null, gameRunning, exeKnown: true, game })),
  prismaSet: vi.fn(async (_id: number, c: { key: string; value?: unknown }) => {
    if (c.key === "record") return { on: !game.recording, level: null };
    return { on: null, level: null };
  }),
  getAchievements: vi.fn(async () => ({ items: [] })),
  getSessions: vi.fn(async () => []),
  getSetting: vi.fn(async () => null),
  prismaFilesStatus: vi.fn(async () => ({ active: true, peers: [], transfers: [] })),
  prismaFilesSetActive: vi.fn(async () => {}),
  prismaFilesDownload: vi.fn(async () => 55),
  prismaFilesCancel: vi.fn(async () => {}),
}));

vi.mock("../data/social/queries", () => ({
  useFriends: () => ({ data: [] }),
  usePresence: () => ({ data: {} }),
  useSocialStatus: () => ({ data: { state: "offline" } }),
}));

import * as api from "../data/api";
import { setLang } from "../data/i18n";
import { ToastProvider } from "../ui/Toast";
import { HomePanel } from "./HomePanel";

function mount(since: number | null = null, set = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <HomePanel
          gameId={7}
          sessionStart={null}
          rec={{ since, set }}
          replayFlash={0}
          onSaveReplay={() => {}}
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return set;
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  gameRunning = true;
  status = {
    installed: true,
    connected: true,
    appVersion: "2.5.0",
    caps: ["options", "capture.record_screen", "capture.record_window", "capture.record_state"],
    protocolMismatch: false,
  };
  game = {
    meter: "off",
    fpsLimit: "off",
    hdr: null,
    autoHdr: null,
    autoHdrWindows: false,
    hdrOnLaunch: false,
    hdrMode: "default",
    nativeHdr: null,
    shaders: false,
    shaderPreset: "",
    shaderPresets: [],
    audioOut: [],
    audioIn: [],
    audioOutId: "",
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

describe("HomePanel: gravação", () => {
  test("libera Só o jogo com capture.record_window e alterna entre tela e janela do jogo", async () => {
    const setRec = mount(null);
    const onlyGame = await screen.findByRole("radio", { name: "Só o jogo" });
    await waitFor(() => expect(onlyGame).toBeEnabled());
    fireEvent.click(onlyGame);
    expect(screen.getByText("Só a janela do jogo, até você parar.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Começar gravação/ }));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "record", value: "game" }));
    expect(setRec).toHaveBeenCalledWith(expect.any(Number));
  });

  test("com gravação já ativa em game, mostra Parar gravação sem estado local", async () => {
    game = { ...game, recording: true, recordingTarget: "game" };
    const setRec = mount(1_700_000_000_000);
    const stop = await screen.findByRole("button", { name: /Parar gravação/ });
    await waitFor(() => expect(stop).toBeEnabled());
    expect(screen.getByRole("radio", { name: "Só o jogo" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(stop);
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "record", value: "game" }));
    expect(setRec).toHaveBeenCalledWith(null);
  });

  test("sem gameRunning, Só o jogo fica desabilitado com aviso", async () => {
    gameRunning = false;
    status = { ...status, caps: ["options", "capture.record_window"] };
    mount(null);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Começar gravação/ })).toBeDisabled(),
    );
    expect(screen.getByText("Abra o jogo para gravar só ele.")).toBeInTheDocument();
  });

  test("sem exeKnown ainda mostra gravação ao vivo pelo estado global e permite parar", async () => {
    gameRunning = false;
    status = { ...status, caps: ["options", "capture.record_window", "capture.record_state"] };
    vi.mocked(api.prismaOptions).mockResolvedValueOnce({
      power: null,
      pad: null,
      gameRunning: false,
      exeKnown: false,
      recording: true,
      recordingTarget: "game",
      game: null,
    });
    mount(null);
    const stopBtn = await screen.findByRole("button", { name: /Parar gravação/ });
    expect(stopBtn).toBeEnabled();
    fireEvent.click(stopBtn);
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(7, { key: "record", value: "game" }));
  });

  test("saída de áudio inclui Padrão do Windows ('') no início", async () => {
    status = { ...status, caps: ["options", "sound.devices"] };
    game = { ...game, audioOut: [{ id: "spk1", name: "Caixa", default: false }], audioOutId: "" };
    mount(null);
    await waitFor(() =>
      expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Padrão do Windows", "Caixa"]),
    );
    expect(screen.getAllByRole("radio")[0]).toHaveAttribute("aria-checked", "true");
  });

  test("com capacidade files, mostra transferências e arquivos de colegas e baixa para pasta padrão", async () => {
    status = { ...status, caps: ["options", "files"] };
    const sampleFiles = {
      active: true,
      peers: [
        {
          id: "peer-ana",
          name: "PC da Ana",
          online: true,
          inSession: true,
          role: "Convidado",
          route: "direto",
          allowed: true,
          items: [{ id: 12, name: "patch.zip", isDir: false, bytes: 1024, fileCount: 1 }],
        },
      ],
      transfers: [
        {
          id: 55,
          peerId: "peer-ana",
          shareId: 12,
          name: "ativo.bin",
          upload: false,
          state: "running" as const,
          doneBytes: 512,
          totalBytes: 1024,
          rateBps: 256,
          dest: null,
          error: null,
        },
      ],
    };
    vi.mocked(api.prismaFilesStatus).mockResolvedValue(sampleFiles);
    vi.mocked(api.prismaFilesDownload).mockResolvedValue(55);
    vi.mocked(api.prismaFilesCancel).mockResolvedValue(undefined);
    mount(null);
    const card = await screen.findByTestId("ov-files-card");
    expect(card).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar arquivo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Baixar" }));
    await waitFor(() => expect(api.prismaFilesDownload).toHaveBeenCalledWith("peer-ana", 12, null));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(api.prismaFilesCancel).toHaveBeenCalledWith(55));
  });

  test("botão de mudo respeita game.muted mesmo quando volume > 0", async () => {
    status = { ...status, caps: ["options", "sound.game_volume"] };
    game = { ...game, volume: 80, muted: true };
    mount(null);
    const muteBtn = await screen.findByRole("button", { name: "Mudo" });
    await waitFor(() => expect(muteBtn).toHaveAttribute("aria-pressed", "true"));
  });
});
