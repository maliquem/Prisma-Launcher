import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useGame, useGames, useSetting, useSmartLists } from "../data/queries";
import { COLOR_CHROME_KEY, COLOR_MODE_KEY } from "../data/theme";
import { useSave } from "./settings/useSave";
import type { GameSummary, SmartList } from "../data/types";
import type { EditOpen } from "./edit/game/GameEditDialog";
import {
  emptyFilters,
  filterCounts,
  initialLibraryState,
  parseSort,
  recentlyPlayed,
  rulesToFilters,
  visibleGames,
  type FilterCounts,
  type Filters,
  type LibraryMode,
  type LibraryState,
  type Rules,
  type Sort,
} from "./library";

export const MODE_KEY = "ui.library_mode";
/** Ids (JSON) das listas inteligentes marcadas no dropdown Listas. */
export const LISTS_KEY = "ui.library_lists";

function parseJson<T>(s: string, fallback: T): T {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

/** Filtros que são só uma chave ligada ou desligada. */
export type FlagFilter = "installed" | "favorites" | "hidden" | "needsConfirm";

export interface LibraryApi {
  games: GameSummary[];
  isLoading: boolean;
  /** A lista de jogos não carregou (null quando carregou). */
  loadError: unknown;
  retryLoad: () => void;
  /** Jogos depois da busca, dos filtros e da ordem. */
  visible: GameSummary[];
  counts: FilterCounts;
  /** Os últimos jogos jogados, que giram no destaque da Grade. */
  continueGames: GameSummary[];
  selectedGame: GameSummary | null;
  state: LibraryState;

  mode: LibraryMode;
  setMode: (m: LibraryMode) => void;

  setSearch: (s: string) => void;
  setSort: (s: Sort) => void;
  toggleFlag: (f: FlagFilter) => void;
  clearFilters: () => void;
  /** Muda os filtros a partir dos atuais (menu de filtros). */
  patchFilters: (f: (x: Filters) => Filters) => void;

  /** Listas inteligentes e as marcadas (somadas) no que a Biblioteca mostra. */
  lists: SmartList[];
  marked: SmartList[];
  toggleList: (id: number) => void;
  /** Abre a Busca avançada; com uma lista, com as regras e a ordem dela para editar. */
  openAdvanced: (list?: SmartList) => void;
  /** Fecha a Busca avançada; `markId` marca a lista recém-salva. */
  closeAdvanced: (markId?: number) => void;

  select: (id: number | null) => void;
  openPage: (id: number) => void;
  closePage: () => void;

  /** A busca da barra superior; a tecla `/` a foca. */
  searchRef: RefObject<HTMLInputElement | null>;
  /** Pontos de entrada das Tasks 9 e 10. Sem tela por enquanto. */
  openSettings: () => void;
  /** Abre a aba Conquistas já no jogo `id`; com `apiName`, rola até aquela conquista. */
  openAchievements: (id: number, apiName?: string) => void;
  /** Abre a aba Sessões já no jogo `id`. */
  openSessions: (id: number) => void;
  /** Abre a aba Saves já no jogo `id` (ou o diálogo de ligar, se o backup dele está desligado). */
  openSaves: (id: number) => void;
  addGame: () => void;
  /** Ponto de entrada da Task 9 (diálogo de edição do jogo). */
  editGame: (id: number, open?: EditOpen) => void;
  /** Abre a escolha de metadados (candidatos) do jogo. */
  chooseMetadata: (id: number) => void;
  /** Abre a Análise manual com estes jogos, um de cada vez. */
  reviewMetadata: (games: GameSummary[]) => void;
}

const LibraryContext = createContext<LibraryApi | null>(null);

/** Jogo cuja cor as barras usam: no Detalhe, o selecionado; na Grade, o da página aberta. */
export function useChromeGame(): GameSummary | null {
  const lib = useLibrary();
  return lib.mode === "detail" || lib.state.pageOpen ? lib.selectedGame : null;
}

/** Paleta das barras: a do jogo de `useChromeGame` com "cor do jogo" e a opção ligadas; senão `null`. */
export function useChromePalette(): readonly string[] | null | undefined {
  const game = useChromeGame();
  const mode = useSetting(COLOR_MODE_KEY, "mine").value;
  const chrome = useSetting(COLOR_CHROME_KEY, "false").value;
  const on = mode === "game" && chrome === "true";
  // Mesma consulta da página; mantém a paleta anterior até a nova chegar.
  const palette = useGame(on && game ? game.id : null, { keepPrevious: true }).data?.palette;
  return on && game ? palette : null;
}

export function useLibrary(): LibraryApi {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error("useLibrary fora do LibraryProvider");
  return ctx;
}

const noop = () => {};

export function LibraryProvider({
  children,
  onOpenSettings = noop,
  onOpenAchievements = noop,
  onOpenSessions = noop,
  onOpenSaves = noop,
  onAddGame = noop,
  onEditGame = noop,
  onChooseMetadata = noop,
  onReviewMetadata = noop,
}: {
  children: ReactNode;
  onOpenSettings?: () => void;
  onOpenAchievements?: (id: number, apiName?: string) => void;
  onOpenSessions?: (id: number) => void;
  onOpenSaves?: (id: number) => void;
  onAddGame?: () => void;
  onEditGame?: (id: number, open?: EditOpen) => void;
  onChooseMetadata?: (id: number) => void;
  onReviewMetadata?: (games: GameSummary[]) => void;
}) {
  const gamesQuery = useGames();
  const modeSetting = useSetting(MODE_KEY, "grid");
  const save = useSave();

  const [state, setState] = useState<LibraryState>(initialLibraryState);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const games = useMemo(() => gamesQuery.data ?? [], [gamesQuery.data]);
  const listsQuery = useSmartLists();
  const lists = useMemo(() => listsQuery.data ?? [], [listsQuery.data]);
  const markedSetting = useSetting(LISTS_KEY, "[]");
  const marked = useMemo(() => {
    const ids = parseJson<number[]>(markedSetting.value, []);
    return lists.filter((l) => ids.includes(l.id));
  }, [lists, markedSetting.value]);
  const markedRules = useMemo(
    () => marked.map((l) => parseJson<Rules | null>(l.rules, null)).filter((r): r is Rules => r !== null),
    [marked],
  );
  const mode: LibraryMode = modeSetting.value === "detail" ? "detail" : "grid";

  // Na Busca avançada a busca é sobre a biblioteca toda, sem as listas marcadas.
  // A busca adiada: a caixa responde na hora e a grade alcança quando der.
  const search = useDeferredValue(state.search);
  const { sort, filters, advanced } = state;
  const visible = useMemo(
    () => visibleGames(games, { search, sort, filters }, advanced ? [] : markedRules),
    [games, search, sort, filters, advanced, markedRules],
  );
  const counts = useMemo(() => filterCounts(games), [games]);
  const cont = useMemo(() => recentlyPlayed(games), [games]);
  const selectedGame = useMemo(
    () => games.find((g) => g.id === state.selectedId) ?? null,
    [games, state.selectedId],
  );

  const patchFilters = useCallback(
    (f: (x: Filters) => Filters) =>
      setState((s) => ({ ...s, filters: f(s.filters) })),
    [],
  );

  const setMode = useCallback(
    (m: LibraryMode) => {
      save(MODE_KEY, m, mode);
    },
    [save, mode],
  );

  const setMarked = useCallback(
    (ids: number[]) => save(LISTS_KEY, JSON.stringify(ids), markedSetting.value),
    [save, markedSetting.value],
  );
  const toggleList = useCallback(
    (id: number) => {
      const ids = marked.map((l) => l.id);
      const on = !ids.includes(id);
      setMarked(on ? [...ids, id] : ids.filter((x) => x !== id));
      const list = lists.find((l) => l.id === id);
      if (on && list) setState((s) => ({ ...s, sort: parseSort(list.sort) }));
    },
    [marked, lists, setMarked],
  );
  const openAdvanced = useCallback((list?: SmartList) => {
    setState((s) => {
      const base = { ...s, advanced: true, pageOpen: false, editingList: list?.id ?? null };
      if (!list) return base;
      const r = rulesToFilters(parseJson<Rules>(list.rules, { v: 1 }));
      return { ...base, ...r, sort: parseSort(list.sort) };
    });
  }, []);
  const closeAdvanced = useCallback(
    (markId?: number) => {
      // Ao sair de uma lista (editada ou recém-salva), as regras dela não ficam nos filtros rápidos.
      setState((s) =>
        s.editingList === null && markId === undefined
          ? { ...s, advanced: false }
          : { ...s, advanced: false, editingList: null, search: "", filters: emptyFilters() },
      );
      const ids = marked.map((l) => l.id);
      if (markId !== undefined && !ids.includes(markId)) setMarked([...ids, markId]);
    },
    [marked, setMarked],
  );

  /** Identidade estável: a página do jogo a usa em efeitos. */
  const closePage = useCallback(() => setState((s) => ({ ...s, pageOpen: false })), []);

  const api = useMemo<LibraryApi>(
    () => ({
      games,
      isLoading: gamesQuery.isPending,
      loadError: gamesQuery.isError ? gamesQuery.error : null,
      retryLoad: () => void gamesQuery.refetch(),
      visible,
      counts,
      continueGames: cont,
      selectedGame,
      state,
      mode,
      setMode,
      setSearch: (search) => setState((s) => ({ ...s, search })),
      setSort: (sort) => setState((s) => ({ ...s, sort })),
      toggleFlag: (flag) => patchFilters((f) => ({ ...f, [flag]: !f[flag] })),
      clearFilters: () => patchFilters(emptyFilters),
      patchFilters,
      lists,
      marked,
      toggleList,
      openAdvanced,
      closeAdvanced,
      select: (selectedId) => setState((s) => ({ ...s, selectedId })),
      openPage: (id) =>
        setState((s) => ({ ...s, selectedId: id, pageOpen: true })),
      closePage,
      searchRef,
      openSettings: onOpenSettings,
      openAchievements: onOpenAchievements,
      openSessions: onOpenSessions,
      openSaves: onOpenSaves,
      addGame: onAddGame,
      editGame: onEditGame,
      chooseMetadata: onChooseMetadata,
      reviewMetadata: onReviewMetadata,
    }),
    [
      games,
      gamesQuery.isPending,
      gamesQuery.isError,
      gamesQuery.error,
      gamesQuery.refetch,
      visible,
      counts,
      cont,
      selectedGame,
      state,
      mode,
      setMode,
      closePage,
      patchFilters,
      lists,
      marked,
      toggleList,
      openAdvanced,
      closeAdvanced,
      onOpenSettings,
      onOpenAchievements,
      onOpenSessions,
      onOpenSaves,
      onAddGame,
      onEditGame,
      onChooseMetadata,
      onReviewMetadata,
    ],

  );

  return (
    <LibraryContext.Provider value={api}>{children}</LibraryContext.Provider>
  );
}
