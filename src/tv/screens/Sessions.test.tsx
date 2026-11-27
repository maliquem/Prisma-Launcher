import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import type { GameSummary, SessionRow } from "../../data/types";

const game = (id: number, name: string) =>
  ({
    id,
    name,
    source: "steam",
    platforms: [],
    coverThumb: null,
    playtimeSecs: 7200,
    achievements: { unlocked: 0, total: 0 },
  }) as unknown as GameSummary;
const games = [game(1, "Alfa"), game(2, "Beta")];
const now = Math.floor(Date.now() / 1000);
const session = (id: number, gameId: number, ago: number, secs: number): SessionRow => ({
  id,
  gameId,
  startedAt: now - ago,
  endedAt: now - ago + secs,
  seconds: secs,
  afkSecs: 600,
  note: "",
  manual: false,
  afk: [[now - ago + 60, now - ago + 660]],
});
// Da mais nova à mais antiga, como o núcleo devolve.
const rows = [session(1, 1, 7200, 3600), session(2, 2, 40 * 86_400, 1800)];

vi.mock("../../data/api", () => ({
  sessionsList: vi.fn(async (_from: number, _to: number, id: number | null) =>
    rows.filter((r) => id === null || r.gameId === id),
  ),
  sessionEvents: vi.fn(async () => ({ captures: [], achievements: [] })),
  saveCsv: vi.fn(async () => "C:\\Documentos\\Prisma Launcher\\sessoes.csv"),
  getSetting: vi.fn(async () => null),
  getGame: vi.fn(async () => null),
}));
vi.mock("../../desktop/LibraryContext", () => ({
  useLibrary: () => ({ games, isLoading: false, openAchievements: () => {} }),
}));

import * as api from "../../data/api";
import { setLang } from "../../data/i18n";
import { ToastProvider } from "../../ui/Toast";
import { FocusProvider, useFocus, type FocusApi } from "../focus/Focus";
import { Sessions, SessionsTile } from "./Sessions";

let focus: FocusApi;
function Grab() {
  focus = useFocus();
  return null;
}
function mount(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <FocusProvider>
          <Grab />
          {node}
        </FocusProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
const press = (a: Parameters<FocusApi["act"]>[0]) => act(() => void focus.act(a));
const find = (sel: string) => document.querySelector<HTMLElement>(sel);
const on = (el: Element | null) => act(() => focus.setFocus(el as HTMLElement));
const pressed = () => find('.tv-seschip[aria-pressed="true"]')?.textContent;
const loaded = () => waitFor(() => expect(find(".tv-sesrow")).not.toBeNull());

beforeEach(() => {
  vi.clearAllMocks();
  setLang("pt-BR");
});

describe("Sessões (TV)", () => {
  test("Y troca o período mantendo o jogo em foco e X exporta em Documentos", async () => {
    mount(<Sessions />);
    await loaded();
    expect(focus.focused?.textContent).toContain("Todos os jogos");
    expect(pressed()).toBe("3 meses");
    press("filters");
    expect(pressed()).toBe("6 meses");
    expect(focus.focused?.textContent).toContain("Todos os jogos");
    // Da lista, o foco vai à pílula do período novo.
    on(find(".tv-sesrow"));
    expect(screen.getByText("Ver sessão")).toBeInTheDocument();
    press("filters");
    expect(focus.focused?.textContent).toBe("1 ano");
    press("details");
    await waitFor(() => expect(api.saveCsv).toHaveBeenCalled());
    const [name, csv, path] = vi.mocked(api.saveCsv).mock.calls[0];
    expect(name).toMatch(/^sessoes-.*\.csv$/);
    expect(csv).toContain("Alfa");
    expect(path ?? null).toBeNull();
    expect(await screen.findByText(/Sessões exportadas: C:/)).toBeInTheDocument();
  });

  test("Y leva o foco à pílula quando o jogo em foco sai da coluna", async () => {
    mount(<Sessions />);
    await loaded();
    // Beta jogou há 40 dias: continua em 6 meses e some em Semana.
    on(find('[data-game="2"]'));
    press("filters");
    expect(focus.focused?.dataset.game).toBe("2");
    for (let i = 0; i < 3; i++) press("filters");
    expect(pressed()).toBe("Semana");
    expect(focus.focused?.dataset.p).toBe("week");
  });

  test("A escolhe o jogo; período vazio oferece Ver tudo e tira o X", async () => {
    mount(<Sessions />);
    await loaded();
    for (let i = 0; i < 3; i++) press("filters");
    expect(pressed()).toBe("Tudo");
    on(find('[data-game="2"]'));
    press("confirm");
    expect(screen.getByRole("heading", { name: "Beta" })).toBeInTheDocument();
    press("filters");
    expect(pressed()).toBe("Semana");
    expect(screen.getByText("Nenhuma sessão neste período.")).toBeInTheDocument();
    expect(screen.queryByText("Exportar CSV")).toBeNull();
    // Escolhido, o jogo continua na coluna e com o foco.
    expect(focus.focused?.textContent).toContain("Beta");
    press("details");
    expect(api.saveCsv).not.toHaveBeenCalled();
    on(find(".tv-sesnone [data-f]"));
    press("confirm");
    expect(pressed()).toBe("Tudo");
    expect(document.querySelectorAll(".tv-sesrow")).toHaveLength(1);
  });

  test("A abre a sessão e B volta à linha; aberta da página do jogo, o B sai", async () => {
    const onBack = vi.fn();
    mount(<Sessions startGame={1} onBack={onBack} />);
    await loaded();
    await waitFor(() => expect(focus.focused?.dataset.game).toBe("1"));
    on(find(".tv-sesrow"));
    press("confirm");
    expect(find(".tv-sesdetail")).not.toBeNull();
    // As ações da tela de baixo não passam.
    press("details");
    expect(api.saveCsv).not.toHaveBeenCalled();
    press("back");
    expect(find(".tv-sesdetail")).toBeNull();
    await waitFor(() => expect(focus.focused).toBe(find(".tv-sesrow")));
    expect(onBack).not.toHaveBeenCalled();
    press("back");
    expect(onBack).toHaveBeenCalled();
  });

  test("Personalizado abre a gaveta, muda a data de dia em dia e o Y sai dele", async () => {
    mount(<Sessions />);
    await loaded();
    on(find('[data-p="custom"]'));
    press("confirm");
    const to = () => document.querySelectorAll<HTMLElement>(".tv-drawer .tv-dbody [data-f]")[1];
    const before = to().textContent;
    expect(before).toMatch(/\d{2} \p{L}{3} \d{4}/u);
    on(to());
    press("left");
    expect(to().textContent).not.toBe(before);
    press("right");
    expect(to().textContent).toBe(before);
    press("back");
    expect(find(".tv-drawer")).toBeNull();
    await waitFor(() => expect(focus.focused?.dataset.p).toBe("custom"));
    press("filters");
    expect(pressed()).toBe("Semana");
  });

  test("Retrospectiva abre pela coluna e B volta a ela", async () => {
    mount(<Sessions />);
    await loaded();
    on(find(".tv-sesreview"));
    press("confirm");
    expect(await screen.findByTestId("tv-year-review")).toHaveTextContent("Alfa");
    press("back");
    expect(screen.queryByTestId("tv-year-review")).toBeNull();
    await waitFor(() => expect(focus.focused).toBe(find(".tv-sesreview")));
  });

  test("bloco da página do jogo: quantas sessões e A abre", async () => {
    const onPress = vi.fn();
    mount(<SessionsTile gameId={1} playtimeSecs={7200} onPress={onPress} />);
    expect(await screen.findByText(/1 sessão · A para ver/)).toBeInTheDocument();
    on(find(".tv-sestile"));
    press("confirm");
    expect(onPress).toHaveBeenCalled();
  });
});
