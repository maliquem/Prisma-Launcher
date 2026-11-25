import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../../data/i18n";

const state = { everywhere: false, gamebar: false, steam: false as boolean | null };
vi.mock("../../data/overlay", async (orig) => ({
  ...(await orig<typeof import("../../data/overlay")>()),
  overlayEverywhere: vi.fn(async () => state.everywhere),
  setOverlayEverywhere: vi.fn(async (on: boolean) => void (state.everywhere = on)),
  storeOverlays: vi.fn(async () => ({ steam: state.steam, epic: true, gog: false, discord: true, nvidia: false })),
  gameBarOff: vi.fn(async () => state.gamebar),
  setGameBarOff: vi.fn(async (off: boolean) => void (state.gamebar = off)),
  steamRestartOverlayGlobal: vi.fn(async () => {
    state.steam = true;
    return null;
  }),
}));

import * as ov from "../../data/overlay";
import { ToastProvider } from "../../ui/Toast";
import OverlaySettings from "./Overlay";

function renderIt() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <OverlaySettings />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
  Object.assign(state, { everywhere: false, gamebar: false, steam: false });
});

describe("Configurações › Overlay", () => {
  it("em todos os jogos: liga, mostra o que cada loja precisa e restaura", async () => {
    renderIt();
    const box = await screen.findByRole("checkbox", { name: "Overlay do Prisma em todos os jogos" });
    expect(screen.queryByText("Discord")).not.toBeInTheDocument();
    fireEvent.click(box);
    await waitFor(() => expect(ov.setOverlayEverywhere).toHaveBeenCalledWith(true));

    expect(await screen.findByText("No Discord: Configurações › Overlay do jogo › desligar.")).toBeInTheDocument();
    expect(screen.getAllByText("Precisa de você")).toHaveLength(2);
    expect(screen.getAllByText("Nada a fazer")).toHaveLength(2);
    expect(screen.getByText("Automático")).toBeInTheDocument();

    // Steam aberta: reiniciar pede confirmação antes.
    fireEvent.click(screen.getByRole("button", { name: "Reiniciar a Steam" }));
    expect(ov.steamRestartOverlayGlobal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar: reiniciar a Steam" }));
    await waitFor(() => expect(ov.steamRestartOverlayGlobal).toHaveBeenCalled());
    expect(await screen.findAllByText("Overlay da Steam desligado em todas as contas.")).not.toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    await waitFor(() => expect(ov.setOverlayEverywhere).toHaveBeenCalledWith(false));
    await waitFor(() => expect(screen.queryByText("Discord")).not.toBeInTheDocument());
  });

  it("Barra de Jogo: desliga e liga de novo", async () => {
    renderIt();
    const box = await screen.findByRole("checkbox", { name: "Desligar a Barra de Jogo do Windows" });
    fireEvent.click(box);
    await waitFor(() => expect(ov.setGameBarOff).toHaveBeenCalledWith(true));
    await waitFor(() => expect(box).toBeChecked());
    fireEvent.click(box);
    await waitFor(() => expect(ov.setGameBarOff).toHaveBeenCalledWith(false));
    await waitFor(() => expect(box).not.toBeChecked());
  });
});
