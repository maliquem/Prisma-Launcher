import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../data/api", () => ({
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => ({ installed: true, connected: true, appVersion: "1.2", caps: [], protocolMismatch: false })),
  prismaReconnect: vi.fn(async () => ({ installed: true, connected: true, appVersion: "1.2", caps: ["options"], protocolMismatch: false })),
  prismaLearnMore: vi.fn(async () => {}),
  listGames: vi.fn(async () => []),
  refreshAchievements: vi.fn(async () => {}),
  sessionsList: vi.fn(async () => []),
  saveCsv: vi.fn(async () => "C:\\Documentos\\Prisma Launcher\\sessoes.csv"),
  pickExe: vi.fn(async () => null as string | null),
  pickFolder: vi.fn(async () => null as string | null),
  scanFolder: vi.fn(async () => [] as string[]),
  addManualGame: vi.fn(async () => 42),
  prismaFilesStatus: vi.fn(async () => ({ active: false, peers: [], transfers: [] })),
  prismaFilesSetActive: vi.fn(async (_active: boolean) => {}),
  prismaFilesAdd: vi.fn(async () => {}),
  prismaFilesRemove: vi.fn(async () => {}),
  prismaFilesDownload: vi.fn(async () => 1),
  prismaFilesCancel: vi.fn(async () => {}),
}));

vi.mock("../../data/social/api", () => ({
  socialStatus: vi.fn(async () => ({ enabled: true, online: true, nodeId: "me", name: "Eu", maxGroup: 8, myGame: null, localOnly: false, localAddrs: [] })),
  socialSettingsGet: vi.fn(async () => ({ relay: "", localOnly: false, showGame: true, name: "Eu", notify: {}, dnd: false, networks: ["direto", "rele"], netsOff: [], noiseSuppress: true, echoCancel: true })),
  socialSettingsSet: vi.fn(async () => {}),
  socialDisable: vi.fn(async () => {}),
  socialFriends: vi.fn(async () => []),
  socialAudioDevices: vi.fn(async () => ({ inputs: [], outputs: [], echoCancel: true })),
}));

import * as api from "../../data/api";
import * as socialApi from "../../data/social/api";
import { setLang } from "../../data/i18n";
import { ToastProvider } from "../../ui/Toast";
import { FocusProvider } from "../focus/Focus";
import { setSavesProvider } from "../../data/saves";
import { sampleSaves } from "../../test/savesSample";
import { Settings } from "./Settings";

const row = (label: string) => screen.getByText(label).closest<HTMLElement>("[data-f]")!;

function mount(onBack = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <FocusProvider>
          <Settings onBack={onBack} />
        </FocusProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { onBack };
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("Settings (tela cheia)", () => {
  test("mudar o idioma grava 'lang'", async () => {
    mount();
    fireEvent.click(row("Idioma"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("lang", "en"));
    setLang("pt-BR");
  });

  test("abrir em tela cheia grava ui.start_fullscreen", async () => {
    mount();
    fireEvent.click(row("Ao abrir o launcher"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.start_fullscreen", "1"));
  });

  test("bloquear anúncios no navegador (ligado por padrão) grava browser.adblock", async () => {
    mount();
    fireEvent.click(row("Bloquear anúncios no navegador"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("browser.adblock", "false"));
  });

  test("exportar sessões de todos grava em Documentos e avisa o caminho", async () => {
    mount();
    // A linha só age quando a biblioteca chega.
    const label = "Exportar sessões de todos os jogos";
    await waitFor(() => expect(row(label)).not.toHaveAttribute("aria-disabled"));
    fireEvent.click(row(label));
    expect(await screen.findByText(/Sessões exportadas: C:/)).toBeInTheDocument();
    expect(vi.mocked(api.saveCsv).mock.calls[0]).toEqual([
      expect.stringMatching(/^sessoes-prisma-.*\.csv$/),
      expect.any(String),
    ]);
  });

  test("Saves: slots, sincronizar e Steam Cloud gravam na configuração", async () => {
    const p = sampleSaves({ delay: 0 });
    setSavesProvider(p);
    const setConfig = vi.spyOn(p, "setConfig");
    mount();
    const slots = "Slots por jogo";
    await screen.findByText(slots);
    fireEvent.click(row(slots));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ keepDefault: 15 }));
    fireEvent.click(row("Sincronizar antes de abrir o jogo"));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ syncBeforeLaunch: false }));
    fireEvent.click(row("Steam Cloud nos jogos da Steam"));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ steamMode: "launcherOnly" }));
    // De volta a junto: o Steam Cloud religa e a gaveta diz o que a nuvem traz de volta.
    fireEvent.click(row("Steam Cloud nos jogos da Steam"));
    expect((await screen.findByTestId("tv-steamback")).textContent).toMatch(/Elden Ring: save_r0\.sav/);
  });

  test("Saves: slots fora da volta (12, do desktop) seguem para o próximo maior", async () => {
    const p = sampleSaves({ delay: 0 });
    await p.setConfig({ keepDefault: 12 });
    setSavesProvider(p);
    const setConfig = vi.spyOn(p, "setConfig");
    mount();
    await screen.findByText("Slots por jogo");
    fireEvent.click(row("Slots por jogo"));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ keepDefault: 15 }));
  });

  test("Saves: o nome deste PC vem do teclado na tela", async () => {
    const p = sampleSaves({ delay: 0 });
    setSavesProvider(p);
    const pc = (await p.overview()).config.pc;
    const setConfig = vi.spyOn(p, "setConfig");
    mount();
    await screen.findByText("Nome deste PC");
    fireEvent.click(row("Nome deste PC"));
    await waitFor(() => expect(document.querySelector(".tv-kb")).not.toBeNull());
    fireEvent.click(screen.getByText("A", { selector: ".tv-kb button" }));
    fireEvent.click(screen.getByText("OK", { selector: ".tv-kb button" }));
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ pc: `${pc}a` }));
    expect(document.querySelector(".tv-kb")).toBeNull();
  });

  test("Saves sem Prisma: uma linha só, que explica", async () => {
    setSavesProvider(sampleSaves({ delay: 0, bridge: "noPrisma" }));
    mount();
    expect(await screen.findByText("O backup de saves é feito pelo Prisma")).toBeInTheDocument();
    expect(screen.queryByText("Slots por jogo")).toBeNull();
  });

  test("chaves de API mandam para o desktop", () => {
    mount();
    expect(screen.getAllByText("Abra no desktop").length).toBeGreaterThan(0);
  });

  test("Saves: teto de slots vai até 1000 e Emuladores permite configurar saves", async () => {
    const p = sampleSaves({ delay: 0 });
    await p.setConfig({ keepDefault: 50 });
    setSavesProvider(p);
    const setConfig = vi.spyOn(p, "setConfig");
    const setEmu = vi.spyOn(p, "setEmulator");
    mount();
    await screen.findByText("Slots por jogo");
    for (const next of [100, 200, 500, 1000]) {
      fireEvent.click(row("Slots por jogo"));
      await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ keepDefault: next }));
      await waitFor(() => expect(row("Slots por jogo")).toHaveTextContent(String(next)));
    }

    // Emuladores: Dolphin aparece desligado na lista e abre EmuSavesOverlay.
    fireEvent.click(row("Dolphin"));
    const emuView = await screen.findByTestId("tv-emu-saves");
    expect(emuView).toBeInTheDocument();
    fireEvent.click(within(emuView).getByText("Saves").closest("[data-f]")!);
    await waitFor(() => expect(setEmu).toHaveBeenCalledWith("dolphin", { saves: true, states: false }));
  });

  test("Biblioteca: adicionar jogo manual por .exe ou varredura de pasta", async () => {
    vi.mocked(api.pickExe).mockResolvedValueOnce("D:\\Jogos\\Indie\\game.exe");
    mount();
    fireEvent.click(row("Adicionar jogo"));
    const addView = await screen.findByTestId("tv-add-manual");
    expect(addView).toBeInTheDocument();

    fireEvent.click(screen.getByText("Nome (opcional)").closest("[data-f]")!);
    await waitFor(() => expect(document.querySelector(".tv-kb")).not.toBeNull());
    fireEvent.click(screen.getByText("A", { selector: ".tv-kb button" }));
    fireEvent.click(screen.getByText("OK", { selector: ".tv-kb button" }));
    fireEvent.click(screen.getByText("ESCOLHER EXECUTÁVEL").closest("[data-f]")!);
    await waitFor(() => expect(api.addManualGame).toHaveBeenCalledWith("D:\\Jogos\\Indie\\game.exe", "a"));
    await waitFor(() => expect(addView.isConnected).toBe(false));

    vi.mocked(api.pickFolder).mockResolvedValueOnce("D:\\Jogos");
    vi.mocked(api.scanFolder).mockResolvedValueOnce(["D:\\Jogos\\A\\a.exe", "D:\\Jogos\\B\\b.exe"]);
    fireEvent.click(row("Adicionar jogo"));
    await screen.findByTestId("tv-add-manual");
    fireEvent.click(screen.getByText("VARRER UMA PASTA").closest("[data-f]")!);
    await screen.findByText("a.exe");
    fireEvent.click(screen.getByText("a.exe").closest("[data-f]")!);
    fireEvent.click(screen.getByText("ADICIONAR 1").closest("[data-f]")!);
    await waitFor(() => expect(api.addManualGame).toHaveBeenCalledWith("D:\\Jogos\\A\\a.exe", null));
  });

  test("Prisma com capacidade files mostra chave Arquivos P2P e alterna estado", async () => {
    vi.mocked(api.prismaStatus).mockResolvedValue({
      installed: true,
      connected: true,
      appVersion: "2.5.3",
      caps: ["files"],
      protocolMismatch: false,
    });
    mount();
    const filesRow = (await screen.findByText("Arquivos P2P")).closest<HTMLElement>("[data-f]")!;
    fireEvent.click(filesRow);
    await waitFor(() => expect(api.prismaFilesSetActive).toHaveBeenCalledWith(true));
  });

  test("Social mostra aviso específico para relay padrão, próprio e local", async () => {
    const get = vi.mocked(socialApi.socialSettingsGet);
    const base = { relay: "", localOnly: false, showGame: true, name: "Eu", notify: {}, dnd: false, networks: ["direto", "rele"], netsOff: [], noiseSuppress: true, echoCancel: true };

    get.mockResolvedValueOnce({ ...base, relay: "", localOnly: false });
    const { unmount } = (() => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(<QueryClientProvider client={qc}><ToastProvider><FocusProvider><Settings onBack={vi.fn()} /></FocusProvider></ToastProvider></QueryClientProvider>);
    })();
    expect(await screen.findByText(/Relay: Padrão \(n0, público para teste\)/)).toBeInTheDocument();
    expect(screen.getByText(/público para testes e costuma ser lento/i)).toBeInTheDocument();
    unmount();

    get.mockResolvedValueOnce({ ...base, relay: "https://meu.relay", localOnly: false });
    mount();
    expect(await screen.findByText(/Relay: https:\/\/meu\.relay/)).toBeInTheDocument();
    expect(screen.getByText(/Todos os seus amigos precisam usar o mesmo relay/i)).toBeInTheDocument();
    unmount();

    get.mockResolvedValueOnce({ ...base, relay: "", localOnly: true });
    mount();
    expect(await screen.findByText(/Relay: Só ZeroTier \/ LAN/)).toBeInTheDocument();
    expect(screen.getByText(/mDNS/)).toBeInTheDocument();
  });

  test("Tela cheia: formato do relógio grava fullscreen.clock_format (24h / 12h)", async () => {
    mount();
    fireEvent.click(row("Formato do relógio"));
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("fullscreen.clock_format", "12h"));
  });

  test("05 Prisma mostra reconectar, capacidades ativas e controles do Overlay", async () => {
    vi.mocked(api.prismaStatus).mockResolvedValue({
      installed: true,
      connected: true,
      appVersion: "2.6.0",
      caps: ["options", "share_invite", "capture.record_screen"],
      protocolMismatch: false,
    });
    mount();
    const recon = (await screen.findByText("Reconectar ao Prisma")).closest<HTMLElement>("[data-f]")!;
    expect(await screen.findByText("share_invite")).toBeInTheDocument();
    expect(screen.getByText("capture.record_screen")).toBeInTheDocument();
    expect(screen.getByText("Overlay do Prisma em todos os jogos")).toBeInTheDocument();
    expect(screen.getByText("Desligar a Barra de Jogo do Windows")).toBeInTheDocument();
    fireEvent.click(recon);
    await waitFor(() => expect(api.prismaReconnect).toHaveBeenCalledTimes(1));
  });
});
