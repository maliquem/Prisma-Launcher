import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("../../data/api", () => ({
  downloadPrisma: vi.fn(async () => {}),
  prismaLearnMore: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
  pickFolder: vi.fn(async () => "D:\\Backups"),
}));
vi.mock("../LibraryContext", () => ({
  useLibrary: () => ({ games: [], isLoading: false }),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { setSavesProvider, type SavesProvider } from "../../data/saves";
import { sampleSaves } from "../../data/savesSample";
import { ToastProvider } from "../../ui/Toast";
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
    mount(<SavesPage onEmulators={() => {}} />);
    const [first] = await screen.findAllByRole("button", { name: /^Baixar o \.zip de/ });
    fireEvent.click(first);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toBe("Elden Ring");
    expect(download.mock.calls[0][2]).toBe("D:\\Backups");
    expect(await screen.findByText(/^Salvo em D:\\Backups\\Elden Ring - .*\.zip$/)).toBeInTheDocument();
  });

  test("Prisma sem o download: a linha não mostra o botão", async () => {
    use();
    const real = p.overview.bind(p);
    vi.spyOn(p, "overview").mockImplementation(async () => ({ ...(await real()), canDownload: false }));
    mount(<SavesPage onEmulators={() => {}} />);
    await screen.findAllByRole("button", { name: /^Editar o slot/ });
    expect(screen.queryByRole("button", { name: /^Baixar o \.zip de/ })).toBeNull();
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

  test("sem login: manda entrar pelo Prisma", async () => {
    use({ bridge: "noLogin" });
    mount(<SavesPage onEmulators={() => {}} />);
    expect(await screen.findByText("Entre no Google Drive pelo Prisma")).toBeInTheDocument();
  });
});

describe("emuladores", () => {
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
});
