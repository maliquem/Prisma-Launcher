import type { GameSummary, SourceId } from "../data/types";

export type LibraryMode = "grid" | "detail";
export type SortKey = "name" | "last_played" | "playtime";
export type SortDir = "asc" | "desc";

export interface Sort {
  key: SortKey;
  dir: SortDir;
}

export interface Filters {
  /** Fontes marcadas (qualquer uma serve). Vazio = todas. */
  sources: SourceId[];
  /** Plataformas marcadas (qualquer uma serve). Vazio = todas. */
  platforms: string[];
  installed: boolean;
  favorites: boolean;
  /** Mostra só os jogos ocultos. */
  hidden: boolean;
  /** Gêneros dos metadados marcados (qualquer um serve). */
  genres: string[];
  /** Tags dela marcadas; `tagsMode` diz se basta uma ou se precisa de todas. */
  tags: string[];
  tagsMode: "any" | "all";
  /** O jogo precisa estar em alguma das coleções marcadas. */
  collections: number[];
  needsConfirm: boolean;
}

/** Estado da biblioteca (o modo e a visibilidade dos filtros ficam nas configurações). */
export interface LibraryState {
  search: string;
  sort: Sort;
  filters: Filters;
  selectedId: number | null;
  /** A página do jogo está aberta (na Grade, no lugar da grade). */
  pageOpen: boolean;
}

export const SOURCES: readonly SourceId[] = ["steam", "epic", "gog", "manual"];

export const DEFAULT_SORT: Sort = { key: "last_played", dir: "desc" };

/** As ordens oferecidas no chip Ordem. */
export const SORTS: Sort[] = [
  { key: "last_played", dir: "desc" },
  { key: "last_played", dir: "asc" },
  { key: "name", dir: "asc" },
  { key: "name", dir: "desc" },
  { key: "playtime", dir: "desc" },
  { key: "playtime", dir: "asc" },
];

/** Chave da ordem nos textos (`sort.<chave>`). */
export const sortValue = (s: Sort) => `${s.key}_${s.dir}`;

export function emptyFilters(): Filters {
  return {
    sources: [],
    platforms: [],
    installed: false,
    favorites: false,
    hidden: false,
    genres: [],
    tags: [],
    tagsMode: "all",
    collections: [],
    needsConfirm: false,
  };
}

export function initialLibraryState(): LibraryState {
  return {
    search: "",
    sort: { ...DEFAULT_SORT },
    filters: emptyFilters(),
    selectedId: null,
    pageOpen: false,
  };
}

export function activeFilterCount(f: Filters): number {
  return (
    f.sources.length +
    f.platforms.length +
    f.genres.length +
    f.tags.length +
    f.collections.length +
    [f.installed, f.favorites, f.hidden, f.needsConfirm].filter(Boolean).length
  );
}

/** Minúsculas e sem acento, para a busca. */
/** Itens do menu da barra superior: atalhos para estados da biblioteca, não telas. */
export type NavItem = "library" | "recent" | "favorites";

const RECENT_SORT: Sort = { key: "last_played", dir: "desc" };
const sameSort = (a: Sort, b: Sort) => a.key === b.key && a.dir === b.dir;

/** O item do menu derivado do estado. Se a ordem salva já é a de Recentes, os dois coincidem e vale Biblioteca. */
export function activeNav(state: LibraryState, savedSort: Sort): NavItem {
  const n = activeFilterCount(state.filters);
  if (n === 1 && state.filters.favorites && !state.search) return "favorites";
  if (n === 0 && sameSort(state.sort, RECENT_SORT) && !sameSort(savedSort, RECENT_SORT)) return "recent";
  return "library";
}

/** O estado que cada item do menu aplica. Favoritos mantém a ordem atual. */
export function navTarget(item: NavItem, savedSort: Sort, current: Sort): { filters: Filters; sort: Sort } {
  if (item === "favorites") return { filters: { ...emptyFilters(), favorites: true }, sort: current };
  return { filters: emptyFilters(), sort: { ...(item === "recent" ? RECENT_SORT : savedSort) } };
}

export function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

function compare(a: GameSummary, b: GameSummary, sort: Sort): number {
  const sign = sort.dir === "asc" ? 1 : -1;
  switch (sort.key) {
    case "name":
      return sign * normalize(a.name).localeCompare(normalize(b.name));
    case "playtime":
      return sign * (a.playtimeSecs - b.playtimeSecs);
    case "last_played": {
      // Nunca jogado vai sempre para o fim, em qualquer direção.
      if (a.lastPlayed === null && b.lastPlayed === null) return 0;
      if (a.lastPlayed === null) return 1;
      if (b.lastPlayed === null) return -1;
      return sign * (a.lastPlayed - b.lastPlayed);
    }
  }
}

function matches(g: GameSummary, q: string, f: Filters): boolean {
  if (f.hidden ? !g.hidden : g.hidden) return false;
  if (q && !normalize(g.name).includes(q)) return false;
  if (f.sources.length > 0 && !f.sources.includes(g.source)) return false;
  if (f.platforms.length > 0 && !f.platforms.some((p) => g.platforms.includes(p))) return false;
  if (f.installed && !g.installed) return false;
  if (f.favorites && !g.favorite) return false;
  if (f.needsConfirm && g.metadataState !== "needs_confirm") return false;
  if (f.genres.length > 0 && !f.genres.some((x) => g.genres.includes(x))) return false;
  const hasTag = (t: string) => g.tags.includes(t);
  if (f.tags.length > 0 && !(f.tagsMode === "any" ? f.tags.some(hasTag) : f.tags.every(hasTag))) {
    return false;
  }
  if (
    f.collections.length > 0 &&
    !f.collections.some((c) => g.collections.includes(c))
  ) {
    return false;
  }
  return true;
}

/** Aplica busca, filtros e ordem. Esconde `hidden`, a não ser com o filtro "ocultos". */
export function visibleGames(
  games: readonly GameSummary[],
  state: Pick<LibraryState, "search" | "sort" | "filters">,
): GameSummary[] {
  const q = normalize(state.search.trim());
  const out = games.filter((g) => matches(g, q, state.filters));
  // Empate: nome, para a ordem ficar estável entre atualizações.
  return out.sort(
    (a, b) =>
      compare(a, b, state.sort) ||
      normalize(a.name).localeCompare(normalize(b.name)),
  );
}

export interface FilterCounts {
  sources: Record<SourceId, number>;
  platforms: Record<string, number>;
  installed: number;
  favorites: number;
  hidden: number;
  needsConfirm: number;
  genres: Record<string, number>;
  tags: Record<string, number>;
  collections: Record<number, number>;
}

/** Contagem de cada linha do painel de filtros. Os jogos ocultos só entram em `hidden`. */
export function filterCounts(games: readonly GameSummary[]): FilterCounts {
  const c: FilterCounts = {
    sources: { steam: 0, epic: 0, gog: 0, manual: 0 },
    platforms: {},
    installed: 0,
    favorites: 0,
    hidden: 0,
    needsConfirm: 0,
    genres: {},
    tags: {},
    collections: {},
  };
  for (const g of games) {
    if (g.hidden) {
      c.hidden += 1;
      continue;
    }
    c.sources[g.source] += 1;
    for (const p of g.platforms) c.platforms[p] = (c.platforms[p] ?? 0) + 1;
    if (g.installed) c.installed += 1;
    if (g.favorite) c.favorites += 1;
    if (g.metadataState === "needs_confirm") c.needsConfirm += 1;
    for (const x of g.genres) c.genres[x] = (c.genres[x] ?? 0) + 1;
    for (const t of g.tags) c.tags[t] = (c.tags[t] ?? 0) + 1;
    for (const id of g.collections) {
      c.collections[id] = (c.collections[id] ?? 0) + 1;
    }
  }
  return c;
}

/** O jogo instalado com o `lastPlayed` mais recente, ou `null`. */
export function continueGame(
  games: readonly GameSummary[],
): GameSummary | null {
  let best: GameSummary | null = null;
  for (const g of games) {
    if (!g.installed || g.lastPlayed === null) continue;
    if (best === null || g.lastPlayed > (best.lastPlayed ?? 0)) best = g;
  }
  return best;
}
