import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import type { GameSummary } from "../../data/types";

const library = [
  { id: 1, name: "Elden Ring", source: "steam", platforms: [] },
  { id: 9, name: "Hades", source: "steam", platforms: [] },
] as unknown as GameSummary[];
vi.mock("../../data/api", () => ({
  downloadPrisma: vi.fn(async () => {}),
  prismaLearnMore: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  pcgwGet: vi.fn(async () => null),
  pickFolder: vi.fn(async () => "D:\Emus\DuckStation"),
}));
vi.mock("../../data/queries", async (orig) => ({
  ...(await orig<typeof import("../../data/queries")>()),
  usePcgw: () => ({ isLoading: false, data: { data: { saves: [{ system: "Windows", path: "%APPDATA%\Hades" }] } } }),
}));
vi.mock("../LibraryContext", () => ({
  useLibrary: () => ({ games: library, isLoading: false }),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { setRunning } from "../../data/running";
import { SaveError, setSavesProvider, type SavesProvider } from "../../data/saves";
import { sampleSaves } from "../../test/savesSample";
import { ToastProvider } from "../../ui/Toast";
import { GameConfigDialog } from "./dialogs";
import EmuSaves from "./EmuSaves";
import SavesPage from "./SavesPage";

function mount(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );
}
let p: SavesProvider;
const use = (o: Parameters<typeof sampleSaves>[0] = {}) => {
  p = sampleSaves({ delay: 0, ...o });
  setSavesProvider(p);
};

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("aba Saves", () => {
  test("restaurar pede confirmação, com o foco em Cancelar", async () => {
    use();
    const restore = vi.spyOn(p, "restore");
    mount(<SavesPage onEmulators={() => {}} />);
    const buttons = await screen.findAllByRole("button", { name: "Restaurar" });
    fireEvent.click(buttons[0]);
    const dlg = await screen.findByTestId("restore-dialog");
    expect(within(dlg).getByRole("button", { name: "Cancelar" })).toHaveAttribute("data-autofocus");
    expect(restore).not.toHaveBeenCalled();

    fireEvent.click(within(dlg).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByTestId("restore-dialog")).toBeNull());
    expect(restore).not.toHaveBeenCalled();

    fireEvent.click(buttons[0]);
    fireEvent.click(within(await screen.findByTestId("restore-dialog")).getByRole("button", { name: "Restaurar este save" }));
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    expect(restore.mock.calls[0][0]).toBe("Elden Ring");
  });

  test("a nuvem da Steam traria arquivos de volta: o aviso fica e passa o jogo para Só o Launcher", async () => {
    use();
    const setGame = vi.spyOn(p, "setGame");
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Restaurar" }))[0]);
    fireEvent.click(within(await screen.findByTestId("restore-dialog")).getByRole("button", { name: "Restaurar este save" }));
    expect(await screen.findByText(/a Steam os baixa de volta ao abrir o jogo: save_r0\.sav/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Passar para Só o Launcher" }));
    await waitFor(() => expect(setGame).toHaveBeenCalledWith("Elden Ring", { steamMode: "launcherOnly" }));
  });

  test("desligar o backup com a nuvem trazendo arquivos oferece religar em Só o Launcher", async () => {
    use();
    const enable = vi.spyOn(p, "enable");
    const setGame = vi.spyOn(p, "setGame");
    const o = await p.overview();
    const hades = o.games.find((g) => g.name === "Hades II")!;
    mount(<GameConfigDialog game={hades} overview={o} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Backup deste jogo/ }));
    expect(await screen.findByText(/religue o backup em Só o Launcher/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Manter o backup em Só o Launcher" }));
    await waitFor(() => expect(setGame).toHaveBeenLastCalledWith("Hades II", { steamMode: "launcherOnly" }));
    expect(enable).toHaveBeenCalledWith({ name: "Hades II", gameId: hades.gameId, source: "Steam", savePath: hades.savePath });
    expect((await p.overview()).games.find((g) => g.name === "Hades II")?.steamCloudOffAt).not.toBeNull();
  });

  test("Desfazer tira o aviso da nuvem da Steam: o save de antes já tem os arquivos", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Restaurar" }))[0]);
    fireEvent.click(within(await screen.findByTestId("restore-dialog")).getByRole("button", { name: "Restaurar este save" }));
    const warn = /a Steam os baixa de volta/;
    await screen.findByText(warn);
    fireEvent.click(screen.getByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(screen.queryByText(warn)).toBeNull());
  });

  test("modo junto: a confirmação avisa que o Steam Cloud desliga até a Steam fechar de novo", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Restaurar" }))[0]);
    expect(within(await screen.findByTestId("restore-dialog")).getByRole("note").textContent).toMatch(/Feche a Steam antes de restaurar/);
  });

  test("editar o slot dá nome e fixa", async () => {
    use();
    const setSlot = vi.spyOn(p, "setSlot");
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findAllByRole("button", { name: /^Editar o slot de/ }))[1]);
    const dlg = await screen.findByTestId("slot-dialog");
    fireEvent.change(within(dlg).getByLabelText("Nome"), { target: { value: "  Antes do chefe " } });
    fireEvent.click(within(dlg).getByRole("checkbox", { name: /Fixar este slot/ }));
    fireEvent.click(within(dlg).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(setSlot).toHaveBeenCalledWith("Elden Ring", expect.any(String), { label: "Antes do chefe", pinned: true }));
    await waitFor(() => expect(screen.queryByTestId("slot-dialog")).toBeNull());
    expect(await screen.findByText("Antes do chefe")).toBeInTheDocument();
  });

  test("conflito: só o slot que veio do outro PC leva a tag de mais novo", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findByText("Hollow Knight: Silksong")).closest("button")!);
    await waitFor(() => expect(screen.getAllByText("mais novo que este PC")).toHaveLength(1));
  });

  test("baixar o .zip de um slot: escolhe a pasta e mostra onde gravou", async () => {
    use();
    const download = vi.spyOn(p, "download");
    vi.mocked(api.pickFolder).mockResolvedValueOnce("D:\\Backups");
    mount(<SavesPage onEmulators={() => {}} />);
    const [first] = await screen.findAllByRole("button", { name: /^Baixar o \.zip de/ });
    fireEvent.click(first);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toBe("Elden Ring");
    expect(download.mock.calls[0][2]).toBe("D:\\Backups");
    expect(await screen.findByText(/^Salvo em D:\\Backups\\Elden Ring - .*\.zip$/)).toBeInTheDocument();
  });

  test("Prisma sem o download: a linha não mostra o botão e pede para atualizar", async () => {
    use();
    const real = p.overview.bind(p);
    vi.spyOn(p, "overview").mockImplementation(async () => ({ ...(await real()), canDownload: false, prismaVersion: "0.9" }));
    mount(<SavesPage onEmulators={() => {}} />);
    await screen.findAllByRole("button", { name: /^Editar o slot/ });
    expect(screen.queryByRole("button", { name: /^Baixar o \.zip de/ })).toBeNull();
    expect(screen.getByText("Atualize o Prisma 0.9 para baixar o .zip de um slot.")).toBeInTheDocument();
  });

  test("o número de slots mostra o N do jogo", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} />);
    expect((await screen.findByTestId("slot-count")).textContent).toMatch(/\/\s*10/);
  });

  test("sem Prisma: explica e oferece baixar", async () => {
    use({ bridge: "noPrisma" });
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("O backup de saves é feito pelo Prisma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Baixar o Prisma" }));
    expect(api.downloadPrisma).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Restaurar" })).toBeNull();
  });

  test("Prisma antigo: pede atualizar com a versão, e o protocolo diferente diz para atualizar os dois", async () => {
    use({ bridge: "noPrisma" });
    const real = p.overview.bind(p);
    const ov = vi.spyOn(p, "overview").mockImplementation(async () => ({ ...(await real()), oldPrisma: { version: "0.9", mismatch: false } }));
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("Atualize o Prisma")).toBeInTheDocument();
    expect(screen.getByText(/O Prisma 0\.9 ainda não tem o backup/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Baixar o Prisma novo" }));
    expect(api.downloadPrisma).toHaveBeenCalled();
    ov.mockImplementation(async () => ({ ...(await real()), oldPrisma: { version: "2.0", mismatch: true } }));
    cleanup();
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText(/Atualize os dois/)).toBeInTheDocument();
  });

  test("restaurar com a Steam aberta: o aviso fica e Tentar de novo repete o pedido", async () => {
    use();
    const real = p.restore.bind(p);
    const restore = vi.spyOn(p, "restore").mockRejectedValueOnce(new SaveError("steam_open")).mockImplementation(real);
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findAllByRole("button", { name: "Restaurar" }))[0]);
    fireEvent.click(within(await screen.findByTestId("restore-dialog")).getByRole("button", { name: "Restaurar este save" }));
    expect(await screen.findByText(/Feche a Steam para restaurar/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
    expect(restore.mock.calls[1]).toEqual(restore.mock.calls[0]);
  });

  test("com o jogo aberto, Restaurar fica cinza e o detalhe pede para fechar", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} />);
    await screen.findAllByRole("button", { name: "Restaurar" });
    act(() => setRunning(1, true));
    try {
      expect(await screen.findByText("Feche o jogo antes de restaurar.")).toBeInTheDocument();
      screen.getAllByRole("button", { name: "Restaurar" }).forEach((b) => expect(b).toBeDisabled());
    } finally {
      act(() => setRunning(1, false));
    }
    await waitFor(() => screen.getAllByRole("button", { name: "Restaurar" }).forEach((b) => expect(b).toBeEnabled()));
  });

  test("o jogo abriu com o diálogo de restaurar aberto: confirmar fica cinza", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} />);
    const btn = (await screen.findAllByRole("button", { name: "Restaurar" })).find((b) => !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(btn);
    const dlg = await screen.findByTestId("restore-dialog");
    const confirm = within(dlg).getAllByRole("button").at(-1)!;
    expect(confirm).toBeEnabled();
    act(() => setRunning(1, true));
    try {
      expect(confirm).toBeDisabled();
    } finally {
      act(() => setRunning(1, false));
    }
  });

  test("pelo menu do jogo: com backup abre no jogo, sem backup abre o diálogo de ligar", async () => {
    use();
    mount(<SavesPage onEmulators={() => {}} initialId={9} />);
    const dlg = await screen.findByRole("dialog");
    expect(dlg.textContent).toMatch(/Hades/);
    expect(dlg.textContent).toMatch(/%APPDATA%\Hades/);
  });

  test("sem login: manda entrar pelo Prisma", async () => {
    use({ bridge: "noLogin" });
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("Entre no Google Drive pelo Prisma")).toBeInTheDocument();
  });

  test("Backup desligado no Prisma: avisa, oferece abrir o Prisma e atualiza ao focar ou tentar de novo", async () => {
    use({ bridge: "disabled" });
    const open = vi.spyOn(p, "openPrisma");
    const real = p.overview.bind(p);
    let ready = false;
    vi.spyOn(p, "overview").mockImplementation(async () =>
      ready ? { ...(await real()), bridge: "ready" } : real(),
    );
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("O Backup está desligado no Prisma")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir o Prisma" }));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));

    // Ao ligar o Backup no Prisma e clicar em Tentar de novo (ou voltar o foco), entra em ready.
    ready = true;
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByRole("heading", { name: "Elden Ring" })).toBeInTheDocument();
  });

  test("Backup desligado no Prisma: voltar o foco na janela reconsulta o resumo", async () => {
    use({ bridge: "disabled" });
    const overview = vi.spyOn(p, "overview");
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("O Backup está desligado no Prisma")).toBeInTheDocument();
    const calls = overview.mock.calls.length;
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(overview.mock.calls.length).toBeGreaterThan(calls));
  });
});

describe("emuladores", () => {
  test("na aba Saves: Enviar agora manda os arquivos e o aviso de versão aparece", async () => {
    use();
    const send = vi.spyOn(p, "backupEmulator");
    mount(<SavesPage onEmulators={() => {}} />);
    fireEvent.click((await screen.findByText("DuckStation")).closest("button")!);
    expect(await screen.findByText(/O save state mais novo veio do/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar agora" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("duckstation"));
  });

  test("Escolher outra pasta grava a pasta escolhida", async () => {
    use();
    const set = vi.spyOn(p, "setEmulator");
    mount(<EmuSaves emu={{ preset: "duckstation", name: "DuckStation" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Escolher outra pasta…" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith("duckstation", { dir: "D:\Emus\DuckStation" }));
  });

  test("o aviso do save state aparece com states ligados e some ao desligar", async () => {
    use();
    mount(<EmuSaves emu={{ preset: "duckstation", name: "DuckStation" }} />);
    expect(await screen.findByTestId("state-warning")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Save states/ }));
    await waitFor(() => expect(screen.queryByTestId("state-warning")).toBeNull());
  });

  test("só saves: sem aviso", async () => {
    use();
    mount(<EmuSaves emu={{ preset: "pcsx2", name: "PCSX2" }} />);
    await screen.findByText("Backup de saves");
    expect(screen.queryByTestId("state-warning")).toBeNull();
  });

  test("ainda não escolhido: pergunta antes", async () => {
    use();
    mount(<EmuSaves emu={{ preset: "retroarch", name: "RetroArch" }} />);
    expect(await screen.findByText("Fazer backup de saves e save states do RetroArch?")).toBeInTheDocument();
  });

  test("emulador que guarda o save ao lado da ROM: pede a pasta antes de ligar", async () => {
    use();
    const set = vi.spyOn(p, "setEmulator");
    mount(<EmuSaves emu={{ preset: "melonds", name: "melonDS" }} />);
    expect(await screen.findByText(/não achou uma pasta de saves do melonDS/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ligar o backup" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Saves/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Escolher a pasta…" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith("melonds", { dir: expect.any(String) }));
  });

  test("emulador sem pasta de save state: não oferece os states", async () => {
    use();
    const set = vi.spyOn(p, "setEmulator");
    mount(<EmuSaves emu={{ preset: "cemu", name: "Cemu" }} />);
    expect(await screen.findByText("Fazer backup dos saves do Cemu?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Saves e save states" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Save states/ })).toBeNull();
    expect(screen.getByText(/não tem pasta de save state/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ligar o backup" }));
    await waitFor(() => expect(set).toHaveBeenCalledWith("cemu", { saves: true, states: false }));
  });

  test("jogos encontrados no Google Drive aparecem e permitem escolher a pasta neste PC", async () => {
    use({ empty: true, driveGames: ["Silent Hill 2"] });
    const enable = vi.spyOn(p, "enable");
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("No Google Drive")).toBeInTheDocument();
    expect(screen.getByText("em outro PC")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Silent Hill 2/ }));
    expect(await screen.findByRole("heading", { name: "Silent Hill 2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Escolher a pasta…" }));
    await waitFor(() =>
      expect(enable).toHaveBeenCalledWith({ name: "Silent Hill 2", gameId: null, source: "PC", savePath: "D:\Emus\DuckStation" }),
    );
  });

  test("jogo em nopath mostra os slots sem Restaurar nem Nomear (só Baixar)", async () => {
    use();
    const origOverview = p.overview.bind(p);
    vi.spyOn(p, "overview").mockImplementation(async () => {
      const o = await origOverview();
      o.games = [{ ...o.games[0], state: "nopath", savePath: null, slotCount: 1 }];
      return o;
    });
    vi.spyOn(p, "slots").mockResolvedValue([
      { name: "slot-1", at: 1_700_000_000, pc: "NOTEBOOK", size: 2048, beforeRestore: false, sameAsLocal: false, label: null, pinned: false },
    ]);
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("Falta a pasta do save")).toBeInTheDocument();
    expect(await screen.findByText("NOTEBOOK")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restaurar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Nomear" })).toBeNull();
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeInTheDocument();
  });
});
