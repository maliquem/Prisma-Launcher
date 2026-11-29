import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Candidate, Collection, GameDetail, GameSummary } from "../../data/types";
import { setLang } from "../../data/i18n";

const store = new Map<string, string>();
let detail: GameDetail;
let candidates: Candidate[];
let collections: Collection[];
let picked: { exe: string | null; folder: string | null; scan: string[] };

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
  getAchievements: vi.fn(async () => ({ total: 0, unlocked: 0, items: [] })),
  getCaptures: vi.fn(async () => []),
  prepareCaptures: vi.fn(async () => {}),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async (key: string, value: string) => {
    store.set(key, value);
  }),
  listCollections: vi.fn(async () => collections),
  listSmartLists: vi.fn(async () => []),
  listTags: vi.fn(async () => ["rpg", "indie"]),
  prismaStatus: vi.fn(async () => ({ installed: false, connected: false, appVersion: null, caps: [], protocolMismatch: false })),
  prismaLearnMore: vi.fn(async () => {}),
  setOverride: vi.fn(async () => {}),
  setFavorite: vi.fn(async () => {}),
  setHidden: vi.fn(async () => {}),
  tagGame: vi.fn(async () => {}),
  untagGame: vi.fn(async () => {}),
  createCollection: vi.fn(async () => 9),
  renameCollection: vi.fn(async () => {}),
  deleteCollection: vi.fn(async () => {}),
  addToCollection: vi.fn(async () => {}),
  removeFromCollection: vi.fn(async () => {}),
  metadataCandidates: vi.fn(async () => candidates),
  chooseCandidate: vi.fn(async () => {
    detail = { ...detail, metadataState: "done" };
  }),
  addManualGame: vi.fn(async () => 7),
  scanFolder: vi.fn(async () => picked.scan),
  pickExe: vi.fn(async () => picked.exe),
  pickFolder: vi.fn(async () => picked.folder),
}));

vi.mock("../../data/assets", () => ({
  assetUrl: (p: string | null | undefined) => (p ? `asset://${p}` : undefined),
}));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import { LibraryProvider } from "../LibraryContext";
import Shell from "../Shell";
import AddGameDialog from "./AddGameDialog";
import CandidatesDialog from "./CandidatesDialog";

function makeDetail(p: Partial<GameDetail> = {}): GameDetail {
  return {
    id: 1,
    source: "steam",
    sourceId: "1",
    name: "Hollow Tide",
    installDir: "",
    launch: { kind: "uri", uri: "steam://run/1" },
    installed: true,
    hidden: false,
    favorite: false,
    addedAt: 0,
    lastPlayed: null,
    metadataState: "done",
    playtimeSecs: 0,
    tags: ["rpg"],
    collections: [],
    text: {},
    art: {},
    palette: null,
    sessions: [],
    sessionCount: 0,
    overrides: {},
    importedName: "Hollow Tide",
    ...p,
  };
}

function summary(d: GameDetail): GameSummary {
  return { ...d, coverThumb: null, iconThumb: null, bannerThumb: null, genres: [], platforms: [], year: null, developer: null };
}

function wrap(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LibraryProvider>{ui}</LibraryProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  detail = makeDetail();
  collections = [{ id: 3, name: "Favoritos de verão", gameCount: 2 }];
  candidates = [
    { provider: "igdb", providerId: "11", name: "Hollow Tide", year: 2021, coverUrl: "https://images.igdb.com/a.jpg", confidence: 0.87 },
    { provider: "steam", providerId: "22", name: "Hollow Tide 2", year: null, coverUrl: null, confidence: 0.5 },
  ];
  picked = { exe: null, folder: null, scan: [] };
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockClear();
});

describe("CandidatesDialog", () => {
  it("lista candidatos com capa, ano e confiança; escolher chama o núcleo", async () => {
    detail = makeDetail({ metadataState: "needs_confirm" });
    const onClose = vi.fn();
    wrap(<CandidatesDialog id={1} onClose={onClose} />);
    const rows = await screen.findAllByTestId("candidate");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("2021")).toBeInTheDocument();
    expect(within(rows[0]).getByTestId("candidate-confidence")).toHaveTextContent("87%");
    expect(rows[0].querySelector("img")).toHaveAttribute("src", "https://images.igdb.com/a.jpg");
    expect(within(rows[1]).getByTestId("generated-cover")).toBeInTheDocument();
    fireEvent.click(within(rows[1]).getByRole("button", { name: /ESCOLHER/ }));
    await waitFor(() => expect(api.chooseCandidate).toHaveBeenCalledWith(1, "steam", "22"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("erro ao escolher fica no diálogo", async () => {
    vi.mocked(api.chooseCandidate).mockRejectedValueOnce({ code: "not_found", params: { id: 1 } });
    const onClose = vi.fn();
    wrap(<CandidatesDialog id={1} onClose={onClose} />);
    fireEvent.click((await screen.findAllByRole("button", { name: /ESCOLHER/ }))[0]);
    expect(await screen.findByText("Jogo não encontrado.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("o jogo sai do filtro Análise manual quando a escolha chega", async () => {
    detail = makeDetail({ metadataState: "needs_confirm" });
    store.set("ui.library_mode", "detail");
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Shell />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Detalhe" })).toHaveAttribute("aria-checked", "true"),
    );
    // Na página do jogo, o botão da linha de ação abre os candidatos.
    // A Grade sai animada (ViewSwap): espera o cabeçalho dela sumir.
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Estado/ })).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /^Estado/ }));
    const panel = await screen.findByRole("listbox", { name: "Estado" });
    fireEvent.click(within(panel).getByRole("option", { name: /^Análise manual/ }));
    expect(within(panel).getByRole("option", { name: /^Análise manual/ })).toHaveTextContent(/1/);
    fireEvent.click(await screen.findByTestId("more-button"));
    fireEvent.click(await screen.findByTestId("choose-metadata"));
    const rows = await screen.findAllByTestId("candidate");
    fireEvent.click(within(rows[0]).getByRole("button", { name: /ESCOLHER/ }));
    await waitFor(() => expect(api.chooseCandidate).toHaveBeenCalledWith(1, "igdb", "11"));
    await waitFor(() => expect(screen.queryByTestId("candidates-dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByTestId("more-button")).toBeNull());
    // O diálogo levou o foco, então o menu de filtros fechou: abre de novo para conferir a contagem.
    expect(screen.queryByRole("listbox", { name: "Estado" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Estado/ }));
    const again = await screen.findByRole("listbox", { name: "Estado" });
    expect(within(again).getByRole("option", { name: /^Análise manual/ })).toHaveTextContent(/0/);
  });
});

describe("AddGameDialog", () => {
  it("depois do .exe, a escolha de metadados abre para o jogo novo", async () => {
    picked.exe = "C:\Jogos\a.exe";
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Shell />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Adicionar jogo" }));
    fireEvent.click(await screen.findByRole("button", { name: "ESCOLHER EXECUTÁVEL" }));
    expect(await screen.findByTestId("candidates-dialog")).toBeInTheDocument();
    await waitFor(() => expect(api.metadataCandidates).toHaveBeenCalledWith(7));
    await waitFor(() => expect(screen.queryByTestId("add-dialog")).toBeNull());
  });

  it("escolher um .exe chama addManualGame", async () => {
    picked.exe = "C:\\Jogos\\a.exe";
    const onClose = vi.fn();
    const onAdded = vi.fn();
    wrap(<AddGameDialog onClose={onClose} onAdded={onAdded} />);
    fireEvent.change(await screen.findByLabelText("Nome (opcional)"), { target: { value: "  Meu jogo " } });
    fireEvent.click(screen.getByRole("button", { name: "ESCOLHER EXECUTÁVEL" }));
    await waitFor(() => expect(api.addManualGame).toHaveBeenCalledWith("C:\\Jogos\\a.exe", "Meu jogo"));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(7));
    expect(onClose).toHaveBeenCalled();
  });

  it("cancelar o seletor não adiciona nada", async () => {
    wrap(<AddGameDialog onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "ESCOLHER EXECUTÁVEL" }));
    await waitFor(() => expect(api.pickExe).toHaveBeenCalled());
    expect(api.addManualGame).not.toHaveBeenCalled();
  });

  it("varrer uma pasta lista com caixas desmarcadas; só os marcados entram", async () => {
    picked.folder = "C:\\Jogos";
    picked.scan = ["C:\\Jogos\\a\\a.exe", "C:\\Jogos\\b\\b.exe", "C:\\Jogos\\c\\c.exe"];
    const onClose = vi.fn();
    wrap(<AddGameDialog onClose={onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: "VARRER UMA PASTA" }));
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    for (const b of boxes) expect(b).not.toBeChecked();
    expect(screen.getByRole("button", { name: "ADICIONAR 0" })).toBeDisabled();
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[2]);
    fireEvent.click(screen.getByRole("button", { name: "ADICIONAR 2" }));
    await waitFor(() => expect(api.addManualGame).toHaveBeenCalledTimes(2));
    expect(api.addManualGame).toHaveBeenCalledWith("C:\\Jogos\\a\\a.exe", null);
    expect(api.addManualGame).toHaveBeenCalledWith("C:\\Jogos\\c\\c.exe", null);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("pasta sem executáveis avisa", async () => {
    picked.folder = "C:\\Vazia";
    wrap(<AddGameDialog onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "VARRER UMA PASTA" }));
    expect(await screen.findByText(/Nenhum executável/)).toBeInTheDocument();
  });

  it("o núcleo recusando o caminho mostra o erro traduzido", async () => {
    picked.exe = "C:\\x.exe";
    vi.mocked(api.addManualGame).mockRejectedValueOnce({ code: "invalid_argument", params: { message: "x" } });
    const onClose = vi.fn();
    wrap(<AddGameDialog onClose={onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: "ESCOLHER EXECUTÁVEL" }));
    expect(await screen.findByText("Valor inválido.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
