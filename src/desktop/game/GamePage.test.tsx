import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type {
  GameDetail,
  GameEdit,
  GameSummary,
  GameOptions,
  PcgwView,
  PrismaInvite,
  PrismaOptions,
  PrismaStatus,
} from "../../data/types";
import { resetActivity, updateActivity } from "../../data/activity";
import { setLang } from "../../data/i18n";
import { resetLaunches } from "../grid/useLaunch";

const store = new Map<string, string>();
let detail: GameDetail;
let editData: GameEdit;
let prisma: PrismaStatus;
let options: PrismaOptions;
let candidates: string[] = [];
let pcgw: PcgwView;
const pcgwData = (p: Partial<NonNullable<PcgwView["data"]>>): NonNullable<PcgwView["data"]> => ({
  api: [],
  windowed: "unknown",
  borderless: "unknown",
  ultrawide: "unknown",
  hdr: "unknown",
  fps: "unknown",
  controller: "unknown",
  groups: { improvements: [], fixed: [], issues: [], tweaks: [] },
  config: [],
  saves: [],
  links: [],
  ...p,
});
let launchImpl: () => Promise<void>;
let playActions: { action: string; name: string; isDefault: boolean }[] = [];
let inviteImpl: () => Promise<PrismaInvite>;

vi.mock("../../data/api", () => ({
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbGame: vi.fn(async () => null),
  hltbSetEnabled: vi.fn(async () => {}),
  hltbLogin: vi.fn(async () => {}),
  hltbLogout: vi.fn(async () => {}),
  hltbClear: vi.fn(async () => {}),
  hltbFlush: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  backloggdStatus: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdGame: vi.fn(async () => null),
  backloggdSetEnabled: vi.fn(async () => {}),
  backloggdLogin: vi.fn(async () => {}),
  backloggdLogout: vi.fn(async () => {}),
  backloggdClear: vi.fn(async () => {}),
  backloggdFlush: vi.fn(async () => ({ enabled: false, signedIn: false, queued: 0, state: "ok" })),
  backloggdMark: vi.fn(async () => {}),
  openBackloggdPage: vi.fn(async () => {}),
  openHltbPage: vi.fn(async () => {}),
  listGames: vi.fn(async () => [summary(detail)]),
  getGame: vi.fn(async () => detail),
  getGameEdit: vi.fn(async () => editData),
  sessionsList: vi.fn(async () =>
    detail.sessions.map((s) => ({ ...s, gameId: 1, afkSecs: 0, note: null, manual: false, afk: [] })),
  ),
  sessionEvents: vi.fn(async () => ({ captures: [], achievements: [] })),
  openExternal: vi.fn(async () => {}),
  openGameFolder: vi.fn(async () => {}),
  openPcgwPath: vi.fn(async () => {}),
  openManual: vi.fn(async () => {}),
  openRecompLauncher: vi.fn(async () => {}),
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
  getCaptures: vi.fn(async () => []),
  getGamePcgw: vi.fn(async () => pcgw),
  refreshGamePcgw: vi.fn(async () => false),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async () => {}),
  listCollections: vi.fn(async () => []),
  listSmartLists: vi.fn(async () => []),
  prismaStatus: vi.fn(async () => prisma),
  installGame: vi.fn(async () => {}),
  prismaLearnMore: vi.fn(async () => {}),
  launchGame: vi.fn(() => launchImpl()),
  launchUsesDiscs: vi.fn(async () => true),
  listPlayActions: vi.fn(async () => playActions),
  setFavorite: vi.fn(async () => {}),
  prismaOpenPage: vi.fn(async () => {}),
  prismaSaveReplay: vi.fn(async () => {}),
  prismaShareInvite: vi.fn(() => inviteImpl()),
  prismaOptions: vi.fn(async () => options),
  prismaSet: vi.fn(async () => ({ on: true, level: null })),
  prismaExeCandidates: vi.fn(async () => candidates),
  prismaSetExe: vi.fn(async () => {
    options = { ...options, exeKnown: true, game: gameOptions({ fullscreenizer: true }) };
  }),
  prismaFilesStatus: vi.fn(async () => ({ active: true, peers: [], transfers: [] })),
  prismaFilesSetActive: vi.fn(async (_active: boolean) => {}),
  prismaFilesAdd: vi.fn(async () => {}),
  prismaFilesRemove: vi.fn(async () => {}),
  prismaFilesDownload: vi.fn(async () => 1),
  prismaFilesCancel: vi.fn(async () => {}),
  pickFiles: vi.fn(async () => []),
  pickFolders: vi.fn(async () => []),
  pickFolder: vi.fn(async () => null),
}));

const socialApi = vi.hoisted(() => ({
  socialStatus: vi.fn(async () => ({ enabled: false, online: false, nodeId: null as string | null, name: "" })),
  socialOpenFriends: vi.fn(async (_conv: string | null) => {}),
}));
vi.mock("../../data/social/api", async (orig) => ({
  ...(await orig<typeof import("../../data/social/api")>()),
  ...socialApi,
}));

vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

// O jsdom não carrega imagens: o recorte nunca terminaria. Aqui o logo passa direto.
vi.mock("../../ui/useTrimmedLogo", () => ({ useTrimmedLogo: (s?: string) => s }));

import * as api from "../../data/api";
import Shell from "../Shell";
import { ToastProvider } from "../../ui/Toast";
import { LibraryProvider } from "../LibraryContext";
import GamePage from "./GamePage";
import DesktopStoreChoice from "./StorePickDialog";
import { makeEdit } from "../edit/game/fixture";
import { useLibrary, type LibraryApi } from "../LibraryContext";

function makeDetail(p: Partial<GameDetail> = {}): GameDetail {
  return {
    id: 1,
    source: "steam",
    sourceId: "1",
    name: "Hollow Tide",
    installDir: "C:\\Jogos\\Hollow",
    launch: { kind: "uri", uri: "x" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 1_700_000_000,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 7200,
    tags: ["rpg"],
    collections: [],
    text: { description: "Um mar escuro.", developer: "Estúdio X", release_date: "2021-05-04" },
    art: {},
    palette: null,
    sessions: [],
    sessionCount: 0,
    overrides: {},
    importedName: "Hollow Tide",
    ...p,
  };
}

const fv = <T,>(source: T | null = null, edited: T | null = null) => ({ source, edited });

/** A edição que combina com `makeDetail`, mais os campos pedidos. */
function editOf(general: Partial<GameEdit["general"]> = {}, p: Partial<GameEdit> = {}): GameEdit {
  const e = makeEdit(p);
  e.general = {
    ...e.general,
    description: fv("Um mar escuro."),
    releaseDate: fv("2021-05-04"),
    terms: { developers: fv(["Estúdio X"]) },
    ...general,
  };
  return e;
}

function summary(d: GameDetail): GameSummary {
  return { ...d, coverThumb: null, iconThumb: null, bannerThumb: null, genres: [], platforms: [], year: null, developer: null };
}

/** Abre o menu "⋯" da faixa do jogo. */
async function openMore() {
  fireEvent.click(await screen.findByTestId("more-button"));
}

function renderPage(props: { onBack?: () => void; onEditGame?: (id: number) => void; onOpenSaves?: (id: number) => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LibraryProvider onEditGame={props.onEditGame} onOpenSaves={props.onOpenSaves}>
          <DesktopStoreChoice>
            <GamePage id={1} onBack={props.onBack} />
          </DesktopStoreChoice>
        </LibraryProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  resetActivity();
  resetLaunches();
  vi.clearAllMocks();
  detail = makeDetail();
  editData = editOf();
  prisma = { installed: true, connected: true, appVersion: "0.16", caps: [], protocolMismatch: false };
  options = { power: null, pad: null, gameRunning: false, exeKnown: true, game: null };
  pcgw = { eligible: false, state: null, url: "", data: null, fetchedAt: null };
  launchImpl = async () => {};
  inviteImpl = async () => ({ code: "ABC-123", link: "https://prisma.example/i/abc" });
});

/** Opções do jogo como o Prisma 1.2 conta. */
function gameOptions(p: Partial<GameOptions> = {}): GameOptions {
  return {
    meter: "off",
    fpsLimit: "off",
    hdr: false,
    autoHdr: null,
    autoHdrWindows: false,
    hdrOnLaunch: false,
    hdrMode: "default",
    nativeHdr: null,
    shaders: false,
    shaderPreset: "",
    shaderPresets: [],
    audioOut: [{ id: "fone", name: "Fone", default: true }],
    audioIn: [],
    audioOutId: "",
    audioInId: "",
    volume: null,
    muted: false,
    eqProfiles: [],
    eqProfile: "",
    shareMode: "screen",
    recording: false,
    recordingTarget: null,
    replay: { on: false, secs: 30, target: "screen", resolution: "native", hdr: false },
    fullscreenizer: false,
    optimize: false,
    invite: null,
    ...p,
  };
}

const playButton = () => screen.getByTestId("play-button");

describe("GamePage: jogar", () => {
  it("fica ocupado até a resposta do launchGame", async () => {
    let done!: () => void;
    launchImpl = () => new Promise<void>((r) => (done = r));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    await waitFor(() => expect(playButton()).toBeDisabled());
    expect(api.launchGame).toHaveBeenCalledWith(1);
    await act(async () => done());
    await waitFor(() => expect(playButton()).not.toBeDisabled());
  });

  it("duas ações de jogar abrem o menu; uma joga direto", async () => {
    launchImpl = async () => {};
    playActions = [
      { action: "integration", name: "", isDefault: false },
      { action: "7", name: "Modo DX11", isDefault: true },
    ];
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    await waitFor(() => expect(playButton()).toHaveAttribute("aria-haspopup", "menu"));
    fireEvent.click(playButton());
    expect(api.launchGame).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("menuitem", { name: /Modo DX11/ }));
    expect(api.launchGame).toHaveBeenCalledWith(1, "7");
    playActions = [{ action: "integration", name: "", isDefault: true }];
  });

  it("uma ação só: o Jogar joga direto", async () => {
    launchImpl = async () => {};
    playActions = [{ action: "integration", name: "", isDefault: true }];
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    expect(api.launchGame).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("erro do pre aparece no toast", async () => {
    launchImpl = () => Promise.reject({ code: "script_failed", params: { output: "falta o arquivo", code: 1, timedOut: false } });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    expect(await screen.findByText(/falta o arquivo/)).toBeInTheDocument();
  });

  it("falha mostra error.launch_failed traduzido e reabilita o botão", async () => {
    launchImpl = () => Promise.reject({ code: "launch_failed", params: { message: "x" } });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    expect(await screen.findByText("Não foi possível abrir o jogo.")).toBeInTheDocument();
    await waitFor(() => expect(playButton()).not.toBeDisabled());
  });

  it("Enter joga e Esc volta quando há onBack", async () => {
    const onBack = vi.fn();
    renderPage({ onBack });
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onBack).toHaveBeenCalled();
    expect(screen.getByText("VOLTAR")).toBeInTheDocument();
  });

  it("segurar Enter (repeat) e Enter durante o lançamento não lançam de novo", async () => {
    let done!: () => void;
    launchImpl = () => new Promise<void>((r) => (done = r));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(playButton()).toBeDisabled());
    expect(api.launchGame).toHaveBeenCalledTimes(1);
    await act(async () => done());
    await waitFor(() => expect(playButton()).not.toBeDisabled());
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledTimes(2));
  });

  it("re-render do contexto não rouba o foco da página aberta", async () => {
    let lib!: LibraryApi;
    function Probe() {
      lib = useLibrary();
      return null;
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <LibraryProvider>
            <Probe />
            <input aria-label="busca" />
            <GamePage id={1} onBack={() => {}} />
          </LibraryProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const input = screen.getByLabelText("busca");
    input.focus();
    act(() => lib.setSearch("abc"));
    act(() => lib.setSearch("abcd"));
    expect(document.activeElement).toBe(input);
  });

  it("sem onBack não mostra VOLTAR", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByText("VOLTAR")).toBeNull();
  });
});

describe("GamePage: diálogo aberto por cima", () => {
  it("Enter e Esc com o foco caído fora do diálogo não jogam nem voltam", async () => {
    const onBack = vi.fn();
    renderPage({ onBack });
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.appendChild(dialog);
    fireEvent.keyDown(window, { key: "Enter" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(api.launchGame).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    dialog.remove();
  });
});

describe("GamePage: launchTimedOut", () => {
  it("o evento do jogo mostra um aviso (Detalhe dentro da casca)", async () => {
    store.set("ui.library_mode", "detail");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Shell />
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Hollow Tide" });
    act(() => updateActivity((s) => ({ ...s, launchTimedOut: [1] })));
    expect(await screen.findByText("Hollow Tide demorou para abrir.")).toBeInTheDocument();
  });
});

describe("GamePage: atalho na barra de status", () => {
  it("no Detalhe, Enter joga", async () => {
    store.set("ui.library_mode", "detail");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Shell />
      </QueryClientProvider>,
    );
    // O atalho vem em mono, num span à parte: confere o texto da barra inteira.
    await waitFor(() =>
      expect(document.querySelector(".statusbar")).toHaveTextContent("Hollow Tide · Enter joga"),
    );
    expect(document.querySelector(".statusbar .mono")).toHaveTextContent("· Enter joga");
  });
});

describe("GamePage: barra do Prisma", () => {
  it("não aparece sem conexão", async () => {
    prisma = { installed: true, connected: false, appVersion: null, caps: ["page.meter"], protocolMismatch: false };
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    await waitFor(() => expect(api.prismaStatus).toHaveBeenCalled());
    expect(screen.queryByTestId("prisma-bar")).toBeNull();
  });

  it("oito itens na ordem; o menu abre logo abaixo, sem diálogo", async () => {
    prisma = {
      installed: true,
      connected: true,
      protocolMismatch: false,
      appVersion: "1.2",
      caps: ["options", "meter.on_launch", "meter.fps_limit", "power.plan", "save_replay", "optimize"],
    };
    options = {
      ...options,
      power: { plans: [{ id: "a", name: "Equilibrado" }], active: "a", fixed: "" },
      game: gameOptions(),
    };
    renderPage();
    const bar = await screen.findByTestId("prisma-bar");
    const names = within(bar)
      .getAllByRole("button")
      .concat(within(bar).getAllByRole("switch"))
      .map((b) => b.textContent);
    expect(names).toEqual(["MEDIDOR", "HDR E SHADERS", "CONTROLE", "SOM", "COMPARTILHAR", "REPLAY", "FULLSCREENIZER", "OTIMIZAR"]);
    // Fullscreenizer sem a capacidade fica desligado; Otimizar vale para este jogo.
    expect(within(bar).getByRole("switch", { name: "FULLSCREENIZER" })).toBeDisabled();
    // As opções do jogo chegam depois da barra.
    await waitFor(() => expect(within(bar).getByRole("switch", { name: "OTIMIZAR" })).toBeEnabled());
    fireEvent.click(within(bar).getByRole("switch", { name: "OTIMIZAR" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { optimize: true } });

    fireEvent.click(within(bar).getByRole("button", { name: /MEDIDOR/ }));
    const menu = await screen.findByRole("region", { name: "MEDIDOR" });
    expect(menu.closest(".chip-anchor")).not.toBeNull();
    expect(api.prismaOptions).toHaveBeenCalledWith(1);
    fireEvent.click(await within(menu).findByRole("switch", { name: "Medidor ao abrir o jogo" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { meter: "compact" } });
    fireEvent.click(within(menu).getByRole("radio", { name: "Manual" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { fps_limit: { manual: 60 } } });
    await within(menu).findByRole("option", { name: "Equilibrado" });
    fireEvent.change(within(menu).getByRole("combobox", { name: "Energia" }), { target: { value: "a" } });
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "power_plan", value: "a" });

    fireEvent.click(within(bar).getByRole("button", { name: /REPLAY/ }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "MEDIDOR" })).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: "Salvar replay" }));
    await waitFor(() => expect(api.prismaSaveReplay).toHaveBeenCalled());
  });

  it("HDR E SHADERS: o que funciona grava, o resto leva ao perfil do jogo no Prisma", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.11.2", caps: ["options", "hdr.auto", "page.game_profile"], protocolMismatch: false };
    options = { ...options, game: gameOptions({ autoHdr: true }) };
    pcgw = { ...pcgw, state: "ok", data: pcgwData({ hdr: "true" }) };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /HDR E SHADERS/ }));
    const menu = await screen.findByRole("region", { name: "HDR E SHADERS" });
    // Auto HDR ligado foge do padrão (o Windows decide): a seção leva a etiqueta.
    expect(await within(menu).findByText("ajustado")).toBeInTheDocument();
    expect(await within(menu).findByText("Tem, pelo PCGamingWiki")).toBeInTheDocument();
    // O que este Prisma não anuncia fica desligado.
    expect(within(menu).getByRole("switch", { name: "HDR ao abrir o jogo" })).toBeDisabled();
    fireEvent.click(within(menu).getByRole("radio", { name: "Windows decide" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { auto_hdr: null } });
    fireEvent.click(within(menu).getByRole("button", { name: "Ajustar no Prisma" }));
    await waitFor(() => expect(api.prismaOpenPage).toHaveBeenCalledWith("game_profile"));
  });

  it("HDR E SHADERS: modo, HDR próprio, shaders e preset gravam; sem NVIDIA não há RTX", async () => {
    prisma = {
      installed: true,
      connected: true,
      protocolMismatch: false,
      appVersion: "1.12.0",
      caps: ["options", "hdr.mode", "hdr.native", "shaders", "shaders.preset", "page.game_profile"],
    };
    options = {
      ...options,
      game: gameOptions({ shaderPresets: [String.raw`..\meu-crt.slangp`, String.raw`crt\crt-lottes.slangp`] }),
    };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /HDR E SHADERS/ }));
    const menu = await screen.findByRole("region", { name: "HDR E SHADERS" });
    const mode = await within(menu).findByRole("combobox", { name: "Modo" });
    expect(within(mode).queryByRole("option", { name: /RTX/ })).toBeNull();
    fireEvent.change(mode, { target: { value: "auto10" } });
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { hdr_mode: "auto10" } });
    fireEvent.click(within(menu).getByRole("radio", { name: "Não tem" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { native_hdr: false } });
    fireEvent.click(within(menu).getByRole("switch", { name: "Shaders ligados" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { shaders: true } });
    // O preset aparece pelo nome, sem caminho nem extensão; "..\" é do jogador, o resto, da biblioteca.
    const preset = within(menu).getByRole("combobox", { name: "Preset" });
    expect(within(preset).getAllByRole("option").map((o) => o.textContent)).toEqual(["Nenhum", "meu-crt", "crt-lottes · crt"]);
    fireEvent.change(preset, { target: { value: String.raw`crt\crt-lottes.slangp` } });
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { shader_preset: String.raw`crt\crt-lottes.slangp` } });
    // Com a capacidade nova, o aviso de "o launcher não lê" some.
    expect(within(menu).queryByText(/ainda não lê/)).toBeNull();
  });

  it("HDR E SHADERS: com NVIDIA o RTX HDR entra, e a recusa do Prisma vira aviso com o motivo", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.12.0", caps: ["options", "hdr.mode", "nvidia"], protocolMismatch: false };
    options = { ...options, game: gameOptions({ hdrMode: "prisma" }) };
    (api.prismaSet as Mock).mockRejectedValueOnce({ code: "prisma_failed", params: { reason: "Sem placa NVIDIA" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /HDR E SHADERS/ }));
    const menu = await screen.findByRole("region", { name: "HDR E SHADERS" });
    const mode = await within(menu).findByRole("combobox", { name: "Modo" });
    expect(mode).toHaveValue("prisma");
    expect(await within(menu).findByText("ajustado")).toBeInTheDocument();
    fireEvent.change(mode, { target: { value: "rtx" } });
    expect(await screen.findByText("O Prisma falhou: Sem placa NVIDIA")).toBeInTheDocument();
  });

  it("HDR E SHADERS: sem a página do perfil no Prisma, o botão fica desligado com o motivo", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["options"], protocolMismatch: false };
    options = { ...options, game: gameOptions() };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /HDR E SHADERS/ }));
    const menu = await screen.findByRole("region", { name: "HDR E SHADERS" });
    expect(within(menu).getByRole("button", { name: "Ajustar no Prisma" })).toBeDisabled();
    expect(within(menu).getByText("Chega numa versão nova do Prisma.")).toBeInTheDocument();
    expect(within(menu).queryByText("ajustado")).toBeNull();
    expect(within(menu).getByText("Sem dado no PCGamingWiki")).toBeInTheDocument();
  });

  it("sem o exe do jogo, as opções dele ficam desligadas com o motivo", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["options", "meter.on_launch"], protocolMismatch: false };
    options = { ...options, exeKnown: false };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /MEDIDOR/ }));
    const menu = await screen.findByRole("region", { name: "MEDIDOR" });
    expect(
      await within(menu).findByText("Habilite as opções deste jogo na barra do Prisma."),
    ).toBeInTheDocument();
    expect(within(menu).getByRole("switch", { name: "Medidor ao abrir o jogo" })).toBeDisabled();
  });

  it("habilitar as opções: ela escolhe o exe e o jogo entra nas listas do Prisma", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["options", "fullscreenizer"], protocolMismatch: false };
    options = { ...options, exeKnown: false };
    candidates = [String.raw`C:\Jogos\X\Jogo.exe`, String.raw`C:\Jogos\X\Launcher.exe`];
    renderPage();
    const bar = await screen.findByTestId("prisma-bar");
    expect(within(bar).getByRole("switch", { name: "OTIMIZAR" })).toBeDisabled();
    fireEvent.click(await within(bar).findByRole("button", { name: "Habilitar" }));
    const pick = await within(bar).findByRole("combobox", { name: "Qual é o executável do jogo?" });
    expect(within(pick).getByRole("option", { name: "Jogo.exe" })).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "Habilitar" }));
    await waitFor(() => expect(api.prismaSetExe).toHaveBeenCalledWith(1, candidates[0]));
    await waitFor(() =>
      expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { fullscreenizer: true } }),
    );
    await waitFor(() => expect(within(bar).getByRole("switch", { name: "FULLSCREENIZER" })).toBeEnabled());
    expect(within(bar).queryByRole("button", { name: "Habilitar" })).toBeNull();
  });

  it("Som: volume fixo do jogo, aparelho de saída e equalizador", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["options", "sound.game_volume", "sound.devices", "sound.eq"], protocolMismatch: false };
    options = { ...options, game: gameOptions({ eqProfiles: ["FPS", "Música"], eqProfile: "" }) };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /SOM/ }));
    const menu = await screen.findByRole("region", { name: "SOM" });
    fireEvent.click(await within(menu).findByRole("switch", { name: "Volume fixo do jogo" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { volume: 100 } });
    fireEvent.change(within(menu).getByRole("combobox", { name: "Saída" }), { target: { value: "fone" } });
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { audio_out: "fone" } });
    const eq = within(menu).getByRole("combobox", { name: "Equalizador" });
    expect(within(eq).getAllByRole("option").map((o) => o.textContent)).toEqual(["Padrão do aparelho", "FPS", "Música"]);
    fireEvent.change(eq, { target: { value: "FPS" } });
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "game", value: { eq_profile: "FPS" } });
  });

  it("Compartilhar só o jogo arma o convite e mostra a espera", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["options", "share.invite_game"], protocolMismatch: false };
    options = { ...options, game: gameOptions() };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /COMPARTILHAR/ }));
    const menu = await screen.findByRole("region", { name: "COMPARTILHAR" });
    fireEvent.click(within(menu).getByRole("radio", { name: "Só o jogo" }));
    options = {
      ...options,
      game: gameOptions({ invite: { exe: "x.exe", state: "armed", code: "", link: "", reason: "" } }),
    };
    fireEvent.click(await within(menu).findByRole("button", { name: "Gerar convite" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "invite_for_game" });
    expect(await within(menu).findByText("Esperando o jogo abrir para criar o convite.")).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("button", { name: "Cancelar convite" }));
    expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "invite_cancel" });
  });

  it("Replay: estado de gravação ao vivo vem do Prisma e troca o botão sem estado local", async () => {
    prisma = {
      installed: true,
      connected: true,
      appVersion: "2.5.0",
      caps: ["options", "capture.record_screen", "capture.record_window", "capture.record_state"],
      protocolMismatch: false,
    };
    options = { ...options, gameRunning: true, game: gameOptions({ recording: true, recordingTarget: "game" }) };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /REPLAY/ }));
    const menu = await screen.findByRole("region", { name: "REPLAY" });
    const stopBtn = await within(menu).findByRole("button", { name: "Parar gravação" });
    expect(stopBtn).toBeEnabled();
    const recGroup = within(menu).getByRole("radiogroup", { name: "Gravar" });
    expect(within(recGroup).getByRole("radio", { name: "Só o jogo" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(stopBtn);
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "record", value: "game" }));
  });

  it("Replay: sem exeKnown ainda lê options.recording e permite parar gravação do jogo", async () => {
    prisma = {
      installed: true,
      connected: true,
      appVersion: "2.5.0",
      caps: ["options", "capture.record_window", "capture.record_state"],
      protocolMismatch: false,
    };
    options = { ...options, exeKnown: false, gameRunning: false, recording: true, recordingTarget: "game", game: null };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /REPLAY/ }));
    const menu = await screen.findByRole("region", { name: "REPLAY" });
    const stopBtn = await within(menu).findByRole("button", { name: "Parar gravação" });
    expect(stopBtn).toBeEnabled();
    fireEvent.click(stopBtn);
    await waitFor(() => expect(api.prismaSet).toHaveBeenCalledWith(1, { key: "record", value: "game" }));
  });

  it("Controle: Novo perfil abre a tela Controles do Prisma", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.0", caps: ["page.controllers"], protocolMismatch: false };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /CONTROLE/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Novo perfil" }));
    expect(api.prismaOpenPage).toHaveBeenCalledWith("controllers");
  });

  it("Controle: perfil fica desabilitado sem pad.mapping e não envia pad_profile", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["controllers.mapping"], protocolMismatch: false };
    options = {
      ...options,
      pad: { profiles: ["Base", "FPS"], active: "", mapping: false, stopped: false, bridge: false },
    };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /CONTROLE/ }));
    const select = await screen.findByRole("combobox", { name: "Perfil" });
    expect(select).toBeDisabled();
    fireEvent.change(select, { target: { value: "FPS" } });
    expect(api.prismaSet).not.toHaveBeenCalled();
  });
});

describe("GamePage: convite", () => {
  beforeEach(() => {
    prisma = { installed: true, connected: true, appVersion: "0.16", caps: ["share_invite"], protocolMismatch: false };
  });

  async function openInvite() {
    fireEvent.click(await screen.findByRole("button", { name: /COMPARTILHAR/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Gerar convite" }));
  }

  it("mostra o código e o link, com botão de copiar", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderPage();
    await openInvite();
    expect(await screen.findByText("ABC-123")).toBeInTheDocument();
    expect(screen.getByText("https://prisma.example/i/abc")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "COPIAR Link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://prisma.example/i/abc"));
    expect(await screen.findByText("COPIADO")).toBeInTheDocument();
  });

  it("falha ao copiar mostra um aviso", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(async () => Promise.reject(new Error("no"))) },
    });
    renderPage();
    await openInvite();
    fireEvent.click(await screen.findByRole("button", { name: "COPIAR Código" }));
    expect(await screen.findByText("Não foi possível copiar.")).toBeInTheDocument();
  });

  it("prisma_failed mostra o motivo traduzido", async () => {
    inviteImpl = () => Promise.reject({ code: "prisma_failed", params: { reason: "timeout" } });
    renderPage();
    await openInvite();
    expect(await screen.findByText("O Prisma falhou: timeout")).toBeInTheDocument();
  });

  it("pode ser fechado durante a espera", async () => {
    inviteImpl = () => new Promise<PrismaInvite>(() => {});
    renderPage();
    await openInvite();
    expect(screen.getByText(/Gerando o convite/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText(/Gerando o convite/)).toBeNull());
  });

  it("com capacidade files e pares online, mostra atalho na barra e abre diálogo quando Social está indisponível", async () => {
    socialApi.socialStatus.mockResolvedValue({ enabled: false, online: false, nodeId: null, name: "" });
    prisma = { installed: true, connected: true, appVersion: "2.5.3", caps: ["files", "share_invite"], protocolMismatch: false };
    vi.mocked(api.prismaFilesStatus).mockResolvedValue({
      active: true,
      peers: [
        {
          id: "peer-1",
          name: "Colega",
          online: true,
          inSession: true,
          role: "Convidado",
          route: "direto",
          allowed: true,
          items: [],
        },
      ],
      transfers: [],
    });
    renderPage();
    const shortcut = await screen.findByTestId("prisma-files-shortcut");
    fireEvent.click(shortcut);
    expect(await screen.findByTestId("prisma-files-dialog")).toBeInTheDocument();
  });

  it("com Social ativo abre Arquivos P2P no Social e Enviar arquivo no menu Compartilhar adiciona caminho", async () => {
    socialApi.socialStatus.mockResolvedValue({ enabled: true, online: true, nodeId: "me", name: "Eu" });
    prisma = { installed: true, connected: true, appVersion: "2.5.3", caps: ["files", "share_invite"], protocolMismatch: false };
    vi.mocked(api.pickFiles).mockResolvedValueOnce(["C:/Temp/mod.zip"]);
    vi.mocked(api.prismaFilesStatus).mockResolvedValue({
      active: true,
      peers: [
        {
          id: "peer-1",
          name: "Colega",
          online: true,
          inSession: true,
          role: "Convidado",
          route: "direto",
          allowed: true,
          items: [],
        },
      ],
      transfers: [],
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /COMPARTILHAR/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Enviar arquivo" }));
    await waitFor(() => expect(api.prismaFilesAdd).toHaveBeenCalledWith(["C:/Temp/mod.zip"]));
    expect(await screen.findByText("Adicionado ao compartilhamento.")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("prisma-files-shortcut"));
    await waitFor(() => expect(socialApi.socialOpenFriends).toHaveBeenCalledWith("files"));
  });
});

describe("GamePage: topo sem arte", () => {
  it("sem arte nenhuma, o topo mostra a capa gerada com as iniciais", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const art = screen.getByTestId("hero-art");
    expect(art.querySelector("img")).toBeNull();
    expect(within(art).getByTestId("generated-cover")).toHaveTextContent("HT");
  });

  it("com arte, usa a imagem; se ela falhar, cai na capa gerada", async () => {
    detail = makeDetail({
      art: { background: { path: "C:/m/bg.jpg", thumbPath: null } },
    });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const art = screen.getByTestId("hero-art");
    const img = art.querySelector("img") as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(within(art).queryByTestId("generated-cover")).toBeNull();
    fireEvent.error(img);
    expect(within(art).getByTestId("generated-cover")).toBeInTheDocument();
  });
});

describe("GamePage: hero", () => {
  it("sem background usa a capa; sem capa usa GeneratedCover", async () => {
    detail = makeDetail({ art: { cover: { path: "C:/m/capa.jpg", thumbPath: null } } });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const art = screen.getByTestId("hero-art");
    expect(art.querySelectorAll("img")).toHaveLength(1);
    expect(art.querySelector("img")).toHaveAttribute("src", "asset://C:/m/capa.jpg");
    expect(within(art).queryByTestId("generated-cover")).toBeNull();
    fireEvent.error(art.querySelector("img") as HTMLImageElement);
    expect(within(art).getByTestId("generated-cover")).toBeInTheDocument();
  });

  it("quando background e capa existem, mostra o background e faz fallback para a capa e depois para GeneratedCover", async () => {
    detail = makeDetail({
      art: {
        background: { path: "C:/m/bg.jpg", thumbPath: null },
        cover: { path: "C:/m/capa.jpg", thumbPath: null },
      },
    });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const art = screen.getByTestId("hero-art");
    expect(art.querySelectorAll("img")).toHaveLength(1);
    expect(art.querySelector("img")).toHaveAttribute("src", "asset://C:/m/bg.jpg");
    fireEvent.error(art.querySelector("img") as HTMLImageElement);
    expect(art.querySelector("img")).toHaveAttribute("src", "asset://C:/m/capa.jpg");
    fireEvent.error(art.querySelector("img") as HTMLImageElement);
    expect(within(art).getByTestId("generated-cover")).toBeInTheDocument();
  });

  it("com logo mostra a imagem e esconde o título em texto (que fica para leitores de tela)", async () => {
    detail = makeDetail({ art: { logo: { path: "C:/m/logo.png", thumbPath: null } } });
    renderPage();
    const title = await screen.findByRole("heading", { name: "Hollow Tide" });
    const logo = title.querySelector("img.band-logo") as HTMLImageElement;
    expect(logo).toHaveAttribute("src", "asset://C:/m/logo.png");
    expect(within(title).getByText("Hollow Tide")).toHaveClass("sr-only");
    fireEvent.error(logo);
    expect(title.querySelector("img")).toBeNull();
    expect(within(title).getByText("Hollow Tide")).not.toHaveClass("sr-only");
  });

  it("logo que carregou fica à vista e o nome vai só para o leitor de tela", async () => {
    detail = makeDetail({ art: { logo: { path: "C:/m/logo.png", thumbPath: null } } });
    renderPage();
    const title = await screen.findByRole("heading", { name: "Hollow Tide" });
    const logo = title.querySelector("img.band-logo") as HTMLImageElement;
    fireEvent.load(logo);
    expect(title.querySelector("img.band-logo")).toBe(logo);
    expect(within(title).getByText("Hollow Tide")).toHaveClass("sr-only");
  });

  it("a linha de meta junta ano, estúdio, gêneros e fonte", async () => {
    detail = makeDetail({
      text: { developer: "Capcom", release_date: "2000-11-17", genres: "RPG" },
    });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.getByText("2000 · Capcom · RPG · Steam")).toBeInTheDocument();
  });
});

describe("GamePage: cor do jogo", () => {
  it("com paleta, as variáveis valem só dentro da página", async () => {
    store.set("ui.color_mode", "game");
    detail = makeDetail({ palette: ["#aa3311", "#22aa88", "#ccbb22"] });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    const scope = document.querySelector('[data-game-color="on"]') as HTMLElement;
    expect(scope).not.toBeNull();
    expect(scope.style.getPropertyValue("--primary")).not.toBe("");
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe("");
    expect(screen.queryByText(/ARTE SEM COR SUFICIENTE/)).toBeNull();
  });

  it("com uma cor só, a página usa a cor do jogo e não mostra a leitura", async () => {
    store.set("ui.color_mode", "game");
    detail = makeDetail({ palette: ["#d4a640"] });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(document.querySelector('[data-game-color="on"]')).not.toBeNull();
    expect(screen.queryByText(/ARTE SEM COR SUFICIENTE/)).toBeNull();
  });

  it("sem paleta mostra a leitura ARTE SEM COR SUFICIENTE", async () => {
    store.set("ui.color_mode", "game");
    renderPage();
    await openMore();
    expect(await screen.findByText("ARTE SEM COR SUFICIENTE · USANDO SUA PALETA")).toBeInTheDocument();
    expect(document.querySelector('[data-game-color="on"]')).toBeNull();
  });

  it("no modo Minha paleta nada muda, mesmo com paleta", async () => {
    detail = makeDetail({ palette: ["#aa3311", "#22aa88", "#ccbb22"] });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(document.querySelector('[data-game-color="on"]')).toBeNull();
    expect(screen.queryByText(/ARTE SEM COR SUFICIENTE/)).toBeNull();
  });
});

describe("GamePage: favorito e dados", () => {
  it("alterna com setFavorite e atualiza a lista sem recarregar a página", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    await waitFor(() => expect(api.listGames).toHaveBeenCalled());
    const before = vi.mocked(api.listGames).mock.calls.length;
    detail = makeDetail({ favorite: true });
    const fav = screen.getByRole("button", { name: "Favorito" });
    expect(fav).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(fav);
    await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith(1, true));
    expect(screen.getByRole("button", { name: "Favorito" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(vi.mocked(api.listGames).mock.calls.length).toBeGreaterThan(before));
    // A página não voltou ao carregamento.
    expect(screen.getByRole("heading", { name: "Hollow Tide" })).toBeInTheDocument();
  });

  it("Editar chama o callback do contexto", async () => {
    const onEditGame = vi.fn();
    renderPage({ onEditGame });
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    expect(onEditGame).toHaveBeenCalledWith(1);
  });

  it("Saves abre a aba Saves já no jogo", async () => {
    const onOpenSaves = vi.fn();
    renderPage({ onOpenSaves });
    fireEvent.click(await screen.findByRole("button", { name: "Saves" }));
    expect(onOpenSaves).toHaveBeenCalledWith(1);
  });

  it("jogo de emulador não tem o botão Saves", async () => {
    detail = makeDetail({ source: "emulator", launch: { kind: "emulator", rom: "X:/xg/Xenogears.cue", profile: null, platform: "PS1", discs: [] } });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByRole("button", { name: "Saves" })).toBeNull();
  });

  it("mostra dados, sobre e os quatro blocos", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.getByText("Estúdio X")).toBeInTheDocument();
    expect(screen.getByText("Um mar escuro.")).toBeInTheDocument();
    expect(screen.getByText("C:\\Jogos\\Hollow")).toBeInTheDocument();
    expect(screen.getAllByTestId("stat-block")).toHaveLength(4);
    expect(screen.getByText("ADICIONADO EM")).toBeInTheDocument();
    expect(screen.queryByText("Sem descrição.")).toBeNull();
  });

  it("o gráfico mostra 30 barras quando há sessão no mês e a média usa sessionCount", async () => {
    const now = Math.floor(Date.now() / 1000);
    detail = makeDetail({
      playtimeSecs: 36000,
      sessionCount: 4,
      sessions: [{ id: 1, startedAt: now - 7200, endedAt: now - 3600, seconds: 3600 }],
    });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect((await screen.findByTestId("sessions-chart")).children).toHaveLength(30);
    expect(screen.getAllByTestId("stat-block")[2].textContent).toContain("2H 30M");
  });

  it("\"Ver sessões\" e o tempo total abrem o diálogo das sessões", async () => {
    const now = Math.floor(Date.now() / 1000);
    detail = makeDetail({ sessions: [{ id: 1, startedAt: now - 7200, endedAt: now - 3600, seconds: 3600 }] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Ver sessões" }));
    expect(await screen.findByRole("dialog", { name: "Sessões · Hollow Tide" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Tempo total/i }));
    expect(await screen.findByRole("dialog", { name: "Sessões · Hollow Tide" })).toBeInTheDocument();
  });

  it("seções sem itens somem: sobre, sessões e linhas sem valor de dados", async () => {
    detail = makeDetail({ text: {}, tags: [], installDir: "", sessionCount: 0 });
    editData = editOf({ description: fv(), releaseDate: fv(), terms: {} });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByText("SOBRE")).toBeNull();
    expect(screen.queryByTestId("sessions-chart")).toBeNull();
    expect(screen.queryByText(/SESSÕES · 30 DIAS/)).toBeNull();
    expect(screen.getByText("DADOS")).toBeInTheDocument();
    for (const label of ["Estúdio", "Lançamento", "Tags", "Pasta"]) {
      expect(screen.queryByText(label)).toBeNull();
    }
    expect(screen.queryByText("—", { selector: "dd" })).toBeNull();
    expect(screen.getByText("Fonte")).toBeInTheDocument();
  });

  it("última sessão não diz NUNCA quando lastPlayed existe", async () => {
    detail = makeDetail({ lastPlayed: Math.floor(Date.now() / 1000) - 60 });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.getByText("ÚLTIMA SESSÃO · hoje")).toBeInTheDocument();
    expect(screen.queryByText(/NUNCA/)).toBeNull();
  });
});

describe("GamePage: campos da edição", () => {
  it("Dados mostram plataforma, série, conclusão e as três notas com a fonte da crítica", async () => {
    editData = editOf({
      terms: { platform: fv(["PS1"]), series: fv(["Maré"]), completion: fv(null, ["Zerado"]) },
      userScore: fv(null, 77),
    });
    renderPage();
    expect(await screen.findByText("PS1")).toBeInTheDocument();
    expect(screen.getByText("Maré")).toBeInTheDocument();
    expect(screen.getByText("Zerado")).toBeInTheDocument();
    expect(screen.getByText("77")).toBeInTheDocument();
    expect(screen.getByText("91 · Metacritic")).toBeInTheDocument();
    expect(screen.getByText("82")).toBeInTheDocument();
  });

  it("Dados trazem os do PCGamingWiki e as pastas, com a pasta do jogo no lugar do marcador", async () => {
    pcgw = {
      eligible: true,
      state: "ok",
      url: "",
      fetchedAt: 1,
      data: pcgwData({
        api: ["dx12"],
        borderless: "hackable",
        config: [{ system: "Windows", path: String.raw`%APPDATA%\Hollow\cfg.ini` }],
        saves: [{ system: "Steam", path: String.raw`<path-to-game>\saves` }],
      }),
    };
    renderPage();
    expect(await screen.findByText("DirectX 12")).toBeInTheDocument();
    expect(screen.getByText("com ajuste")).toBeInTheDocument();
    expect(screen.queryByText("Janela")).toBeNull();
    expect(screen.getByText(String.raw`%APPDATA%\Hollow\cfg.ini`)).toBeInTheDocument();
    // Caminho de uma loja (não o do Windows): o nome dela vem antes.
    expect(screen.getByText(String.raw`C:\Jogos\Hollow\saves`).querySelector("small")?.textContent).toBe("Steam");
    // Pasta, Config e Saves abrem no Explorer; o núcleo acha a pasta (só o índice da lista vai).
    fireEvent.click(screen.getByText(String.raw`%APPDATA%\Hollow\cfg.ini`));
    expect(api.openPcgwPath).toHaveBeenCalledWith(1, "config", 0);
    fireEvent.click(screen.getByText(String.raw`C:\Jogos\Hollow\saves`));
    expect(api.openPcgwPath).toHaveBeenCalledWith(1, "saves", 0);
    fireEvent.click(screen.getByText(String.raw`C:\Jogos\Hollow`));
    expect(api.openGameFolder).toHaveBeenCalledWith(1, "install");
  });

  it("links viram placas de ícone, na primeira linha de Dados", async () => {
    editData = editOf(
      {},
      {
        links: [
          { name: "", url: "https://store.steampowered.com/app/1" },
          { name: "Wiki", url: "https://wiki.example" },
        ],
      },
    );
    renderPage();
    // Sem nome na edição, o nome vem do site; com nome, vale o dado.
    fireEvent.click(await screen.findByRole("button", { name: "Steam" }));
    expect(api.openExternal).toHaveBeenCalledWith("https://store.steampowered.com/app/1");
    fireEvent.click(screen.getByRole("button", { name: "Wiki" }));
    expect(api.openExternal).toHaveBeenCalledWith("https://wiki.example");
    expect(screen.getByRole("button", { name: "Steam" }).querySelector("svg path")).not.toBeNull();
    // Site sem ícone: a inicial do domínio na placa.
    expect(screen.getByRole("button", { name: "Wiki" })).toHaveTextContent("W");
    const first = document.querySelector(".data-list .data-row");
    expect(first).toHaveTextContent("Links");
    fireEvent.click(screen.getByRole("button", { name: "GameFAQs" }));
    expect(api.openExternal).toHaveBeenCalledWith("https://gamefaqs.gamespot.com/search?game=Hollow+Tide");
  });

  it("jogo sem links ainda ganha a placa do GameFAQs", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: "GameFAQs" })).toBeInTheDocument();
    expect(document.querySelectorAll(".site-ic")).toHaveLength(1);
  });

  it("a placa do GameFAQs não depende da leitura da edição", async () => {
    vi.mocked(api.getGameEdit).mockRejectedValueOnce(new Error("falhou"));
    renderPage();
    expect(await screen.findByRole("button", { name: "GameFAQs" })).toBeInTheDocument();
  });

  it("manual mostra o botão", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByTestId("more-button")).toBeNull();
    detail = makeDetail({ overrides: { manual: "C:/Jogos/manual.pdf" } });
    cleanup();
    renderPage();
    await openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "MANUAL" }));
    expect(api.openManual).toHaveBeenCalledWith(1);
  });

  it("com a conta do Backloggd ligada, o menu ⋯ traz os estados; desligada, o botão some", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByTestId("more-button")).toBeNull();
    cleanup();
    const on = { enabled: true, signedIn: true, queued: 0, state: "ok" as const };
    vi.mocked(api.backloggdStatus).mockResolvedValue(on);
    try {
      renderPage();
      await openMore();
      fireEvent.click(await screen.findByRole("menuitem", { name: "Zerado" }));
      await waitFor(() => expect(api.backloggdMark).toHaveBeenCalled());
    } finally {
      vi.mocked(api.backloggdStatus).mockResolvedValue({ ...on, enabled: false, signedIn: false });
    }
  });

  it("a faixa traz os dados em uma linha e os números Tempo total e Conquistas", async () => {
    detail = makeDetail({ playtimeSecs: 7200 });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(document.querySelector(".hero .band-meta")).toHaveTextContent("ÚLTIMA SESSÃO · NUNCA");
    expect(document.querySelector(".hero .band-stats")).toHaveTextContent("TEMPO TOTAL");
    expect(document.querySelector(".hero .band-stats")).not.toHaveTextContent("CONQUISTAS");
  });

  it("recomp mostra Manual e Abrir launcher conforme a fonte", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByTestId("more-button")).toBeNull();
    detail = makeDetail({ source: "recomp", recomp: { manual: true, launcher: true } });
    cleanup();
    renderPage();
    await openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "ABRIR LAUNCHER" }));
    expect(api.openRecompLauncher).toHaveBeenCalledWith(1);
    await openMore();
    fireEvent.click(await screen.findByRole("menuitem", { name: "MANUAL" }));
    expect(api.openManual).toHaveBeenCalledWith(1);
    detail = makeDetail({ source: "recomp", recomp: { manual: false, launcher: false } });
    cleanup();
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    expect(screen.queryByTestId("more-button")).toBeNull();
  });

  it("comprado e não instalado: Instalar abre a loja; instalado ou de outra fonte mostra só Jogar", async () => {
    detail = makeDetail({ source: "epic", installed: false });
    renderPage();
    const btn = await screen.findByTestId("install-button");
    expect(btn).toHaveTextContent("Instalar");
    expect(screen.queryByTestId("play-button")).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(api.installGame).toHaveBeenCalledWith(1));
    expect(await screen.findByText("Abrindo a Epic Games…")).toBeInTheDocument();
    cleanup();
    detail = makeDetail({ source: "manual", installed: false });
    renderPage();
    expect(await screen.findByTestId("play-button")).toBeDisabled();
    expect(screen.queryByTestId("install-button")).toBeNull();
  });
});

describe("GamePage: o mesmo jogo em várias lojas", () => {
  const two = (steam: boolean, gog: boolean): Partial<GameDetail> => ({
    installed: steam || gog,
    stores: [
      { id: 1, source: "steam", installed: steam, off: false },
      { id: 5, source: "gog", installed: gog, off: false },
    ],
  });

  it("instalado nas duas: pergunta a loja e abre a escolhida; Esc desiste sem abrir", async () => {
    detail = makeDetail(two(true, true));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    const dialog = await screen.findByTestId("store-pick");
    expect(within(dialog).getByRole("heading", { name: "Jogar em qual loja?" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "GOG" }));
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(5));
    await waitFor(() => expect(playButton()).not.toBeDisabled());

    fireEvent.click(playButton());
    fireEvent.keyDown(await screen.findByTestId("store-pick"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("store-pick")).toBeNull());
    expect(api.launchGame).toHaveBeenCalledTimes(1);
  });

  it("com loja padrão, ou só uma instalada, abre direto sem perguntar", async () => {
    detail = makeDetail({ ...two(true, true), storeDefault: 5 });
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(5));
    cleanup();
    resetLaunches();
    detail = makeDetail(two(true, false));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(1));
    expect(screen.queryByTestId("store-pick")).toBeNull();
  });

  it("nenhuma instalada: Instalar pergunta em qual loja", async () => {
    detail = makeDetail(two(false, false));
    renderPage();
    fireEvent.click(await screen.findByTestId("install-button"));
    const dialog = await screen.findByTestId("store-pick");
    expect(within(dialog).getByRole("heading", { name: "Instalar em qual loja?" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "GOG" }));
    await waitFor(() => expect(api.installGame).toHaveBeenCalledWith(5));
    expect(api.launchGame).not.toHaveBeenCalled();
  });
});

describe("GamePage: jogo de vários discos", () => {
  const discs = ["X:/xg/Xenogears (Disc 1).cue", "X:/xg/Xenogears (Disc 2).cue"];
  const rom = (d: string[]): Partial<GameDetail> => ({
    source: "emulator",
    launch: { kind: "emulator", rom: d[0] ?? "X:/xg/Xenogears.cue", profile: null, platform: "PS1", discs: d },
  });

  it("pergunta em qual disco começar, com o disco 1 focado; abre o escolhido e Esc desiste", async () => {
    detail = makeDetail(rom(discs));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    const dialog = await screen.findByTestId("disc-pick");
    expect(within(dialog).getByRole("heading", { name: "Começar em qual disco?" })).toBeInTheDocument();
    // Enter já começa pelo disco 1: é ele que recebe o foco.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: /^Disco 1/ })).toHaveFocus());
    fireEvent.click(within(dialog).getByRole("button", { name: /^Disco 2/ }));
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(1, null, 1));
    await waitFor(() => expect(playButton()).not.toBeDisabled());

    fireEvent.click(playButton());
    fireEvent.keyDown(await screen.findByTestId("disc-pick"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("disc-pick")).toBeNull());
    expect(api.launchGame).toHaveBeenCalledTimes(1);
  });

  it("um disco só abre direto, sem perguntar", async () => {
    detail = makeDetail(rom([]));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(1));
    expect(screen.queryByTestId("disc-pick")).toBeNull();
  });

  it("uma ação que não abre os discos (arquivo, link) abre direto, sem perguntar", async () => {
    vi.mocked(api.launchUsesDiscs).mockResolvedValueOnce(false);
    detail = makeDetail(rom(discs));
    renderPage();
    await screen.findByRole("heading", { name: "Hollow Tide" });
    fireEvent.click(playButton());
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(1));
    expect(api.launchUsesDiscs).toHaveBeenCalledWith(1, null);
    expect(screen.queryByTestId("disc-pick")).toBeNull();
  });
});

describe("GamePage: OverlayToggle", () => {
  it("usa o componente Button no interruptor e nos botões de ação para manter o estilo da barra", async () => {
    prisma = { installed: true, connected: true, appVersion: "1.2", caps: ["options", "fullscreenizer"], protocolMismatch: false };
    options = { power: null, pad: null, gameRunning: false, exeKnown: true, game: gameOptions({ fullscreenizer: false }) };
    vi.mocked(api.setSetting).mockImplementationOnce(async (k, v) => {
      store.set(k, v);
    });

    renderPage();
    const box = await screen.findByTestId("overlay-toggle");
    const sw = within(box).getByRole("switch", { name: "Overlay do launcher" });
    expect(sw).toHaveClass("btn", "btn-outline", "btn-sm", "prisma-btn", "prisma-switch");
    expect(sw).toHaveAttribute("aria-checked", "false");

    const bothBtn = await within(box).findByRole("button", { name: "Ligar os dois" });
    expect(bothBtn).toHaveClass("btn", "btn-solid", "btn-sm", "pmenu-action");

    fireEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "true"));

    const steamBtn = await within(box).findByRole("button", { name: "Reiniciar a Steam e desligar" });
    expect(steamBtn).toHaveClass("btn", "btn-solid", "btn-sm", "pmenu-action");

    fireEvent.click(steamBtn);
    const confirmBtn = await within(box).findByRole("button", { name: "Confirmar: reiniciar a Steam" });
    const cancelBtn = within(box).getByRole("button", { name: "Cancelar" });
    expect(confirmBtn).toHaveClass("btn", "btn-solid", "btn-sm", "pmenu-action");
    expect(cancelBtn).toHaveClass("btn", "btn-solid", "btn-sm", "pmenu-action");
  });
});
