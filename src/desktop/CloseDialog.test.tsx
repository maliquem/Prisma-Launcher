import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";

vi.mock("../data/api", () => ({
  quitLauncher: vi.fn(async () => {}),
  hideToTray: vi.fn(async () => {}),
  getSetting: vi.fn(async () => null),
}));

import * as api from "../data/api";
import CloseDialog from "./CloseDialog";

function renderDialog(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CloseDialog onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

beforeEach(() => {
  setLang("pt-BR");
  vi.mocked(api.quitLauncher).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.hideToTray).mockReset().mockResolvedValue(undefined);
});

describe("CloseDialog", () => {
  it("mostra as duas saídas e a caixa de lembrar, desmarcada", () => {
    renderDialog();
    expect(screen.getByRole("dialog", { name: "Fechar o Prisma Launcher" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fechar o launcher" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ir para a bandeja" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "Lembrar minha escolha" })).not.toBeChecked();
  });

  it("Ir para a bandeja sem lembrar chama hideToTray(false) e fecha o diálogo", async () => {
    const onClose = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Ir para a bandeja" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.hideToTray).toHaveBeenCalledWith(false);
    expect(api.quitLauncher).not.toHaveBeenCalled();
  });

  it("Fechar o launcher com lembrar chama quitLauncher(true)", async () => {
    renderDialog();
    fireEvent.click(screen.getByRole("checkbox", { name: "Lembrar minha escolha" }));
    expect(screen.getByText("Dá para mudar depois em Configurações → Geral.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar o launcher" }));
    await waitFor(() => expect(api.quitLauncher).toHaveBeenCalledWith(true));
    expect(api.hideToTray).not.toHaveBeenCalled();
  });

  it("erro do comando aparece no diálogo, que continua aberto", async () => {
    vi.mocked(api.hideToTray).mockRejectedValue({ code: "io", params: { message: "x" } });
    const onClose = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Ir para a bandeja" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Esc fecha sem escolher", () => {
    const onClose = renderDialog();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(api.hideToTray).not.toHaveBeenCalled();
    expect(api.quitLauncher).not.toHaveBeenCalled();
  });
});
