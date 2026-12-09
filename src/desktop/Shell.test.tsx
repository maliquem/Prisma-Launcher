import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { GameSummary, PrismaStatus, SmartList } from "../data/types";
import { resetActivity, updateActivity } from "../data/activity";
import { setLang } from "../data/i18n";
import * as updates from "../data/updates";

const store = new Map<string, string>();
let games: GameSummary[] = [];
let lists: SmartList[] = [];
let prisma: PrismaStatus = { installed: true, connected: true, appVersion: "0.14", caps: [], protocolMismatch: false };

// A busca de atualização na abertura tem teste próprio (UpdateDialog.test).
vi.mock("./UpdateDialog", () => ({ default: () => null }));
vi.mock("../data/api", () => ({
  ignoredGames: vi.fn(async () => []),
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
  openExternal: vi.fn(async () => {}),
  bugReport: vi.fn(async () => ({ url: "u", full: "f", cut: false })),
  listGames: vi.fn(async () => games),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  listCollections: vi.fn(async () => []),
  storeStatus: vi.fn(async () => []),
  createCollection: vi.fn(async () => 40),
  addToCollection: vi.fn(async () => {}),
  listSmartLists: vi.fn(async () => lists),
  saveSmartList: vi.fn(async (id: number | null, name: string, rules: string, sort: string) => {
    const nid = id ?? lists.length + 10;
    lists = [...lists.filter((l) => l.id !== nid), { id: nid, name: name.trim(), rules, sort, createdAt: 0 }];
    return nid;
  }),
  deleteSmartList: vi.fn(async (id: number) => {
    lists = lists.filter((l) => l.id !== id);
  }),
  prismaStatus: vi.fn(async () => prisma),
  prismaLearnMore: vi.fn(async () => {}),
  hasCredential: vi.fn(async () => false),
  refreshLibrary: vi.fn(async () => {}),
  refreshAchievements: vi.fn(async () => {}),
  getAutostart: vi.fn(async () => ({ enabled: false, minimized: false })),
  installMode: vi.fn(async () => ({
    mode: "install",
    installed: true,
    dataDir: "C:\dados",
    mediaDir: "C:\dados\media",
    mediaAppdata: "C:\dados\media",
    mediaLauncher: "D:\launcher\data\media",
    errors: [],
  })),
  mediaSpace: vi.fn(async () => ({ free: 100, used: { bytes: 10, games: 1 } })),
  metadataScopeCounts: vi.fn(async () => ({ all: 10, installed: 4 })),
  achievementHighlights: vi.fn(async () => ({
    recent: [
      { gameId: 2, apiName: "a1", name: "Primeiro passo", description: "", hidden: false,
        iconPath: null, iconLockedPath: null, rarity: 3.2, unlockedAt: 1_700_000_000 },
    ],
    rarest: [],
  })),
  getAchievements: vi.fn(async () => ({
    total: 2,
    unlocked: 1,
    items: [
      { apiName: "a1", name: "Primeiro passo", description: "d", hidden: false,
        iconPath: null, iconLockedPath: null, rarity: 3.2, unlockedAt: 1_700_000_000 },
      { apiName: "a2", name: "Fim", description: "d", hidden: false,
        iconPath: null, iconLockedPath: null, rarity: 40, unlockedAt: null },
    ],
  })),
}));

import * as api from "../data/api";
import Shell from "./Shell";

function game(p: Partial<GameSummary>): GameSummary {
  return {
    id: 1,
    source: "steam",
    sourceId: "1",
    name: "Hollow Tide",
    installDir: "",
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

function renderShell(props: Parameters<typeof Shell>[0] = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Shell {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  resetActivity();
  vi.mocked(api.setSetting).mockClear();
  prisma = { installed: true, connected: true, appVersion: "0.14", caps: [], protocolMismatch: false };
  lists = [];
  games = [
    game({ id: 1, name: "Hollow Tide", metadataState: "pending" }),
    game({ id: 2, name: "Celeste", installed: false }),
  ];
});

describe("Shell", () => {
  it("a tecla / foca a busca", async () => {
    renderShell();
    const input = await screen.findByLabelText("Buscar jogos");
    expect(input).not.toHaveFocus();
    fireEvent.keyDown(window, { key: "/" });
    expect(input).toHaveFocus();
  });

  it("Ctrl+F foca a busca da biblioteca sem abrir a busca do WebView2", async () => {
    renderShell();
    const input = await screen.findByLabelText("Buscar jogos");
    // fireEvent devolve false quando alguém chamou preventDefault.
    expect(fireEvent.keyDown(window, { key: "f", ctrlKey: true })).toBe(false);
    expect(input).toHaveFocus();
  });

  it("Ctrl+Shift+F abre a barra de procurar na página e Esc fecha", async () => {
    renderShell();
    await screen.findByLabelText("Buscar jogos");
    expect(screen.queryByRole("search", { name: "Procurar na página" })).toBeNull();
    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    const field = await screen.findByRole("textbox", { name: "Procurar na página" });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("search", { name: "Procurar na página" })).toBeNull());
  });

  it("a tecla / dentro de um campo não rouba o foco", async () => {
    renderShell();
    const input = await screen.findByLabelText("Buscar jogos");
    input.focus();
    const field = document.createElement("textarea");
    document.body.appendChild(field);
    field.focus();
    fireEvent.keyDown(field, { key: "/" });
    expect(input).not.toHaveFocus();
    field.remove();
  });

  it("a tecla / com um diálogo aberto não tira o foco dele", async () => {
    renderShell();
    const input = await screen.findByLabelText("Buscar jogos");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const button = document.createElement("button");
    dialog.appendChild(button);
    document.body.appendChild(dialog);
    button.focus();
    fireEvent.keyDown(button, { key: "/" });
    expect(input).not.toHaveFocus();
    expect(button).toHaveFocus();
    // Mesmo com o foco fora do diálogo, enquanto ele estiver aberto.
    button.blur();
    fireEvent.keyDown(window, { key: "/" });
    expect(input).not.toHaveFocus();
    dialog.remove();
    fireEvent.keyDown(window, { key: "/" });
    expect(input).toHaveFocus();
  });

  it("GRADE | DETALHE grava ui.library_mode", async () => {
    renderShell();
    fireEvent.click(await screen.findByRole("radio", { name: "Detalhe" }));
    await waitFor(() =>
      expect(api.setSetting).toHaveBeenCalledWith("ui.library_mode", "detail"),
    );
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Detalhe" })).toHaveAttribute(
        "aria-checked",
        "true",
      ),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Grade" }));
    await waitFor(() =>
      expect(api.setSetting).toHaveBeenCalledWith("ui.library_mode", "grid"),
    );
  });

  it("pílula Estado liga Instalados; o chip ativo remove e Limpar tudo zera", async () => {
    renderShell();
    const pill = await screen.findByRole("button", { name: "Estado" });
    fireEvent.click(pill);
    fireEvent.click(await screen.findByRole("option", { name: /Instalados/ }));
    expect(pill).toHaveTextContent("Estado: Instalados");
    fireEvent.click(screen.getByRole("button", { name: "Remover filtro Estado: Instalados" }));
    expect(pill).toHaveTextContent(/^Estado$/);
    fireEvent.click(screen.getByRole("option", { name: /Instalados/ }));
    fireEvent.click(screen.getByRole("button", { name: "Limpar tudo" }));
    expect(pill).toHaveTextContent(/^Estado$/);
  });

  it("Análise manual só aparece com counts.needsConfirm > 0", async () => {
    const { unmount } = renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Estado" }));
    await screen.findByRole("option", { name: /Instalados/ });
    expect(screen.queryByRole("option", { name: /Análise manual/ })).toBeNull();
    unmount();
    games = [game({ id: 1, metadataState: "needs_confirm" })];
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Estado" }));
    expect(await screen.findByRole("option", { name: /Análise manual/ })).toBeInTheDocument();
  });

  it("Busca avançada: monta, salva como lista marcada e reabre para editar", async () => {
    games = [
      game({ id: 1, name: "Breath of Fire IV", platforms: ["PS1"], developer: "Capcom" }),
      game({ id: 2, name: "Celeste", platforms: ["PC"], installed: false }),
      game({ id: 3, name: "Chrono Cross", platforms: ["PS1"], favorite: true }),
    ];
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Busca avançada" }));
    expect(await screen.findByRole("heading", { name: "Busca avançada" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Plataforma" }));
    fireEvent.click(await screen.findByRole("option", { name: /PS1/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("switch", { name: "Já jogado" }));
    fireEvent.click(screen.getByRole("switch", { name: "Já jogado" }));
    fireEvent.click(screen.getByRole("radio", { name: "A a Z" }));
    await waitFor(() => expect(screen.queryByText("Celeste")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Salvar como lista" }));
    fireEvent.change(await screen.findByLabelText("Nome da lista"), { target: { value: "JRPGs de PS1" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() =>
      expect(api.saveSmartList).toHaveBeenCalledWith(
        null,
        "JRPGs de PS1",
        JSON.stringify({ v: 1, groups: { platform: { any: ["PS1"] } } }),
        "name_asc",
      ),
    );
    // Volta à Biblioteca com a lista marcada: título e contagem são os dela.
    const title = await screen.findByRole("heading", { level: 1, name: /JRPGs de PS1/ });
    expect(title).toHaveTextContent("2 jogos");
    expect(store.get("ui.library_lists")).toBe("[10]");

    fireEvent.click(screen.getByRole("button", { name: /^Listas/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar JRPGs de PS1" }));
    expect(await screen.findByRole("heading", { name: "JRPGs de PS1" })).toBeInTheDocument();
    // A Biblioteca ainda sai em animação; espera ficar só a Busca avançada.
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Plataforma: PS1" })).toHaveLength(1));
    expect(screen.getByRole("radio", { name: "A a Z" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "VOLTAR" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Listas/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Mostrar JRPGs de PS1" }));
    expect(await screen.findByRole("heading", { level: 1, name: /^Biblioteca/ })).toHaveTextContent("3 jogos");
  });

  it("Busca avançada: texto salvo em lista restaura ao editar e limpa ao sair", async () => {
    games = [
      game({ id: 1, name: "Breath of Fire IV", platforms: ["PS1"] }),
      game({ id: 2, name: "Chrono Cross", platforms: ["PS1"] }),
    ];
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Busca avançada" }));
    const advSearch = await screen.findByRole("searchbox", { name: "Busca avançada" });
    fireEvent.change(advSearch, { target: { value: "Chrono" } });
    await waitFor(() => expect(screen.queryByText("Breath of Fire IV")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Salvar como lista" }));
    fireEvent.change(await screen.findByLabelText("Nome da lista"), { target: { value: "Só Chrono" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("heading", { level: 1, name: /Só Chrono/ })).toHaveTextContent("1 jogos");

    fireEvent.click(screen.getByRole("button", { name: /^Listas/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar Só Chrono" }));
    expect(await screen.findByRole("searchbox", { name: "Busca avançada" })).toHaveValue("Chrono");
    fireEvent.click(screen.getByRole("button", { name: "VOLTAR" }));
    expect(await screen.findByRole("textbox", { name: "Buscar jogos" })).toHaveValue("");
  });

  it("chip Ordem abre as oito ordens, aplica e persiste a escolhida", async () => {
    renderShell();
    const chip = await screen.findByRole("button", { name: /^Ordem/ });
    expect(chip).toHaveTextContent("último jogado ↓");
    fireEvent.click(chip);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitemradio")).toHaveLength(8);
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "nome ↑" }));
    expect(chip).toHaveTextContent("nome ↑");
    await waitFor(() => expect(api.setSetting).toHaveBeenCalledWith("ui.library_sort", "name_asc"));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("restaura ui.library_sort, cai com segurança para a padrão quando inválido e mantém na troca com Recentes", async () => {
    store.set("ui.library_sort", "invalido");
    const first = renderShell();
    expect(await screen.findByRole("button", { name: /^Ordem/ })).toHaveTextContent("último jogado ↓");
    first.unmount();

    store.set("ui.library_sort", "name_asc");
    renderShell();
    const chip = await screen.findByRole("button", { name: /^Ordem/ });
    await waitFor(() => expect(chip).toHaveTextContent("nome ↑"));

    const nav = screen.getByRole("navigation", { name: "Navegação" });
    fireEvent.click(within(nav).getByRole("button", { name: "Recentes" }));
    expect(chip).toHaveTextContent("último jogado ↓");
    expect(within(nav).getByRole("button", { name: "Recentes" })).toHaveAttribute("aria-current", "page");
    expect(store.get("ui.library_sort")).toBe("name_asc");

    fireEvent.click(within(nav).getByRole("button", { name: "Biblioteca" }));
    expect(chip).toHaveTextContent("nome ↑");
  });

  it("falha ao gravar ui.library_sort volta ao valor anterior e avisa", async () => {
    vi.mocked(api.setSetting).mockRejectedValueOnce({ code: "db", params: {} });
    renderShell();
    const chip = await screen.findByRole("button", { name: /^Ordem/ });
    fireEvent.click(chip);
    const menu = await screen.findByRole("menu");
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "nome ↑" }));
    expect(await screen.findByText("Erro no banco de dados da biblioteca.")).toBeInTheDocument();
    await waitFor(() => expect(chip).toHaveTextContent("último jogado ↓"));
  });

  it("menu Ordem: foco no item marcado e as setas andam pelos itens", async () => {
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: /^Ordem/ }));
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitemradio");
    const checked = items.findIndex((i) => i.getAttribute("aria-checked") === "true");
    await waitFor(() => expect(items[checked]).toHaveFocus());
    fireEvent.keyDown(items[checked], { key: "ArrowDown" });
    expect(items[(checked + 1) % items.length]).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(items[items.length - 1]).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(items[0]).toHaveFocus();
  });

  it("as pílulas mostram só os grupos com opções; Esc fecha o menu", async () => {
    games = [game({ id: 1, tags: ["RPG"], collections: [3] })];
    vi.mocked(api.listCollections).mockResolvedValueOnce([{ id: 3, name: "Favoritos de sempre" } as never]);
    renderShell();
    expect(await screen.findByRole("button", { name: "Fonte" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tags" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Coleções" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gênero" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tags" }));
    expect(await screen.findByRole("listbox", { name: "Tags" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("Ctrl+, e Adicionar jogo chamam os pontos de entrada", async () => {
    const onOpenSettings = vi.fn();
    const onAddGame = vi.fn();
    renderShell({ onOpenSettings, onAddGame });
    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole("button", { name: "Adicionar jogo" }));
    expect(onAddGame).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(2);
  });

  it("a engrenagem abre as configurações no lugar da biblioteca; VOLTAR e Esc fecham", async () => {
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Configurações" }));
    expect(await screen.findByTestId("settings-page")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Estado" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "VOLTAR" }));
    // A tela sai com animação (ViewSwap).
    await waitFor(() => expect(screen.queryByTestId("settings-page")).toBeNull());
    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    expect(await screen.findByTestId("settings-page")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    // A tela sai com animação (ViewSwap).
    await waitFor(() => expect(screen.queryByTestId("settings-page")).toBeNull());
  });

  it("o menu marca o item derivado do estado; Favoritos liga o filtro", async () => {
    renderShell();
    const nav = await screen.findByRole("navigation", { name: "Navegação" });
    const item = (name: string) => within(nav).getByRole("button", { name });
    expect(item("Biblioteca")).toHaveAttribute("aria-current", "page");
    fireEvent.click(item("Favoritos"));
    expect(item("Favoritos")).toHaveAttribute("aria-current", "page");
    expect(item("Biblioteca")).not.toHaveAttribute("aria-current");
    fireEvent.click(item("Biblioteca"));
    expect(item("Biblioteca")).toHaveAttribute("aria-current", "page");
  });

  it("configurações abertas: nenhum item do menu marcado", async () => {
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Configurações" }));
    await screen.findByTestId("settings-page");
    const nav = screen.getByRole("navigation", { name: "Navegação" });
    expect(nav.querySelector("[aria-current]")).toBeNull();
  });

  it("trocar Grade/Detalhe sai da Busca avançada e das configurações", async () => {
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Busca avançada" }));
    await screen.findByRole("heading", { name: "Busca avançada" });
    fireEvent.click(screen.getByRole("radio", { name: "Detalhe" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Busca avançada" })).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Configurações" }));
    await screen.findByTestId("settings-page");
    fireEvent.click(screen.getAllByRole("radio", { name: "Grade" })[0]);
    await waitFor(() => expect(screen.queryByTestId("settings-page")).toBeNull());
  });

  it("clicar numa aba do menu sai das configurações", async () => {
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Configurações" }));
    await screen.findByTestId("settings-page");
    const nav = screen.getByRole("navigation", { name: "Navegação" });
    fireEvent.click(within(nav).getByRole("button", { name: "Favoritos" }));
    // A tela sai com animação (ViewSwap).
    await waitFor(() => expect(screen.queryByTestId("settings-page")).toBeNull());
    expect(within(nav).getByRole("button", { name: "Favoritos" })).toHaveAttribute("aria-current", "page");
  });

  it("aba Conquistas (Estante): jogos à esquerda, filtro 100%, jogo escolhido à direita e Abrir", async () => {
    games = [
      game({ id: 1, name: "Completo", achievements: { unlocked: 10, total: 10 } }),
      game({ id: 2, name: "Pela metade", achievements: { unlocked: 1, total: 2 } }),
      game({ id: 3, name: "Sem conquistas" }),
    ];
    // A grade de conquistas é virtualizada: sem tamanho (o jsdom não tem layout) não monta nada.
    for (const [k, v] of [["clientWidth", 1040], ["clientHeight", 800]] as const)
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
    onTestFinished(() => {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
    });
    renderShell();
    const nav = await screen.findByRole("navigation", { name: "Navegação" });
    fireEvent.click(within(nav).getByRole("button", { name: "Conquistas" }));
    expect(await screen.findByRole("button", { name: /^Completo/ })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Conquistas" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("button", { name: "Biblioteca" })).not.toHaveAttribute("aria-current");
    // Só na lista da aba: com tamanho, a grade da Biblioteca (ainda montada) também mostra as capas.
    expect(within(document.querySelector<HTMLElement>(".achp-side")!).queryByText("Sem conquistas")).toBeNull();
    // Abre no jogo da conquista mais recente.
    expect(await screen.findByRole("heading", { name: "Pela metade" })).toBeInTheDocument();
    expect(await screen.findByText("Fim")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "100%" }));
    expect(screen.queryByRole("button", { name: /^Pela metade/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Todos" }));

    fireEvent.click(screen.getByRole("button", { name: /^Completo/ }));
    expect(await screen.findByRole("heading", { name: "Completo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir a página do jogo" }));
    await waitFor(() => expect(within(nav).getByRole("button", { name: "Biblioteca" })).toHaveAttribute("aria-current", "page"));
  });

  it("a barra de status mostra Prisma e metadados prontos", async () => {
    renderShell();
    expect(await screen.findByText(/CONECTADO|conectado/i)).toHaveTextContent(
      /conectado v0\.14/i,
    );
    expect(await screen.findByText("1/2")).toBeInTheDocument();
  });

  it("desconectado sai inteiro em texto apagado", async () => {
    prisma = { installed: true, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    renderShell();
    const readout = (await screen.findByText(/desconectado/i)).closest(".label");
    expect(readout).toHaveAttribute("data-tone", "dim");
  });

  it("o clique muda o modo na hora, antes de gravar", async () => {
    let release: () => void = () => {};
    vi.mocked(api.setSetting).mockImplementationOnce(
      (key: string, value: string) =>
        new Promise<void>((res) => {
          release = () => {
            store.set(key, value);
            res();
          };
        }),
    );
    renderShell();
    fireEvent.click(await screen.findByRole("radio", { name: "Detalhe" }));
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Detalhe" })).toHaveAttribute("aria-checked", "true"),
    );
    release();
  });

  it("falha ao gravar o modo mostra aviso e volta ao valor anterior", async () => {
    vi.mocked(api.setSetting).mockRejectedValueOnce({ code: "db", params: {} });
    renderShell();
    fireEvent.click(await screen.findByRole("radio", { name: "Detalhe" }));
    expect(await screen.findByText("Erro no banco de dados da biblioteca.")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Grade" })).toHaveAttribute("aria-checked", "true"),
    );
  });

  it("sem o Prisma instalado mostra o botão Conhecer o Prisma", async () => {
    prisma = { installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false };
    renderShell();
    fireEvent.click(await screen.findByRole("button", { name: "Conhecer o Prisma" }));
    await waitFor(() => expect(api.prismaLearnMore).toHaveBeenCalled());
  });

  it("mostra a importação em curso e a falha de uma fonte", async () => {
    renderShell();
    await screen.findByText("1/2");
    act(() =>
      updateActivity((s) => ({
        ...s,
        importing: ["gog"],
        importFailures: { epic: "io" },
      })),
    );
    expect(screen.getByText(/Importando de GOG/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Falha ao importar de Epic Games/ })).toBeInTheDocument();
  });

  it("mostra o progresso das conquistas e as falhas no fim", async () => {
    renderShell();
    await screen.findByText("1/2");
    act(() => updateActivity((s) => ({ ...s, achievements: { done: 12, total: 84 } })));
    expect(screen.getByText("12/84")).toBeInTheDocument();
    act(() => updateActivity((s) => ({ ...s, achievements: null, achievementsFailed: 2 })));
    expect(screen.queryByText("12/84")).toBeNull();
    expect(screen.getByText("Conquistas com falha: 2")).toBeInTheDocument();
  });

  it("launchTimedOut vira um aviso e é dispensado", async () => {
    renderShell();
    await screen.findByText("1/2");
    act(() => updateActivity((s) => ({ ...s, launchTimedOut: [1] })));
    expect(await screen.findByText("Hollow Tide demorou para abrir.")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText("Hollow Tide demorou para abrir.").closest('[role="status"]')).not.toBeNull(),
    );
  });

  it("botões de atualização, bug e Ko-fi no canto da barra de baixo", async () => {
    const checkSpy = vi.spyOn(updates, "checkNow").mockResolvedValue(null);
    onTestFinished(() => {
      checkSpy.mockRestore();
      updates.setPendingUpdate(null);
    });
    renderShell();
    await screen.findByText("1/2");
    fireEvent.click(screen.getByRole("button", { name: "Procurar atualizações" }));
    expect(await screen.findByText("Você já está na versão mais nova.")).toBeInTheDocument();
    expect(checkSpy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Apoiar no Ko-fi" }));
    expect(api.openExternal).toHaveBeenCalledWith("https://ko-fi.com/maliquem");
    fireEvent.click(screen.getByRole("button", { name: "Relatar um bug" }));
    expect(await screen.findByRole("dialog", { name: "Relatar um bug" })).toBeInTheDocument();
  });

  it("abrir e voltar da página do jogo na Grade preserva a origem da capa no Focus Zoom", async () => {
    for (const [k, v] of [["clientWidth", 1040], ["clientHeight", 800]] as const)
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("library-area")) {
        return { left: 0, top: 0, right: 1040, bottom: 800, width: 1040, height: 800, x: 0, y: 0, toJSON() {} } as DOMRect;
      }
      if (this.classList.contains("cover-art")) {
        return { left: 200, top: 300, right: 320, bottom: 480, width: 120, height: 180, x: 200, y: 300, toJSON() {} } as DOMRect;
      }
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
    });
    onTestFinished(() => {
      rectSpy.mockRestore();
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
    });

    const { container } = renderShell();
    const cards = await screen.findAllByTestId("cover-card");
    fireEvent.click(cards[0]);

    const pageLayer = await waitFor(() => {
      const layers = [...container.querySelectorAll<HTMLElement>(".library-area .view-swap")];
      const entering = layers.find((el) => el.querySelector('[data-testid="game-page"]'));
      expect(entering).toBeDefined();
      return entering!;
    });
    expect(pageLayer.style.transformOrigin).toBe("260px 390px");

    await waitFor(() => expect(container.querySelectorAll(".library-area .view-swap")).toHaveLength(1), { timeout: 2000 });

    fireEvent.keyDown(window, { key: "Escape" });

    const gridLayer = await waitFor(() => {
      const layers = [...container.querySelectorAll<HTMLElement>(".library-area .view-swap")];
      const entering = layers.find((el) => el.querySelector('[data-testid="cover-card"]'));
      expect(entering).toBeDefined();
      return entering!;
    });
    expect(gridLayer.style.transformOrigin).toBe("260px 390px");
    await waitFor(() => expect(screen.queryByTestId("game-page")).toBeNull(), { timeout: 2000 });
  });
});
