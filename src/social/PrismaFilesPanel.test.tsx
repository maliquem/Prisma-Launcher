import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaFilesStatus } from "../data/types";

const api = vi.hoisted(() => ({
  prismaFilesStatus: vi.fn<() => Promise<PrismaFilesStatus>>(),
  prismaFilesSetActive: vi.fn(async (_active: boolean) => {}),
  prismaFilesAdd: vi.fn(async (_paths: string[]) => {}),
  prismaFilesRemove: vi.fn(async (_shareId: number) => {}),
  prismaFilesDownload: vi.fn(async (_peerId: string, _shareId: number, _dest: string | null) => 77),
  prismaFilesCancel: vi.fn(async (_transferId: number) => {}),
  pickFiles: vi.fn(async () => ["C:/Jogos/save.zip"]),
  pickFolders: vi.fn(async () => ["C:/Jogos/Pasta"]),
  pickFolder: vi.fn(async () => "D:/Recebidos"),
  prismaOpenPage: vi.fn(async (_page: string) => {}),
}));

vi.mock("../data/api", () => api);

import { setLang } from "../data/i18n";
import { ToastProvider } from "../ui/Toast";
import { PrismaFilesPanel } from "./PrismaFilesPanel";

function sampleStatus(over: Partial<PrismaFilesStatus> = {}): PrismaFilesStatus {
  return {
    active: true,
    peers: [
      {
        id: "local",
        name: "Meu PC",
        online: true,
        inSession: false,
        role: "Este PC",
        route: "",
        allowed: true,
        items: [{ id: 10, name: "save.bin", isDir: false, bytes: 2048, fileCount: 1 }],
      },
      {
        id: "peer-1",
        name: "PC da Ana",
        online: true,
        inSession: true,
        role: "Convidado",
        route: "direto",
        allowed: true,
        items: [{ id: 20, name: "mods", isDir: true, bytes: 4096, fileCount: 3 }],
      },
      {
        id: "peer-blocked",
        name: "PC Bloqueado",
        online: true,
        inSession: false,
        role: "Pareado",
        route: "relé",
        allowed: false,
        items: [{ id: 30, name: "segredo.zip", isDir: false, bytes: 1024, fileCount: 1 }],
      },
    ],
    transfers: [
      {
        id: 77,
        peerId: "peer-1",
        shareId: 20,
        name: "mods",
        upload: false,
        state: "running",
        doneBytes: 1024,
        totalBytes: 4096,
        rateBps: 512,
        dest: "D:/Dest",
        error: null,
      },
    ],
    ...over,
  };
}

function mount(props: { inOverlay?: boolean; compact?: boolean; onBack?: () => void } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <PrismaFilesPanel {...props} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  api.prismaFilesStatus.mockResolvedValue(sampleStatus());
  api.prismaFilesSetActive.mockResolvedValue(undefined);
  api.prismaFilesAdd.mockResolvedValue(undefined);
  api.prismaFilesRemove.mockResolvedValue(undefined);
  api.prismaFilesDownload.mockResolvedValue(77);
  api.prismaFilesCancel.mockResolvedValue(undefined);
});

describe("PrismaFilesPanel", () => {
  it("carrega status, adiciona arquivo, troca destino, baixa de par permitido e cancela transferência", async () => {
    mount();
    expect(await screen.findByText("save.bin")).toBeInTheDocument();
    expect(screen.getByText(/2 PCs online/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Adicionar arquivo" }));
    await waitFor(() => expect(api.prismaFilesAdd).toHaveBeenCalledWith(["C:/Jogos/save.zip"]));

    fireEvent.click(screen.getByRole("button", { name: "Escolher…" }));
    await screen.findByText("D:/Recebidos");

    fireEvent.click(screen.getByRole("button", { name: /PC da Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Baixar" }));
    await waitFor(() => expect(api.prismaFilesDownload).toHaveBeenCalledWith("peer-1", 20, "D:/Recebidos"));

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(api.prismaFilesCancel).toHaveBeenCalledWith(77));
  });

  it("mostra aviso de permissão para par não autorizado e atalho para o Prisma no desktop", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /PC Bloqueado/ }));
    expect(await screen.findByText("Sem permissão para arquivos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir no Prisma" }));
    await waitFor(() => expect(api.prismaOpenPage).toHaveBeenCalledWith("share"));
  });

  it("no overlay esconde seletores de arquivo/pasta/destino e baixa para a pasta padrão", async () => {
    mount({ inOverlay: true });
    await screen.findByText("save.bin");
    expect(screen.queryByRole("button", { name: "Adicionar arquivo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Adicionar pasta" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Escolher…" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /PC da Ana/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Baixar" }));
    await waitFor(() => expect(api.prismaFilesDownload).toHaveBeenCalledWith("peer-1", 20, null));
  });

  it("permite tentar novamente quando a leitura falha", async () => {
    api.prismaFilesStatus.mockRejectedValueOnce(new Error("Prisma offline")).mockResolvedValueOnce(sampleStatus());
    mount();
    const retry = await screen.findByRole("button", { name: "Tentar de novo" });
    fireEvent.click(retry);
    expect(await screen.findByText("save.bin")).toBeInTheDocument();
  });
});
