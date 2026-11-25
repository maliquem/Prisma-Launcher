import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";

vi.mock("../../data/api", () => ({
  clearMetadata: vi.fn(async () => 3),
  requeueMissingMetadata: vi.fn(async () => 2),
  metadataScopeCounts: vi.fn(async () => ({ all: 10, installed: 4 })),
  getSetting: vi.fn(async (k: string) => saved.get(k) ?? null),
  setSetting: vi.fn(async (k: string, v: string) => void saved.set(k, v)),
}));
const saved = vi.hoisted(() => new Map<string, string>());

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import Metadata from "./Metadata";

function renderGroup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Metadata />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  vi.mocked(api.clearMetadata).mockClear();
  vi.mocked(api.requeueMissingMetadata).mockClear();
});

describe("Configurações › Metadados", () => {
  it("Apagar todos pede confirmação e só apaga depois do sim", async () => {
    renderGroup();
    fireEvent.click(screen.getByRole("button", { name: "Apagar todos os metadados" }));
    const dialog = await screen.findByTestId("confirm-dialog");
    expect(dialog).toHaveTextContent("Jogos, tempo jogado, sessões, notas, edições manuais");
    expect(api.clearMetadata).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).not.toBeInTheDocument());
    expect(api.clearMetadata).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Apagar todos os metadados" }));
    fireEvent.click(within(await screen.findByTestId("confirm-dialog")).getByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(api.clearMetadata).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Metadados apagados. 3 jogos voltaram para a fila.")).toBeInTheDocument();
  });

  it("Buscar de novo os que faltaram roda sem confirmação e diz quantos entraram", async () => {
    renderGroup();
    fireEvent.click(screen.getByRole("button", { name: "Buscar de novo os que faltaram" }));
    await waitFor(() => expect(api.requeueMissingMetadata).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("2 jogos da biblioteca entraram na fila.")).toBeInTheDocument();
  });

  it("Baixar metadados ao adicionar jogos vem ligado e desligar grava false", async () => {
    renderGroup();
    const box = screen.getByRole("checkbox", { name: "Baixar metadados ao adicionar jogos" });
    await waitFor(() => expect(api.getSetting).toHaveBeenCalledWith("metadata.auto"));
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("metadata.auto", "false"));
    expect(box).not.toBeChecked();
  });

  it("alcance mostra quantos jogos cada opção cobre e grava metadata.scope", async () => {
    renderGroup();
    const installed = await screen.findByRole("radio", { name: "Só os instalados (4)" });
    expect(screen.getByRole("radio", { name: "Todos os jogos (10)" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(installed);
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("metadata.scope", "installed"));
  });

  it("falha ao apagar vira aviso de erro", async () => {

    vi.mocked(api.clearMetadata).mockRejectedValueOnce({ code: "io", message: "disco cheio", params: {} });
    renderGroup();
    fireEvent.click(screen.getByRole("button", { name: "Apagar todos os metadados" }));
    fireEvent.click(within(await screen.findByTestId("confirm-dialog")).getByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(api.clearMetadata).toHaveBeenCalled());
    expect(await screen.findByText("Erro ao ler ou gravar um arquivo.")).toBeInTheDocument();
  });
});
