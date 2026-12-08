import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";
import type { UpdateEvent } from "../data/updates";

const store = new Map<string, string>();
const fakeUpdate = {
  version: "0.3.0",
  body: "- Instalador dedicado\n- Sincronização mais rápida",
};
let found: typeof fakeUpdate | null = fakeUpdate;

type InstallMock = (
  update: unknown,
  onProgress: (got: number, total: number, event?: UpdateEvent) => void,
) => Promise<void>;

const installMock = vi.fn<InstallMock>(async () => {});
const currentVersionMock = vi.fn<() => Promise<string | null>>(async () => "0.2.0");

vi.mock("../data/updates", async (orig) => ({
  ...(await orig<typeof import("../data/updates")>()),
  checkNow: vi.fn(async () => found),
  install: (...args: Parameters<InstallMock>) => installMock(...args),
  currentVersion: () => currentVersionMock(),
}));
vi.mock("../data/api", () => ({
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
}));

import { checkNow as check, setPendingUpdate, shouldCheck } from "../data/updates";
import UpdateWatcher from "./UpdateDialog";

let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });

beforeEach(() => {
  store.clear();
  found = fakeUpdate;
  visibility = "visible";
  vi.clearAllMocks();
  installMock.mockReset().mockImplementation(async () => {});
  currentVersionMock.mockReset().mockImplementation(async () => "0.2.0");
  setPendingUpdate(null);
  setLang("pt-BR");
});

describe("shouldCheck", () => {
  it("uma vez por dia, e nunca com a busca automática desligada", () => {
    const day = 24 * 60 * 60;
    expect(shouldCheck(1000, null, null)).toBe(true);
    expect(shouldCheck(1000 + day - 1, "true", "1000")).toBe(false);
    expect(shouldCheck(1000 + day, "true", "1000")).toBe(true);
    expect(shouldCheck(1000 + day, "false", "1000")).toBe(false);
    expect(shouldCheck(1000, null, "lixo")).toBe(true);
  });
});

describe("UpdateWatcher", () => {
  it("abre o diálogo na Etapa 1 com versões, changelog e nota de preservação", async () => {
    render(<UpdateWatcher />);
    const dialog = await screen.findByTestId("update-dialog");
    expect(dialog).toHaveAttribute("role", "dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent("v0.3.0");
    await waitFor(() => expect(dialog).toHaveTextContent("v0.2.0"));
    expect(dialog).toHaveTextContent("Instalador dedicado");
    expect(dialog).toHaveTextContent("%AppData%\\Prisma Launcher");
    expect(store.get("updates.last_check")).toMatch(/^\d+$/);
  });

  it("não procura com a busca automática desligada", async () => {
    store.set("updates.auto_check", "false");
    render(<UpdateWatcher />);
    await act(async () => {});
    expect(check).not.toHaveBeenCalled();
  });

  it("com a janela escondida espera ficar visível", async () => {
    visibility = "hidden";
    render(<UpdateWatcher />);
    await waitFor(() => expect(check).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByTestId("update-dialog")).toBeNull();
    visibility = "visible";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByTestId("update-dialog")).toBeInTheDocument();
  });

  it("agora não fecha; atualizar chama a instalação e conclui na Etapa 3", async () => {
    render(<UpdateWatcher />);
    fireEvent.click(await screen.findByRole("button", { name: "Agora não" }));
    expect(screen.queryByTestId("update-dialog")).toBeNull();
    act(() => setPendingUpdate(fakeUpdate as never));
    fireEvent.click(screen.getByRole("button", { name: "Atualizar agora" }));
    await waitFor(() => expect(installMock).toHaveBeenCalledWith(fakeUpdate, expect.any(Function), expect.any(Function)));
    expect(await screen.findByText("Reiniciando Prisma Launcher...")).toBeInTheDocument();
  });

  it("mostra progresso real na Etapa 2, log expansível e impede fechar durante o download", async () => {
    let finishInstall!: () => void;
    let emitProgress!: (got: number, total: number, event?: UpdateEvent) => void;
    installMock.mockImplementation(
      (_u, onProgress) =>
        new Promise<void>((resolve) => {
          emitProgress = onProgress;
          finishInstall = resolve;
        }),
    );

    render(<UpdateWatcher />);
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar agora" }));

    const total = 20 * 1024 * 1024;
    const half = 10 * 1024 * 1024;
    act(() => {
      emitProgress(0, total, "Started");
      emitProgress(half, total, "Progress");
    });

    expect(screen.getByTestId("update-pct")).toHaveTextContent("50%");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText(/10 MB \/ 20 MB/)).toBeInTheDocument();

    // Esc não fecha enquanto está baixando
    fireEvent.keyDown(screen.getByTestId("update-dialog"), { key: "Escape" });
    expect(screen.getByTestId("update-dialog")).toBeInTheDocument();

    // Log expansível
    const log = screen.getByTestId("update-log");
    expect(log).toHaveAttribute("hidden");
    const toggle = screen.getByRole("button", { name: "Mostrar detalhes" });
    fireEvent.click(toggle);
    expect(log).not.toHaveAttribute("hidden");
    expect(log).toHaveTextContent("50%");
    expect(screen.getByRole("button", { name: "Ocultar detalhes" })).toBeInTheDocument();

    // Download concluído avança tarefa para "Aplicando atualização"
    act(() => {
      emitProgress(total, total, "Finished");
    });
    expect(screen.getByTestId("update-pct")).toHaveTextContent("100%");

    // Finaliza instalação -> Etapa 3
    await act(async () => {
      finishInstall();
    });
    expect(await screen.findByText("Atualizado para a v0.3.0")).toBeInTheDocument();
  });

  it("exibe erro acessível e permite tentar novamente ou fechar", async () => {
    installMock.mockRejectedValueOnce({ code: "io", params: {} });
    installMock.mockResolvedValueOnce(undefined);

    render(<UpdateWatcher />);
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar agora" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Erro ao ler ou gravar um arquivo.");

    // Retry funciona e conclui
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Atualizado para a v0.3.0")).toBeInTheDocument();
    expect(installMock).toHaveBeenCalledTimes(2);
  });

  it("permite fechar no estado de erro", async () => {
    installMock.mockRejectedValueOnce(new Error("boom"));

    render(<UpdateWatcher />);
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar agora" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Erro inesperado.");
    fireEvent.click(screen.getAllByRole("button", { name: "Fechar" })[1]);
    expect(screen.queryByTestId("update-dialog")).toBeNull();
  });
});
