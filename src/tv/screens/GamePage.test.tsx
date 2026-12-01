import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { AchievementsView, GameDetail, GameEdit } from "../../data/types";
import { makeEdit } from "../../desktop/edit/game/fixture";

let detail: GameDetail;
let achievements: AchievementsView;
let edit: GameEdit;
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
  getGame: vi.fn(async () => detail),
  getGameEdit: vi.fn(async () => edit),
  openExternal: vi.fn(async () => {}),
  openGameFolder: vi.fn(async () => {}),
  getAchievements: vi.fn(async () => achievements),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  listGames: vi.fn(async () => []),
  launchGame: vi.fn(async () => {}),
  launchUsesDiscs: vi.fn(async () => true),
  setFavorite: vi.fn(async () => {}),
  prismaStatus: vi.fn(async () => ({ installed: true, connected: true, appVersion: "1", caps: ["options"], protocolMismatch: false })),
  prismaOptions: vi.fn(async () => ({ power: null, pad: null, gameRunning: false, exeKnown: false, game: null })),
  prismaSet: vi.fn(async () => ({ on: null, level: null })),
  prismaExeCandidates: vi.fn(async () => ["C:/Jogos/X/Jogo.exe", "C:/Jogos/X/Launcher.exe"]),
  prismaSetExe: vi.fn(async () => {}),
  getGamePcgw: vi.fn(async () => ({ eligible: true, state: null, url: "", fetchedAt: null, data: null })),
  refreshGamePcgw: vi.fn(async () => false),
}));
// Navegador da TV: comandos do launcher falsos; `closed` é o aviso de B apertado na página.
const browserEvents = vi.hoisted(() => ({ closed: null as null | (() => void) }));
vi.mock("../../data/overlay", async (orig) => ({
  ...(await orig<typeof import("../../data/overlay")>()),
  overlayBrowser: vi.fn(async () => {}),
  overlayBrowserGo: vi.fn(async () => {}),
  overlayBrowserClose: vi.fn(async () => {}),
  useTvBrowserClosed: (cb: () => void) => {
    browserEvents.closed = cb;
  },
  useTvBrowserUrl: () => {},
}));
vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import * as overlay from "../../data/overlay";
import { setLang } from "../../data/i18n";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { TvStoreChoice } from "../overlays/StorePick";
import { GamePage } from "./GamePage";

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}

function mount(onBack = vi.fn(), onEdit = vi.fn(), onAchievements = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FocusProvider>
        <Grab />
        <TvStoreChoice>
          <GamePage id={7} onBack={onBack} onEdit={onEdit} onAchievements={onAchievements} />
        </TvStoreChoice>
      </FocusProvider>
    </QueryClientProvider>,
  );
  return { onBack, onEdit, onAchievements };
}

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
  achievements = { total: 0, unlocked: 0, items: [] };
  edit = makeEdit();
  detail = {
    id: 7,
    name: "Breath of Fire IV",
    source: "steam",
    sourceId: "7",
    installDir: "C:\\Jogos\\BoF4",
    launch: { kind: "exe", path: "C:\\Jogos\\BoF4\\bof4.exe", args: [], workdir: null },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 1_700_000_000,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 3600,
    tags: [],
    collections: [],
    text: { description: "Um RPG.", genres: "RPG" },
    art: {},
    palette: null,
    sessions: [],
    sessionCount: 3,
    overrides: {},
    importedName: "Breath of Fire IV",
  } as GameDetail;
});

describe("GamePage", () => {
  test("Jogar inicia e favorito grava", async () => {
    mount();
    await screen.findByRole("heading", { name: "Breath of Fire IV" });
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("confirm"));
    expect(api.launchGame).toHaveBeenCalledWith(7);
    act(() => focus.setFocus(screen.getByRole("button", { name: "Favorito" })));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith(7, true));
  });

  test("a faixa traz tempo total e conquistas; o cartão Seu jogo não repete", async () => {
    achievements = { total: 10, unlocked: 4, items: [] };
    mount();
    await screen.findByRole("heading", { name: "Breath of Fire IV" });
    const band = document.querySelector(".tv-brow .band-stats") as HTMLElement;
    expect(band).toHaveTextContent("TEMPO TOTAL");
    expect(band).toHaveTextContent("1H");
    await waitFor(() => expect(band).toHaveTextContent("CONQUISTAS"));
    expect(document.querySelector(".tv-tags")).toBeNull();
    expect(document.querySelector(".tv-prog")).toBeNull();
    // "Sessões" também é o título do bloco; aqui vale a linha do cartão.
    expect(screen.getByText("Sessões", { selector: ".tv-kv" })).toBeInTheDocument();
  });

  test("X foca as opções", async () => {
    mount();
    await screen.findByRole("heading", { name: "Breath of Fire IV" });
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    await screen.findByText("Habilitar");
    act(() => void focus.act("details"));
    const first = document.querySelector("#tv-opts .tv-opt");
    expect(first).toBeTruthy();
    expect(focus.focused).toBe(first);
  });

  test("sem conquistas mostra o texto e nada focável na faixa", async () => {
    mount();
    await screen.findByRole("heading", { name: "Breath of Fire IV" });
    const sec = await screen.findByRole("region", { name: "Conquistas" });
    expect(sec.textContent).toMatch(/Sem conquistas/);
    expect(sec.querySelectorAll("[data-f]").length).toBe(0);
  });

  test("Dados: placas dos links, A abre o site no navegador do Prisma e a pasta só aparece", async () => {
    edit = makeEdit({
      links: [
        { name: "", url: "https://store.steampowered.com/app/1" },
        { name: "Wiki do jogo", url: "https://castlevania.fandom.com/wiki/X" },
      ],
    });
    mount();
    const sec = await screen.findByRole("region", { name: "Dados" });
    const plates = await within(sec).findAllByRole("button");
    expect(plates.map((b) => b.getAttribute("aria-label"))).toEqual(["Steam", "Wiki do jogo", "GameFAQs"]);
    expect(sec.querySelector("h2 small")).toHaveTextContent("3 links");
    // O nome e o domínio do link em foco ficam embaixo da fileira.
    act(() => focus.setFocus(plates[0]));
    await waitFor(() => expect(sec.querySelector(".tv-site-name")).toHaveTextContent("Steamstore.steampowered.com"));
    // O jsdom não tem geometria para o direcional: o foco vai direto na segunda placa.
    act(() => focus.setFocus(plates[1]));
    act(() => void focus.act("confirm"));
    // Na tela cheia o link abre no navegador do Prisma (o controle navega), não no do Windows.
    const dialog = await screen.findByRole("dialog", { name: "Navegador" });
    await waitFor(() =>
      expect(overlay.overlayBrowser).toHaveBeenCalledWith("https://castlevania.fandom.com/wiki/X", expect.any(Object), true),
    );
    expect(api.openExternal).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent("castlevania.fandom.com");
    expect(dialog.contains(focus.focused)).toBe(true);
    // LB/RB com a barra em foco andam no histórico; nada vaza para a página do jogo atrás.
    act(() => void focus.act("prev"));
    expect(overlay.overlayBrowserGo).toHaveBeenCalledWith("back");
    // Baixo na barra devolve o foco à página.
    act(() => void focus.act("down"));
    expect(overlay.overlayBrowserGo).toHaveBeenCalledWith("focus");
    // B fecha a página e o foco volta à placa que a abriu.
    act(() => void focus.act("back"));
    expect(screen.queryByRole("dialog")).toBeNull();
    // O fechar entra na fila depois do abrir.
    await waitFor(() => expect(overlay.overlayBrowserClose).toHaveBeenCalled());
    expect(focus.focused).toBe(plates[1]);
    // B apertado com a página em foco chega pelo launcher: também fecha e devolve o foco.
    act(() => void focus.act("confirm"));
    await screen.findByRole("dialog", { name: "Navegador" });
    act(() => browserEvents.closed?.());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(focus.focused).toBe(plates[1]);
    // A pasta de instalação aparece, mas não é botão: não abre o Explorer.
    expect(within(sec).getByText(String.raw`C:\Jogos\BoF4`)).toBeInTheDocument();
    expect(within(sec).queryByTitle(/C:/)).toBeNull();
    expect(api.openGameFolder).not.toHaveBeenCalled();
  });

  test("abrir o jogo pede o PCGamingWiki (o núcleo só consulta se passou do prazo)", async () => {
    mount();
    await waitFor(() => expect(api.refreshGamePcgw).toHaveBeenCalledWith(7, false));
  });

  test("Dados sem links: fica só a placa do GameFAQs, que abre a busca no navegador do Prisma", async () => {
    mount();
    const sec = await screen.findByRole("region", { name: "Dados" });
    const plate = await within(sec).findByRole("button", { name: "GameFAQs" });
    expect(sec.querySelectorAll("[data-f]").length).toBe(1);
    act(() => focus.setFocus(plate));
    act(() => void focus.act("confirm"));
    await screen.findByRole("dialog", { name: "Navegador" });
    await waitFor(() =>
      expect(overlay.overlayBrowser).toHaveBeenCalledWith("https://gamefaqs.gamespot.com/search?game=Breath+of+Fire+IV", expect.any(Object), true),
    );
    expect(sec).toHaveTextContent("Fonte");
  });

  test("direita sem vizinho leva a Editar jogo", async () => {
    mount();
    await waitFor(() => expect(focus.focused?.textContent).toContain("Jogar"));
    act(() => void focus.act("right"));
    expect(focus.focused?.textContent).toContain("Editar jogo");
  });

  test("sem o exe do jogo: Habilitar, escolher o exe e as opções passam a valer", async () => {
    mount();
    const enable = (await screen.findByText("Habilitar")).closest<HTMLElement>("[data-f]")!;
    fireEvent.click(enable);
    await screen.findByText("Jogo.exe");
    fireEvent.click(screen.getByText("Habilitar").closest<HTMLElement>("[data-f]")!);
    await waitFor(() => expect(api.prismaSetExe).toHaveBeenCalledWith(7, "C:/Jogos/X/Jogo.exe"));
  });

  test("Y edita o jogo; Select fica para a gaveta do jogo (TvApp)", async () => {
    achievements = {
      total: 1,
      unlocked: 0,
      items: [{ apiName: "a", name: "Uma", description: "", hidden: false, iconPath: null, iconLockedPath: null, rarity: null, unlockedAt: null, softcore: false }],
    };
    const { onEdit, onAchievements } = mount();
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("filters"));
    expect(onEdit).toHaveBeenCalledWith(7);
    await screen.findByText("Uma");
    act(() => void focus.act("view"));
    expect(onAchievements).not.toHaveBeenCalled();
  });

  test("B volta", async () => {
    const { onBack } = mount();
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("back"));
    expect(onBack).toHaveBeenCalled();
  });

  test("duas lojas instaladas: A pergunta na gaveta, B volta sem abrir e a escolha abre a loja", async () => {
    detail = {
      ...detail,
      stores: [
        { id: 7, source: "steam", installed: true, off: false },
        { id: 9, source: "gog", installed: true, off: false },
      ],
    };
    mount();
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("confirm"));
    const pick = await screen.findByTestId("tv-store-pick");
    expect([...pick.querySelectorAll("[data-f]")].map((b) => b.textContent)).toEqual(["Steam", "GOG"]);
    expect(api.launchGame).not.toHaveBeenCalled();
    act(() => void focus.act("back"));
    await waitFor(() => expect(screen.queryByTestId("tv-store-pick")).toBeNull());
    expect(api.launchGame).not.toHaveBeenCalled();
    expect(pick).toBeTruthy();

    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("confirm"));
    await screen.findByTestId("tv-store-pick");
    await waitFor(() => expect(focus.focused?.textContent).toBe("Steam"));
    act(() => focus.setFocus(within(screen.getByTestId("tv-store-pick")).getByText("GOG")));
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(9));
    await waitFor(() => expect(screen.queryByTestId("tv-store-pick")).toBeNull());
  });

  test("vários discos: A pergunta o disco na gaveta com o disco 1 focado, e A de novo começa por ele", async () => {
    detail = {
      ...detail,
      source: "emulator",
      launch: { kind: "emulator", rom: "X:/xg/XG (Disc 1).cue", profile: null, platform: "PS1", discs: ["X:/xg/XG (Disc 1).cue", "X:\\xg\\XG (Disc 2).cue"] },
    };
    mount();
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("confirm"));
    const pick = await screen.findByTestId("tv-disc-pick");
    expect([...pick.querySelectorAll("[data-f]")].map((b) => b.textContent)).toEqual(["Disco 1 XG (Disc 1).cue", "Disco 2 XG (Disc 2).cue"]);
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/^Disco 1/));
    expect(api.launchGame).not.toHaveBeenCalled();
    act(() => void focus.act("confirm"));
    await waitFor(() => expect(api.launchGame).toHaveBeenCalledWith(7, null, 0));
    await waitFor(() => expect(screen.queryByTestId("tv-disc-pick")).toBeNull());
  });

  test("saves nos dois PCs: a gaveta pergunta qual manter; B desiste, o outro PC restaura e abre", async () => {
    const conflict = {
      status: "conflict" as const,
      gameId: 7,
      gameName: "Hollow Knight: Silksong",
      displayName: "Hollow Knight: Silksong",
      localChangedAt: 300,
      slot: {
        name: "2026-12-01 - NOTEBOOK.zip",
        at: 200,
        pc: "NOTEBOOK",
        size: 100,
        beforeRestore: false,
        sameAsLocal: false,
        label: null,
        pinned: false,
      },
    };
    vi.mocked(api.launchGame)
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce(conflict)
      .mockResolvedValueOnce({ status: "launched", downloadedFrom: null, emuState: null, warnings: [], syncRan: true });
    detail = { ...detail, name: "Hollow Knight: Silksong" };
    mount();
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("confirm"));
    let pick = await screen.findByTestId("tv-save-keep");
    expect(pick).toHaveTextContent("Qual save manter?");
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/^Este PC/));
    act(() => void focus.act("back"));
    await waitFor(() => expect(screen.queryByTestId("tv-save-keep")).toBeNull());
    expect(api.launchGame).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(focus.focused?.textContent).toMatch(/Jogar/));
    act(() => void focus.act("confirm"));
    pick = await screen.findByTestId("tv-save-keep");
    await waitFor(() => expect(focus.focused?.textContent).toMatch(/^Este PC/));
    act(() => focus.setFocus(within(pick).getByText(/^NOTEBOOK/)));
    act(() => void focus.act("confirm"));
    await waitFor(() =>
      expect(api.launchGame).toHaveBeenLastCalledWith(7, null, null, {
        kind: "remote",
        game: "Hollow Knight: Silksong",
        slot: "2026-12-01 - NOTEBOOK.zip",
      }),
    );
  });
});
