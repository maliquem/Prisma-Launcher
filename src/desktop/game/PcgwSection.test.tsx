import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PcgwData, PcgwView, PrismaStatus } from "../../data/types";
import { setLang } from "../../data/i18n";

let view: PcgwView;
let prisma: PrismaStatus;
let overrides: Record<string, string>;

vi.mock("../../data/api", () => ({
  getGamePcgw: vi.fn(async () => view),
  refreshGamePcgw: vi.fn(async () => true),
  openExternal: vi.fn(async () => {}),
  prismaOpenPage: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => prisma),
  getGame: vi.fn(async () => ({ id: 1, overrides, palette: null })),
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
  prisma = { installed: true, connected: true, appVersion: "1.11.2", caps: ["page.hdr", "page.game_profile"] };
  overrides = {};
});

describe("PcgwSection", () => {
  it("mostra os dados, só os grupos com itens, e pede a consulta ao abrir", async () => {
    renderSection();
    expect(await screen.findByText("DirectX 9")).toBeTruthy();
    expect(screen.getByText("com ajuste")).toBeTruthy();
    expect(screen.queryByText(/Ultrawide/)).toBeNull();
    expect(screen.getByText("Melhorias essenciais")).toBeTruthy();
    expect(screen.getByText("Problemas conhecidos")).toBeTruthy();
    expect(screen.queryByText("Problemas corrigidos")).toBeNull();
    expect(api.refreshGamePcgw).toHaveBeenCalledWith(1, false);
    expect(screen.getByText(/CC BY-NC-SA/)).toBeTruthy();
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

  it("falha depois de já ter dados: mantém os dados e avisa que não atualizou", async () => {
    view = { ...view, state: "error" };
    renderSection();
    expect(await screen.findByText("DirectX 9")).toBeTruthy();
    expect(screen.getByText(/Não atualizou agora/)).toBeTruthy();
  });

  it("HDR do Prisma: sugere quando o wiki diz que não há HDR e abre a página do Prisma", async () => {
    renderSection();
    expect(await screen.findByText(/O HDR do Prisma pode dar/)).toBeTruthy();
    const btn = screen.getByText("Abrir o HDR do Prisma") as HTMLButtonElement;
    await waitFor(() => expect(btn.disabled).toBe(false));
    fireEvent.click(btn);
    expect(api.prismaOpenPage).toHaveBeenCalledWith("hdr");
  });

  it("HDR do Prisma: diz quando o jogo foi aberto pelo Prisma", async () => {
    overrides = { "hdr.prisma": "1" };
    renderSection();
    expect(await screen.findByText("Aberto pelo Prisma com o HDR do Prisma.")).toBeTruthy();
  });

  it("sem o Prisma conectado os botões ficam desligados, com o motivo", async () => {
    prisma = { installed: false, connected: false, appVersion: null, caps: [] };
    renderSection();
    const hdr = (await screen.findByText("Abrir o HDR do Prisma")) as HTMLButtonElement;
    expect(hdr.disabled).toBe(true);
    expect((screen.getByText("Abrir o Prisma") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText("Precisa do Prisma atualizado e aberto.")).toHaveLength(2);
  });

  it("Shaders: abre o perfil do jogo no Prisma e diz que a escolha chega depois", async () => {
    renderSection();
    expect(await screen.findByText(/chega numa versão futura do Prisma/)).toBeTruthy();
    const btn = screen.getByText("Abrir o Prisma") as HTMLButtonElement;
    await waitFor(() => expect(btn.disabled).toBe(false));
    fireEvent.click(btn);
    expect(api.prismaOpenPage).toHaveBeenCalledWith("game_profile");
  });
});
