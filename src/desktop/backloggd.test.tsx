import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setLang } from "../data/i18n";
import type { BackloggdStatus, GameDetail } from "../data/types";

let status: BackloggdStatus;
let slug: string | null;

vi.mock("../data/api", () => ({
  backloggdStatus: vi.fn(async () => status),
  backloggdGame: vi.fn(async () => slug),
  backloggdSetEnabled: vi.fn(async () => {}),
  backloggdLogin: vi.fn(async () => {}),
  backloggdLogout: vi.fn(async () => {}),
  backloggdClear: vi.fn(async () => {}),
  backloggdFlush: vi.fn(async () => status),
  backloggdMark: vi.fn(async () => {}),
  openBackloggdPage: vi.fn(async () => {}),
}));

import * as api from "../data/api";
import { ToastProvider } from "../ui/Toast";
import BackloggdItems from "./game/BackloggdMenu";
import Backloggd from "./settings/Backloggd";

const game = { id: 7 } as GameDetail;

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  status = { enabled: true, signedIn: true, queued: 0, state: "ok" };
  slug = "hades--1";
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockClear();
});

describe("Configurações › Backloggd", () => {
  it("ligar mostra o aviso de risco; Cancelar não liga", async () => {
    status = { ...status, enabled: false };
    wrap(<Backloggd />);
    fireEvent.click(await screen.findByRole("checkbox"));
    expect(await screen.findByText("Ligar o Backloggd?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByText("Ligar o Backloggd?")).toBeNull());
    expect(api.backloggdSetEnabled).not.toHaveBeenCalled();
  });

  it("confirmar o aviso liga", async () => {
    status = { ...status, enabled: false };
    wrap(<Backloggd />);
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(await screen.findByRole("button", { name: "Ligar" }));
    await waitFor(() => expect(api.backloggdSetEnabled).toHaveBeenCalledWith(true));
  });

  it("desligar não pergunta", async () => {
    wrap(<Backloggd />);
    fireEvent.click(await screen.findByRole("checkbox"));
    await waitFor(() => expect(api.backloggdSetEnabled).toHaveBeenCalledWith(false));
  });

  it("sem as chaves do IGDB: avisa e oferece Tentar de novo", async () => {
    status = { ...status, state: "no_igdb", queued: 1 };
    wrap(<Backloggd />);
    expect((await screen.findByTestId("backloggd-state")).textContent).toContain("IGDB");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(api.backloggdFlush).toHaveBeenCalledWith(true);
  });

  it("sem conta oferece Entrar", async () => {
    status = { ...status, signedIn: false };
    wrap(<Backloggd />);
    fireEvent.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(api.backloggdLogin).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Sair" })).toBeNull();
  });
});

describe("Página do jogo › Backloggd", () => {
  it("marca o estado escolhido e abre a página do jogo no site", async () => {
    const close = vi.fn();
    wrap(<BackloggdItems game={game} close={close} />);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Zerado" }));
    await waitFor(() => expect(api.backloggdMark).toHaveBeenCalledWith(7, 0));
    expect(close).toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Abrir no Backloggd" }));
    expect(api.openBackloggdPage).toHaveBeenCalledWith("hades--1");
  });

  it("sem a página do jogo no site, não oferece Abrir no Backloggd", async () => {
    slug = null;
    wrap(<BackloggdItems game={game} close={() => {}} />);
    await screen.findByRole("menuitem", { name: "Zerado" });
    await waitFor(() => expect(api.backloggdGame).toHaveBeenCalled());
    expect(screen.queryByRole("menuitem", { name: "Abrir no Backloggd" })).toBeNull();
  });
});
