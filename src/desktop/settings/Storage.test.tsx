import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";

vi.mock("../../data/api", () => ({
  installMode: vi.fn(),
  mediaSpace: vi.fn(),
  setInstallMode: vi.fn(async () => {}),
  setMediaDir: vi.fn(async () => {}),
  pickFolder: vi.fn(async () => "E:\\midias"),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import Storage from "./Storage";

const base: api.InstallInfo = {
  mode: "install",
  installed: true,
  dataDir: "C:\\Users\\x\\AppData\\Local\\Prisma Launcher",
  mediaDir: "C:\\Users\\x\\AppData\\Local\\Prisma Launcher\\media",
  mediaAppdata: "C:\\Users\\x\\AppData\\Local\\Prisma Launcher\\media",
  mediaLauncher: "D:\\Prisma\\data\\media",
  errors: [],
};

function renderStorage(info: Partial<api.InstallInfo> = {}) {
  vi.mocked(api.installMode).mockResolvedValue({ ...base, ...info });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Storage />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
  vi.mocked(api.mediaSpace).mockResolvedValue({ free: 5 * 1024 ** 3, used: { bytes: 2 * 1024 ** 3, games: 4 } });
});

describe("Configurações › Instalação e dados", () => {
  it("instalado e já na pasta: nada a aplicar; mostra a pasta dos dados e a ocupação", async () => {
    renderStorage();
    expect(await screen.findByRole("radio", { name: "Instalado" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("button", { name: "Aplicar e reabrir" })).not.toBeInTheDocument();
    expect(screen.getByText(base.dataDir)).toBeInTheDocument();
    expect(await screen.findByText(/ocupam 2 GB de 4 jogos \(cerca de 512 MB por jogo\)/)).toBeInTheDocument();
  });

  it("portátil pede confirmação e só então muda", async () => {
    renderStorage();
    fireEvent.click(await screen.findByRole("radio", { name: "Portátil" }));
    expect(screen.queryByRole("checkbox", { name: "Atalho no Menu Iniciar" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar e reabrir" }));
    const dialog = await screen.findByTestId("confirm-dialog");
    expect(api.setInstallMode).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Aplicar e reabrir" }));
    await waitFor(() => expect(api.setInstallMode).toHaveBeenCalledWith("portable", undefined));
  });

  it("exe solto oferece instalar com os atalhos marcados", async () => {
    renderStorage({ installed: false });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Atalho na Área de Trabalho" }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar e reabrir" }));
    fireEvent.click(within(await screen.findByTestId("confirm-dialog")).getByRole("button", { name: "Aplicar e reabrir" }));
    await waitFor(() =>
      expect(api.setInstallMode).toHaveBeenCalledWith("install", { startMenu: true, desktop: true }),
    );
  });

  it("outra pasta de mídias: mostra o destino e move depois do sim", async () => {
    renderStorage();
    fireEvent.click(await screen.findByRole("radio", { name: "Outra pasta" }));
    expect(await screen.findByText("E:\\midias")).toBeInTheDocument();
    await waitFor(() => expect(api.mediaSpace).toHaveBeenCalledWith("E:\\midias"));
    fireEvent.click(screen.getByRole("button", { name: "Mover e reabrir" }));
    fireEvent.click(within(await screen.findByTestId("confirm-dialog")).getByRole("button", { name: "Mover e reabrir" }));
    await waitFor(() => expect(api.setMediaDir).toHaveBeenCalledWith("E:\\midias"));
  });

  it("sem espaço no destino, mover fica bloqueado", async () => {
    vi.mocked(api.mediaSpace).mockResolvedValue({ free: 10, used: { bytes: 2000, games: 1 } });
    renderStorage();
    fireEvent.click(await screen.findByRole("radio", { name: "Pasta do launcher" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não cabe");
    const move = screen.getByRole("button", { name: "Mover e reabrir" });
    expect(move).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(move);
    expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument();
  });

  it("mudança que falhou na abertura aparece como aviso", async () => {
    renderStorage({ errors: [{ kind: "media", path: "E:\midias", detail: "disco cheio" }] });
    expect(await screen.findByRole("alert")).toHaveTextContent("As mídias não foram para E:\midias. (disco cheio)");
  });

  it("no mesmo disco não confere espaço: mover é renomear", async () => {
    vi.mocked(api.mediaSpace).mockResolvedValue({ free: 10, used: { bytes: 2000, games: 1 } });
    renderStorage({ mediaLauncher: "C:\Prisma\data\media" });
    fireEvent.click(await screen.findByRole("radio", { name: "Pasta do launcher" }));
    expect(await screen.findByRole("button", { name: "Mover e reabrir" })).toHaveAttribute("aria-disabled", "false");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sem pasta do launcher possível (instalador), a opção some", async () => {
    renderStorage({ mediaLauncher: null });
    await screen.findByRole("radio", { name: "AppData" });
    expect(screen.queryByRole("radio", { name: "Pasta do launcher" })).not.toBeInTheDocument();
  });
});
