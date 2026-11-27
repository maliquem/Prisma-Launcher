import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { GameSummary, SessionRow } from "../../data/types";
import { setLang } from "../../data/i18n";

const store = new Map<string, string>();
let rows: SessionRow[] = [];
let games: GameSummary[] = [];

vi.mock("../../data/api", () => ({
  listGames: vi.fn(async () => games),
  getGame: vi.fn(async () => ({ palette: null })),
  listSmartLists: vi.fn(async () => []),
  getSetting: vi.fn(async (key: string) => store.get(key) ?? null),
  setSetting: vi.fn(async () => {}),
  hltbStatus: vi.fn(async () => ({ enabled: false, user: null, queued: 0, state: "ok" })),
  hltbGame: vi.fn(async () => null),
  sessionsList: vi.fn(async () => rows),
  sessionEvents: vi.fn(async () => ({ captures: [], achievements: [] })),
  sessionAdd: vi.fn(async () => 9),
  sessionEdit: vi.fn(async () => {}),
  sessionDelete: vi.fn(async () => {}),
  pickCsvPath: vi.fn(async () => "C:\\x\\s.csv"),
  saveCsv: vi.fn(async (_n: string, _c: string, path: string) => path),
  revealFile: vi.fn(async () => {}),
}));
vi.mock("../../data/assets", () => ({ assetUrl: () => undefined }));

import * as api from "../../data/api";
import { ToastProvider } from "../../ui/Toast";
import { LibraryProvider } from "../LibraryContext";
import SessionsSettings from "../settings/SessionsSettings";
import SessionEditDialog from "./SessionEditDialog";
import SessionsPage from "./SessionsPage";

const now = Math.floor(Date.now() / 1000);
// Um começo "quebrado" (com segundos), três horas atrás.
const start = Math.floor((now - 3 * 3600) / 60) * 60 + 37;

const row = (p: Partial<SessionRow> = {}): SessionRow => ({
  id: 5,
  gameId: 1,
  startedAt: start,
  endedAt: start + 3600,
  seconds: 3600,
  afkSecs: 0,
  note: null,
  manual: false,
  afk: [],
  ...p,
});

const game = (id: number, name: string) =>
  ({ id, name, source: "steam", platforms: ["PC"], iconThumb: null, coverThumb: null, playtimeSecs: 3600,
    genres: [], tags: [], collections: [], stores: [], installed: true, hidden: false, favorite: false, addedAt: 0, lastPlayed: null }) as unknown as GameSummary;

function show(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LibraryProvider>{node}</LibraryProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  setLang("pt-BR");
  store.clear();
  rows = [row()];
  games = [game(1, "Hollow Tide"), game(2, "Celeste")];
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("SessionEditDialog", () => {
  it("salvar só a nota mantém o início e o fim exatos", async () => {
    show(<SessionEditDialog gameId={1} gameName="Hollow Tide" session={rows[0]} onClose={() => {}} />);
    type("Nota (opcional)", "  chefe final ");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.sessionEdit).toHaveBeenCalledWith(5, start, start + 3600, "chefe final"));
  });

  it("fim antes do início dá erro; no dia seguinte, grava", async () => {
    show(<SessionEditDialog gameId={1} gameName="Hollow Tide" onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar sessão" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Preencha a data, o início e o fim.");
    type("Data", "2026-03-10");
    type("Início", "23:00");
    type("Fim", "01:00");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar sessão" }));
    expect(screen.getByRole("alert")).toHaveTextContent("O fim vem antes do início.");
    expect(api.sessionAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Termina no dia seguinte" }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar sessão" }));
    const from = new Date(2026, 2, 10, 23).getTime() / 1000;
    await waitFor(() => expect(api.sessionAdd).toHaveBeenCalledWith(1, from, from + 7200, null));
  });

  it("o erro do núcleo aparece embaixo do campo", async () => {
    vi.mocked(api.sessionEdit).mockRejectedValueOnce({ code: "session_overlap", params: {} });
    show(<SessionEditDialog gameId={1} gameName="Hollow Tide" session={rows[0]} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("passa por cima de outra sessão");
  });

  it("apagar pergunta antes", async () => {
    const onClose = vi.fn();
    show(<SessionEditDialog gameId={1} gameName="Hollow Tide" session={rows[0]} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));
    const ask = await screen.findByRole("dialog", { name: "Apagar sessão?" });
    expect(api.sessionDelete).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(api.sessionDelete).toHaveBeenCalledWith(5));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe("SessionsPage", () => {
  it("mostra todos os jogos, escolhe um e exporta o CSV dele", async () => {
    show(<SessionsPage />);
    expect(await screen.findByText("1 jogo no período")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Celeste/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Hollow Tide.*1 h/ }));
    expect(screen.getByRole("button", { name: "Adicionar sessão" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV…" }));
    expect(await screen.findByText("Sessões exportadas: C:\\x\\s.csv")).toBeInTheDocument();
    expect(vi.mocked(api.saveCsv).mock.calls[0][1]).toContain("Hollow Tide;PC;");
    fireEvent.click(screen.getByRole("button", { name: "Abrir pasta" }));
    expect(api.revealFile).toHaveBeenCalledWith("C:\\x\\s.csv");
  });

  it("a busca acha jogo sem sessão; período vazio oferece ver tudo", async () => {
    rows = [row({ startedAt: now - 200 * 86400, endedAt: now - 200 * 86400 + 3600 })];
    show(<SessionsPage initialId={1} />);
    expect(await screen.findByText("Nenhuma sessão neste período.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver tudo" }));
    expect(await screen.findByRole("grid", { name: "Sessões" })).toBeInTheDocument();
    type("Buscar jogo", "cele");
    expect(screen.getByRole("button", { name: /Celeste/ })).toBeInTheDocument();
  });

  it("a retrospectiva abre e volta", async () => {
    show(<SessionsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Retrospectiva/ }));
    expect(screen.getByTestId("year-review")).toHaveTextContent("1 hora");
    expect(screen.getByRole("button", { name: "Sessões" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Sessões" }), { key: "Escape" });
    expect(screen.queryByTestId("year-review")).toBeNull();
    expect(screen.getByRole("button", { name: /Retrospectiva/ })).toHaveFocus();
  });
});

describe("a sessão escolhida", () => {
  it("sem clique é a mais recente, mesmo com AFK numa antiga", async () => {
    rows = [row(), row({ id: 4, startedAt: start - 7200, endedAt: start - 3600, afkSecs: 600 })];
    show(<SessionsPage />);
    const table = await screen.findByRole("grid", { name: "Sessões" });
    expect(within(table).getAllByRole("row")[1]).toHaveAttribute("aria-selected", "true");
  });
});

describe("SessionsSettings", () => {
  it("com o AFK desligado, as três opções dele apagam", async () => {
    store.set("sessions.afk", "off");
    show(<SessionsSettings />);
    await waitFor(() =>
      expect(screen.getByRole("checkbox", { name: /Detectar quando você fica ausente/ })).not.toBeChecked(),
    );
    expect(screen.getByRole("checkbox", { name: /jogo fora da frente/ })).toBeDisabled();
    for (const name of ["Considerar ausente depois de", "Tempo ausente"]) {
      expect(screen.getByRole("radiogroup", { name }).closest("[inert]")).not.toBeNull();
    }
  });

  it("exportar tudo pede todas as sessões", async () => {
    show(<SessionsSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Exportar CSV…" }));
    await waitFor(() => expect(api.saveCsv).toHaveBeenCalled());
    expect(api.sessionsList).toHaveBeenCalledWith(0, 4_102_444_800, null);
  });
});
