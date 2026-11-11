import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { errorText } from "../data/errors";
import { keys } from "../data/keys";
import { useGames, useSetSetting, useSetting } from "../data/queries";
import { useToast } from "../ui/Toast";
import type { GameSummary, SourceId } from "../data/types";
import {
  continueGame,
  emptyFilters,
  filterCounts,
  initialLibraryState,
  visibleGames,
  type FilterCounts,
  type Filters,
  type LibraryMode,
  type LibraryState,
  type Sort,
} from "./library";

export const MODE_KEY = "ui.library_mode";
export const FILTERS_VISIBLE_KEY = "ui.filters_visible";

/** Filtros que são só uma chave ligada ou desligada. */
export type FlagFilter = "installed" | "favorites" | "hidden" | "needsConfirm";

export interface LibraryApi {
  games: GameSummary[];
  isLoading: boolean;
  /** Jogos depois da busca, dos filtros e da ordem. */
  visible: GameSummary[];
  counts: FilterCounts;
  continueGame: GameSummary | null;
  selectedGame: GameSummary | null;
  state: LibraryState;

  mode: LibraryMode;
  setMode: (m: LibraryMode) => void;
  /** Na Grade, a coluna de filtros (gravada); no Detalhe, o painel suspenso (só na sessão). */
  filtersOpen: boolean;
  toggleFilters: () => void;
  closeFilters: () => void;

  setSearch: (s: string) => void;
  setSort: (s: Sort) => void;
  toggleSource: (s: SourceId) => void;
  toggleFlag: (f: FlagFilter) => void;
  toggleTag: (tag: string) => void;
  toggleCollection: (id: number) => void;
  clearFilters: () => void;

  select: (id: number | null) => void;
  openPage: (id: number) => void;
  closePage: () => void;

  /** A busca da barra superior; a tecla `/` a foca. */
  searchRef: RefObject<HTMLInputElement | null>;
  /** Pontos de entrada das Tasks 9 e 10. Sem tela por enquanto. */
  openSettings: () => void;
  addGame: () => void;
  /** Ponto de entrada da Task 9 (diálogo de edição do jogo). */
  editGame: (id: number) => void;
  /** Abre a escolha de metadados (candidatos) do jogo. */
  chooseMetadata: (id: number) => void;
}

const LibraryContext = createContext<LibraryApi | null>(null);

export function useLibrary(): LibraryApi {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error("useLibrary fora do LibraryProvider");
  return ctx;
}

function toggle<T>(xs: readonly T[], x: T): T[] {
  return xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x];
}

const noop = () => {};

export function LibraryProvider({
  children,
  onOpenSettings = noop,
  onAddGame = noop,
  onEditGame = noop,
  onChooseMetadata = noop,
}: {
  children: ReactNode;
  onOpenSettings?: () => void;
  onAddGame?: () => void;
  onEditGame?: (id: number) => void;
  onChooseMetadata?: (id: number) => void;
}) {
  const gamesQuery = useGames();
  const modeSetting = useSetting(MODE_KEY, "grid");
  const filtersSetting = useSetting(FILTERS_VISIBLE_KEY, "true");
  const { mutate: saveSetting } = useSetSetting();
  const qc = useQueryClient();
  const toast = useToast();

  const [state, setState] = useState<LibraryState>(initialLibraryState);
  const [popover, setPopover] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const games = useMemo(() => gamesQuery.data ?? [], [gamesQuery.data]);
  const mode: LibraryMode = modeSetting.value === "detail" ? "detail" : "grid";
  const gridFiltersVisible = filtersSetting.value !== "false";

  const visible = useMemo(() => visibleGames(games, state), [games, state]);
  const counts = useMemo(() => filterCounts(games), [games]);
  const cont = useMemo(() => continueGame(games), [games]);
  const selectedGame = useMemo(
    () => games.find((g) => g.id === state.selectedId) ?? null,
    [games, state.selectedId],
  );

  const patchFilters = useCallback(
    (f: (x: Filters) => Filters) =>
      setState((s) => ({ ...s, filters: f(s.filters) })),
    [],
  );

  /** Grava na hora na cache (atualização otimista); se falhar, volta o valor e avisa. */
  const save = useCallback(
    (key: string, value: string, previous: string) => {
      qc.setQueryData(keys.setting(key), value);
      saveSetting(
        { key, value },
        {
          onError: (e) => {
            qc.setQueryData(keys.setting(key), previous);
            toast.show(errorText(e), { tone: "error" });
          },
        },
      );
    },
    [qc, saveSetting, toast],
  );

  const setMode = useCallback(
    (m: LibraryMode) => {
      setPopover(false);
      save(MODE_KEY, m, mode);
    },
    [save, mode],
  );

  const toggleFilters = useCallback(() => {
    if (mode === "grid") {
      save(
        FILTERS_VISIBLE_KEY,
        gridFiltersVisible ? "false" : "true",
        gridFiltersVisible ? "true" : "false",
      );
    } else {
      setPopover((p) => !p);
    }
  }, [mode, gridFiltersVisible, save]);

  const closeFilters = useCallback(() => setPopover(false), []);
  /** Identidade estável: a página do jogo a usa em efeitos. */
  const closePage = useCallback(() => setState((s) => ({ ...s, pageOpen: false })), []);

  const api = useMemo<LibraryApi>(
    () => ({
      games,
      isLoading: gamesQuery.isPending,
      visible,
      counts,
      continueGame: cont,
      selectedGame,
      state,
      mode,
      setMode,
      filtersOpen: mode === "grid" ? gridFiltersVisible : popover,
      toggleFilters,
      closeFilters,
      setSearch: (search) => setState((s) => ({ ...s, search })),
      setSort: (sort) => setState((s) => ({ ...s, sort })),
      toggleSource: (src) =>
        patchFilters((f) => ({ ...f, sources: toggle(f.sources, src) })),
      toggleFlag: (flag) => patchFilters((f) => ({ ...f, [flag]: !f[flag] })),
      toggleTag: (tag) =>
        patchFilters((f) => ({ ...f, tags: toggle(f.tags, tag) })),
      toggleCollection: (id) =>
        patchFilters((f) => ({ ...f, collections: toggle(f.collections, id) })),
      clearFilters: () => patchFilters(emptyFilters),
      select: (selectedId) => setState((s) => ({ ...s, selectedId })),
      openPage: (id) =>
        setState((s) => ({ ...s, selectedId: id, pageOpen: true })),
      closePage,
      searchRef,
      openSettings: onOpenSettings,
      addGame: onAddGame,
      editGame: onEditGame,
      chooseMetadata: onChooseMetadata,
    }),
    [
      games,
      gamesQuery.isPending,
      visible,
      counts,
      cont,
      selectedGame,
      state,
      mode,
      setMode,
      gridFiltersVisible,
      popover,
      toggleFilters,
      closeFilters,
      closePage,
      patchFilters,
      onOpenSettings,
      onAddGame,
      onEditGame,
      onChooseMetadata,
    ],
  );

  return (
    <LibraryContext.Provider value={api}>{children}</LibraryContext.Provider>
  );
}
