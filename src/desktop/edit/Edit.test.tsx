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
  prismaStatus: vi.fn(async () => ({ installed: false, connected: false, appVersion: null, caps: [] })),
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
import EditDialog from "./EditDialog";
import { ART_PROVIDERS, TEXT_PROVIDERS } from "./launchSpec";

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
  return { ...d, coverThumb: null, iconThumb: null, genres: [], platforms: [], year: null, developer: null };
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

describe("EditDialog", () => {
  it("limpar o nome grava null, nunca texto vazio", async () => {
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    const name = await screen.findByLabelText("Nome");
    expect(name).toHaveFocus();
    fireEvent.change(name, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.setOverride).toHaveBeenCalledTimes(1);
    expect(api.setOverride).toHaveBeenCalledWith(1, "name", null);
  });

  it("desmarcar a sincronização com a Steam grava steam.sync=off; marcar de novo remove", async () => {
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    const box = await screen.findByRole("checkbox", { name: /Sincronizar tempo de jogo/ });
    expect(box).toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.setOverride).toHaveBeenCalledWith(1, "steam.sync", "off");
  });

  it("jogo com a sincronização desligada abre desmarcado; só jogos da Steam têm a opção", async () => {
    detail = makeDetail({ overrides: { "steam.sync": "off" } });
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    const box = await screen.findByRole("checkbox", { name: /Sincronizar tempo de jogo/ });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.setOverride).toHaveBeenCalledWith(1, "steam.sync", null));
  });

  it("nada muda, nada é gravado", async () => {
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    await screen.findByLabelText("Nome");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.setOverride).not.toHaveBeenCalled();
  });

  it("campo inválido treme e recebe aria-invalid", async () => {
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    await screen.findByLabelText("Nome");
    fireEvent.click(screen.getByRole("radio", { name: "Executável" }));
    fireEvent.change(screen.getByLabelText("Caminho do .exe"), { target: { value: "jogo.exe" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByText(/caminho completo/);
    const field = screen.getByLabelText("Caminho do .exe");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveClass("shake");
    // O React do jsdom escuta o nome com prefixo (o jsdom não tem AnimationEvent).
    fireEvent(field, new Event("webkitAnimationEnd", { bubbles: true }));
    expect(field).not.toHaveClass("shake");
  });

  it("comando inválido não chama o núcleo e mostra o erro no campo", async () => {
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    await screen.findByLabelText("Nome");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Outro nome" } });
    fireEvent.click(screen.getByRole("radio", { name: "Executável" }));
    fireEvent.change(screen.getByLabelText("Caminho do .exe"), { target: { value: "jogo.exe" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    const alert = await screen.findByText(/caminho completo/);
    expect(alert).toBeInTheDocument();
    expect(screen.getByLabelText("Caminho do .exe")).toHaveAttribute("aria-invalid", "true");
    expect(api.setOverride).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("comando válido grava o JSON do LaunchSpec", async () => {
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    await screen.findByLabelText("Nome");
    fireEvent.click(screen.getByRole("radio", { name: "Executável" }));
    fireEvent.change(screen.getByLabelText("Caminho do .exe"), { target: { value: "C:\\Jogos\\a.exe" } });
    fireEvent.change(screen.getByLabelText("Argumentos"), { target: { value: '-w "a b"' } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.setOverride).toHaveBeenCalledTimes(1));
    const [id, key, value] = vi.mocked(api.setOverride).mock.calls[0];
    expect([id, key]).toEqual([1, "launch"]);
    expect(JSON.parse(value as string)).toEqual({
      kind: "exe",
      path: "C:\\Jogos\\a.exe",
      args: ["-w", "a b"],
      workdir: null,
    });
  });

  it("usar o comando original remove o override uma única vez, sem regravar o antigo", async () => {
    const old = "C:\\Jogos\\velho.exe";
    const edited = JSON.stringify({ kind: "exe", path: old, args: [], workdir: null });
    detail = makeDetail({
      launch: { kind: "exe", path: old, args: [], workdir: null },
      overrides: { launch: edited },
    });
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "USAR O COMANDO ORIGINAL" }));
    expect(screen.getByTestId("launch-restore-note")).toBeInTheDocument();
    expect(screen.getByLabelText("Caminho do .exe")).toBeDisabled();
    expect(api.setOverride).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.setOverride).toHaveBeenCalledTimes(1);
    expect(api.setOverride).toHaveBeenCalledWith(1, "launch", null);
  });

  it("usar o nome original remove o override de nome uma única vez e mostra o importado", async () => {
    detail = makeDetail({ name: "Meu Halo", importedName: "Halo: MCC", overrides: { name: "Meu Halo" } });
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "USAR O NOME ORIGINAL" }));
    expect(screen.getByTestId("name-restore-note")).toHaveTextContent("Halo: MCC");
    expect(screen.getByLabelText("Nome")).toBeDisabled();
    expect(api.setOverride).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.setOverride).toHaveBeenCalledTimes(1);
    expect(api.setOverride).toHaveBeenCalledWith(1, "name", null);
  });

  it("desfazer o nome original volta a editar o nome", async () => {
    detail = makeDetail({ name: "Meu Halo", importedName: "Halo: MCC", overrides: { name: "Meu Halo" } });
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "USAR O NOME ORIGINAL" }));
    fireEvent.click(screen.getByRole("button", { name: "MANTER O NOME EDITADO" }));
    expect(screen.queryByTestId("name-restore-note")).toBeNull();
    expect(screen.getByLabelText("Nome")).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.setOverride).not.toHaveBeenCalled();
  });

  it("sem override de nome, o botão de nome original não aparece", async () => {
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    await screen.findByLabelText("Nome");
    expect(screen.queryByRole("button", { name: "USAR O NOME ORIGINAL" })).toBeNull();
  });

  it("sem override de comando, o botão não aparece", async () => {
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    await screen.findByLabelText("Nome");
    expect(screen.queryByRole("button", { name: "USAR O COMANDO ORIGINAL" })).toBeNull();
  });

  it("a preferência oferece só os provedores que o núcleo aceita", async () => {
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    const text = await screen.findByLabelText("Fonte do texto");
    const art = screen.getByLabelText("Fonte da arte");
    const values = (el: HTMLElement) =>
      within(el).getAllByRole("option").map((o) => (o as HTMLOptionElement).value);
    expect(values(text)).toEqual(["", ...TEXT_PROVIDERS]);
    expect(values(art)).toEqual(["", ...ART_PROVIDERS]);
    fireEvent.change(art, { target: { value: "steamgriddb" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.setOverride).toHaveBeenCalledWith(1, "pref.art", "steamgriddb"));
  });

  it("erro do núcleo aparece traduzido, sem a mensagem crua", async () => {
    vi.mocked(api.setOverride).mockRejectedValueOnce({ code: "invalid_argument", params: { message: "segredo interno" } });
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Nome"), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Valor inválido.")).toBeInTheDocument();
    expect(screen.queryByText(/segredo/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("tags e coleções valem na hora", async () => {
    wrap(<EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />);
    const tagInput = await screen.findByLabelText("Adicionar tag");
    fireEvent.change(tagInput, { target: { value: "indie" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    await waitFor(() => expect(api.tagGame).toHaveBeenCalledWith(1, "indie"));
    fireEvent.click(screen.getByRole("button", { name: "Remover a tag rpg" }));
    await waitFor(() => expect(api.untagGame).toHaveBeenCalledWith(1, "rpg"));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Favoritos de verão/ }));
    await waitFor(() => expect(api.addToCollection).toHaveBeenCalledWith(3, 1));
    fireEvent.change(screen.getByLabelText("Nova coleção"), { target: { value: "Noite" } });
    fireEvent.click(screen.getByRole("button", { name: "CRIAR" }));
    await waitFor(() => expect(api.createCollection).toHaveBeenCalledWith("Noite"));
    fireEvent.click(screen.getByRole("button", { name: "Apagar Favoritos de verão" }));
    expect(api.deleteCollection).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "CONFIRMAR" }));
    await waitFor(() => expect(api.deleteCollection).toHaveBeenCalledWith(3));
  });

  it("favorito, oculto e Esc", async () => {
    const onClose = vi.fn();
    wrap(<EditDialog id={1} onClose={onClose} onChooseMetadata={() => {}} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Favorito" }));
    await waitFor(() => expect(api.setFavorite).toHaveBeenCalledWith(1, true));
    fireEvent.click(screen.getByRole("checkbox", { name: "Oculto" }));
    await waitFor(() => expect(api.setHidden).toHaveBeenCalledWith(1, true));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("devolve o foco a quem abriu", async () => {
    function Host() {
      return (
        <button type="button" id="opener">
          abrir
        </button>
      );
    }
    const client = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <Host />
      </QueryClientProvider>,
    );
    const opener = document.getElementById("opener") as HTMLButtonElement;
    opener.focus();
    rerender(
      <QueryClientProvider client={client}>
        <Host />
        <EditDialog id={1} onClose={() => {}} onChooseMetadata={() => {}} />
      </QueryClientProvider>,
    );
    await screen.findByLabelText("Nome");
    rerender(
      <QueryClientProvider client={client}>
        <Host />
      </QueryClientProvider>,
    );
    expect(opener).toHaveFocus();
  });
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

  it("o jogo sai do filtro Precisa confirmar quando a escolha chega", async () => {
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
    fireEvent.click(within(panel).getByRole("option", { name: /^Precisa confirmar/ }));
    expect(within(panel).getByRole("option", { name: /^Precisa confirmar/ })).toHaveTextContent(/1/);
    fireEvent.click(await screen.findByTestId("choose-metadata"));
    const rows = await screen.findAllByTestId("candidate");
    fireEvent.click(within(rows[0]).getByRole("button", { name: /ESCOLHER/ }));
    await waitFor(() => expect(api.chooseCandidate).toHaveBeenCalledWith(1, "igdb", "11"));
    await waitFor(() => expect(screen.queryByTestId("candidates-dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByTestId("choose-metadata")).toBeNull());
    expect(within(panel).getByRole("option", { name: /^Precisa confirmar/ })).toHaveTextContent(/0/);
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
