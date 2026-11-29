import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { GameOptions, GameSummary, PrismaStatus } from "../../data/types";
import { setLang } from "../../data/i18n";

let games: GameSummary[] = [];
let prisma: PrismaStatus;
let options: { game: GameOptions | null; pad: null } | null = null;
let info: { folders: string[]; uninstall: number[] };

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => games),
  getSetting: vi.fn(async () => null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  gameMenuInfo: vi.fn(async () => info),
  prismaStatus: vi.fn(async () => prisma),
  prismaOptions: vi.fn(async () => options),
  prismaSet: vi.fn(async () => {}),
  prismaOpenPage: vi.fn(async () => {}),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdGame: vi.fn(async () => null),
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbGame: vi.fn(async () => null),
  raMatch: vi.fn(async () => null),
  getGamePcgw: vi.fn(async () => ({ eligible: false, state: "ok", data: null })),
  getCaptures: vi.fn(async () => []),
  removeGame: vi.fn(async () => {}),
  uninstallGame: vi.fn(async () => {}),
  openGameFolder: vi.fn(async () => {}),
  launchGame: vi.fn(async () => {}),
  installGame: vi.fn(async () => {}),
}));

vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import { LibraryProvider } from "../LibraryContext";
import { GameMenuProvider, useGameMenuTarget, useOpenGameMenu } from "./GameMenu";

function game(p: Partial<GameSummary>): GameSummary {
  return {
    id: 1,
    source: "steam",
    sourceId: "10",
    name: "Hollow Tide",
    installDir: "C:\\Games\\Hollow",
    launch: { kind: "uri", uri: "x" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 0,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 0,
    tags: [],
    collections: [],
    coverThumb: null,
    iconThumb: null, bannerThumb: null, genres: [], platforms: [], year: null, developer: null,
    ...p,
  };
}

function Target({ id }: { id: number }) {
  return <div data-testid={`t${id}`} {...useGameMenuTarget(id)} />;
}
function Group({ ids }: { ids: number[] }) {
  const open = useOpenGameMenu();
  return <button onClick={() => open({ ids, x: 5, y: 5, opener: null })}>grupo</button>;
}

function renderMenu(ui: ReactNode, onOpenAchievements?: (id: number) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LibraryProvider onOpenAchievements={onOpenAchievements}>
          <GameMenuProvider>{ui}</GameMenuProvider>
        </LibraryProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function openFor(id: number) {
  // A lista de jogos chega antes do menu poder achar o jogo.
  await waitFor(() => expect(api.listGames).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  fireEvent.contextMenu(screen.getByTestId(`t${id}`), { clientX: 40, clientY: 40 });
  return screen.findByRole("menu", { name: /Ações de/ });
}

const labels = (menu: HTMLElement) =>
  [...menu.querySelectorAll(".cmenu-item .cmenu-label")].map((b) => b.textContent);

function prismaOptions() {
  return {
    pad: null,
    game: {
      meter: "off",
      fpsLimit: "off",
      hdr: null,
      autoHdr: null,
      autoHdrWindows: false,
      hdrOnLaunch: false,
      hdrMode: "default",
      nativeHdr: null,
      shaders: false,
      shaderPreset: "",
      shaderPresets: [String.raw`..\meu-crt.slangp`, String.raw`crt\crt-lottes.slangp`],
      audioOut: [],
      audioIn: [],
      audioOutId: "",
      audioInId: "",
      volume: null,
      muted: false,
      replay: { on: false, secs: 30 },
      fullscreenizer: false,
      optimize: false,
    } as unknown as GameOptions,
  };
}

describe("menu do jogo", () => {
  beforeEach(() => {
    setLang("pt-BR");
    vi.clearAllMocks();
    prisma = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    info = { folders: ["install", "saves"], uninstall: [1] };
    options = null;
  });

  it("instalado: Jogar, pastas, atalho e desinstalar; sem Prisma quando ele não existe", async () => {
    games = [game({})];
    renderMenu(<Target id={1} />);
    const menu = await openFor(1);
    const l = labels(menu);
    expect(l[0]).toBe("Jogar");
    expect(l).toEqual(
      expect.arrayContaining(["Abrir pasta", "Criar atalho na área de trabalho", "Desinstalar…", "Remover da biblioteca…"]),
    );
    expect(l).not.toContain("Instalar");
    expect(l).not.toContain("Prisma");
    expect(l).not.toContain("Jogar por loja");
  });

  it("não instalado: Instalar, sem atalho nem desinstalar, e a pasta da instalação bloqueada", async () => {
    games = [game({ installed: false })];
    info = { folders: [], uninstall: [] };
    renderMenu(<Target id={1} />);
    const menu = await openFor(1);
    const l = labels(menu);
    expect(l[0]).toBe("Instalar");
    expect(l).not.toContain("Criar atalho na área de trabalho");
    expect(l).not.toContain("Desinstalar…");
    expect(l).not.toContain("Calcular tamanho da instalação");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Abrir pasta" }));
    const sub = await screen.findByRole("menu", { name: "Abrir pasta" });
    expect(within(sub).getByRole("menuitem", { name: "Instalação: jogo não instalado" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("Prisma fechado: um item bloqueado que diz por quê", async () => {
    games = [game({})];
    prisma = { installed: true, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    renderMenu(<Target id={1} />);
    const menu = await openFor(1);
    fireEvent.click(await within(menu).findByRole("menuitem", { name: "Prisma" }));
    const sub = await screen.findByRole("menu", { name: "Prisma" });
    expect(labels(sub)).toEqual(["Prisma fechado: abra o Prisma para mudar"]);
  });

  it("Prisma: modo do HDR, shaders e preset só com a capacidade, e a recusa vira o aviso", async () => {
    games = [game({})];
    prisma = { installed: true, connected: true, appVersion: "1", caps: ["options", "hdr.mode", "hdr.native", "shaders", "shaders.preset"], protocolMismatch: false };
    options = prismaOptions();
    renderMenu(<Target id={1} />);
    const menu = await openFor(1);
    fireEvent.click(await within(menu).findByRole("menuitem", { name: "Prisma" }));
    const sub = await screen.findByRole("menu", { name: "Prisma" });
    expect(labels(sub)).toContain("Shaders");
    // HDR → Modo: sem placa NVIDIA o RTX não aparece.
    fireEvent.click(within(sub).getByRole("menuitem", { name: /^HDR/ }));
    const hdr = await screen.findByRole("menu", { name: "HDR" });
    fireEvent.click(within(hdr).getByRole("menuitem", { name: /Modo/ }));
    const modes = await screen.findByRole("menu", { name: "Modo" });
    expect(labels(modes)).toEqual(["Padrão do Windows", "Desligado", "Auto HDR (8 bits)", "Auto HDR (10 bits)", "HDR do Prisma"]);
    fireEvent.click(within(modes).getByRole("menuitemradio", { name: "HDR do Prisma" }));
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { hdr_mode: "prisma" } }));
  });

  it("Prisma: Ligado e Preset dos shaders, preset pelo nome; recusa do Prisma vira aviso", async () => {
    games = [game({})];
    prisma = { installed: true, connected: true, appVersion: "1", caps: ["options", "shaders", "shaders.preset"], protocolMismatch: false };
    options = prismaOptions();
    (api.prismaSet as Mock).mockRejectedValueOnce({ code: "prisma_failed", params: { reason: "Jogo com anticheat" } });
    renderMenu(<Target id={1} />);
    const menu = await openFor(1);
    fireEvent.click(await within(menu).findByRole("menuitem", { name: "Prisma" }));
    const sub = await screen.findByRole("menu", { name: "Prisma" });
    expect(labels(sub)).not.toContain("HDR");
    fireEvent.click(within(sub).getByRole("menuitem", { name: /^Shaders/ }));
    const sh = await screen.findByRole("menu", { name: "Shaders" });
    fireEvent.click(within(sh).getByRole("menuitem", { name: /^Preset/ }));
    const presets = await screen.findByRole("menu", { name: "Preset" });
    expect(labels(presets)).toEqual(["Nenhum", "meu-crt", "crt-lottes · crt"]);
    fireEvent.click(within(presets).getByRole("menuitemradio", { name: "crt-lottes · crt" }));
    await waitFor(() =>
      expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { shader_preset: String.raw`crt\crt-lottes.slangp` } }),
    );
    expect(await screen.findByText(/anticheat/)).toBeTruthy();
  });

  it("Ir para › Conquistas abre a aba Conquistas no jogo, sem rolar a página", async () => {
    games = [game({ achievements: { total: 10, unlocked: 3 } })];
    const open = vi.fn();
    renderMenu(<Target id={1} />, open);
    const menu = await openFor(1);
    fireEvent.click(await within(menu).findByRole("menuitem", { name: "Ir para" }));
    const sub = await screen.findByRole("menu", { name: "Ir para" });
    fireEvent.click(within(sub).getByRole("menuitem", { name: "Conquistas" }));
    expect(open).toHaveBeenCalledWith(1);
  });

  it("remover pede confirmação antes de tirar o jogo", async () => {
    games = [game({})];
    renderMenu(<Target id={1} />);
    const menu = await openFor(1);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Remover da biblioteca…" }));
    const dialog = await screen.findByRole("dialog");
    expect(api.removeGame).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(api.removeGame).toHaveBeenCalledWith(1));
  });

  it("grupo: cabeçalho com o total e só as ações em lote", async () => {
    games = [game({ id: 1 }), game({ id: 2, name: "Ember Road" })];
    renderMenu(<Group ids={[1, 2]} />);
    await waitFor(() => expect(api.listGames).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByText("grupo"));
    const menu = await screen.findByRole("menu", { name: "2 jogos selecionados" });
    expect(labels(menu)).toEqual([
      "Favoritar",
      "Esconder",
      "Adicionar à coleção",
      "Baixar metadados que faltam",
      "Remover da biblioteca…",
    ]);
  });
});
