import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PcgwData, PcgwView } from "../../data/types";
import { setLang } from "../../data/i18n";

let view: PcgwView;

vi.mock("../../data/api", () => ({
  getGamePcgw: vi.fn(async () => view),
  refreshGamePcgw: vi.fn(async () => true),
  verifyGamePcgw: vi.fn(async () => true),
  openExternal: vi.fn(async () => {}),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import PcgwSection from "./PcgwSection";

const PAGE = "https://www.pcgamingwiki.com/wiki/Portal_2";

function data(p: Partial<PcgwData> = {}): PcgwData {
  return {
    api: ["dx9"],
    windowed: "true",
    borderless: "hackable",
    ultrawide: "unknown",
    hdr: "false",
    fps: "unknown",
    controller: "unknown",
    groups: {
      improvements: [{ title: "Skip intro videos", anchor: "Skip_intro_videos" }],
      fixed: [],
      issues: [{ title: "Crash on alt-tab", anchor: "Crash_on_alt-tab" }],
      tweaks: [],
    },
    config: [],
    saves: [],
    links: [],
    ...p,
  };
}

function renderSection() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <PcgwSection id={1} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  vi.clearAllMocks();
  view = { eligible: true, state: "ok", url: PAGE, data: data(), fetchedAt: 1_700_000_000 };
});

describe("PcgwSection", () => {
  it("mostra só os grupos com itens (os dados técnicos ficam em Dados) e pede a consulta ao abrir", async () => {
    renderSection();
    expect(await screen.findByText("Melhorias essenciais")).toBeTruthy();
    expect(screen.queryByText("DirectX 9")).toBeNull();
    expect(screen.getByText("Problemas conhecidos")).toBeTruthy();
    expect(screen.queryByText("Problemas corrigidos")).toBeNull();
    expect(api.refreshGamePcgw).toHaveBeenCalledWith(1, false);
    expect(screen.getByText(/CC BY-NC-SA/)).toBeTruthy();
  });

  it("ok sem dado (gravado por versão anterior) espera a nova consulta em vez de dar erro", async () => {
    view = { ...view, data: null };
    renderSection();
    await waitFor(() => expect(api.refreshGamePcgw).toHaveBeenCalled());
    expect(screen.queryByTestId("pcgw-empty")).toBeNull();
  });

  it("abre a seção do wiki pelo navegador do sistema", async () => {
    renderSection();
    fireEvent.click(await screen.findByText("Skip intro videos"));
    expect(api.openExternal).toHaveBeenCalledWith(`${PAGE}#Skip_intro_videos`);
  });

  it("não aparece para emulador e recomp", async () => {
    view = { eligible: false, state: null, url: "", data: null, fetchedAt: null };
    renderSection();
    await waitFor(() => expect(api.refreshGamePcgw).not.toHaveBeenCalled());
    expect(screen.queryByTestId("pcgw-section")).toBeNull();
  });

  it("sem página: diz e oferece a busca no wiki", async () => {
    view = { eligible: true, state: "not_found", url: "https://www.pcgamingwiki.com/w/index.php?search=X", data: null, fetchedAt: null };
    renderSection();
    fireEvent.click(await screen.findByText("Buscar no PCGamingWiki"));
    expect(api.openExternal).toHaveBeenCalledWith(view.url);
    expect(screen.queryByText("Tentar de novo")).toBeNull();
  });

  it("barrado pelo site: avisa, deixa abrir no navegador e tentar de novo à força", async () => {
    view = { eligible: true, state: "blocked", url: PAGE, data: null, fetchedAt: null };
    renderSection();
    expect(await screen.findByText(/proteção do site/)).toBeTruthy();
    fireEvent.click(screen.getByText("Abrir no PCGamingWiki"));
    expect(api.openExternal).toHaveBeenCalledWith(PAGE);
    fireEvent.click(screen.getByText("Tentar de novo"));
    expect(api.refreshGamePcgw).toHaveBeenLastCalledWith(1, true);
  });

  it("verificação pedida: mostra Verificar, que chama o comando e espera", async () => {
    view = { eligible: true, state: "verify", url: PAGE, data: null, fetchedAt: null };
    let done = () => {};
    vi.mocked(api.verifyGamePcgw).mockImplementationOnce(() => new Promise((r) => (done = () => r(true))));
    renderSection();
    expect(await screen.findByText(/pediu uma verificação/)).toBeTruthy();
    expect(screen.queryByText("Tentar de novo")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Verificar" }));
    expect(api.verifyGamePcgw).toHaveBeenCalledWith(1);
    expect((screen.getByRole("button", { name: "Esperando a verificação…" }) as HTMLButtonElement).disabled).toBe(true);
    done();
    expect(await screen.findByRole("button", { name: "Verificar" })).toBeTruthy();
  });

  it("verificação pedida com dados guardados: mantém os dados e oferece Verificar", async () => {
    view = { ...view, state: "verify" };
    renderSection();
    expect(await screen.findByText("Melhorias essenciais")).toBeTruthy();
    expect(screen.getByText(/Não atualizou agora/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Verificar" })).toBeTruthy();
  });

  it("falha depois de já ter dados: mantém os dados e avisa que não atualizou", async () => {
    view = { ...view, state: "error" };
    renderSection();
    expect(await screen.findByText("Melhorias essenciais")).toBeTruthy();
    expect(screen.getByText(/Não atualizou agora/)).toBeTruthy();
  });
});
