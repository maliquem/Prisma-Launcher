import type { GameSummary, SourceId } from "../data/types";

export type LibraryMode = "grid" | "detail";
export type SortKey = "name" | "last_played" | "playtime" | "added";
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
  /** Só os jogos com tempo jogado. */
  played: boolean;
  /** Inclui os ocultos junto dos outros (`hidden` mostra só eles). */
  showHidden: boolean;
  /** Faixas em horas e em ano; `null` na ponta = sem limite. */
  playtime: Range;
  year: Range;
  playedWithinDays: number | null;
}

export type Range = [number | null, number | null];
/** Análise manual (o filtro `needsConfirm`): a fila ficou em dúvida, não achou nada ou nem buscou (jogo novo com
 * "Baixar metadados ao adicionar jogos" desligado). */
export const inReview = (g: Pick<GameSummary, "metadataState">) =>
  g.metadataState === "needs_confirm" || g.metadataState === "none";

export type StateFlag = "installed" | "favorites" | "needsConfirm" | "played";

/** Regras de uma lista inteligente (formato `v: 1`, validado no núcleo). */
export interface Rules {
  v: 1;
  text?: string;
  groups?: {
    platform?: { any: string[] };
    genre?: { any: string[] };
    tag?: { all: string[] } | { any: string[] };
    source?: { any: SourceId[] };
    collection?: { any: number[] };
    state?: { all: StateFlag[] };
  };
  hidden?: "include" | "only";
  playtime?: Range;
  year?: Range;
  playedWithinDays?: number;
}

/** Estado da biblioteca (o modo e a visibilidade dos filtros ficam nas configurações). */
export interface LibraryState {
  search: string;
  sort: Sort;
  filters: Filters;
  selectedId: number | null;
  /** A página do jogo está aberta (na Grade, no lugar da grade). */
  pageOpen: boolean;
  /** A tela Busca avançada está aberta; `editingList` é a lista sendo editada nela. */
  advanced: boolean;
  editingList: number | null;
}

export const SOURCES: readonly SourceId[] = ["steam", "epic", "gog", "xbox", "manual", "emulator", "recomp"];

export const DEFAULT_SORT: Sort = { key: "last_played", dir: "desc" };

/** As ordens oferecidas no chip Ordem. */
export const SORTS: Sort[] = [
  { key: "last_played", dir: "desc" },
  { key: "last_played", dir: "asc" },
  { key: "name", dir: "asc" },
  { key: "name", dir: "desc" },
  { key: "playtime", dir: "desc" },
  { key: "playtime", dir: "asc" },
  { key: "added", dir: "desc" },
  { key: "added", dir: "asc" },
];

/** Chave da ordem nos textos (`sort.<chave>`). */
export const sortValue = (s: Sort) => `${s.key}_${s.dir}`;

/** O inverso de `sortValue`; valor desconhecido vira a ordem padrão. */
export function parseSort(v: string): Sort {
  return SORTS.find((s) => sortValue(s) === v) ?? { ...DEFAULT_SORT };
}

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
    played: false,
    showHidden: false,
    playtime: [null, null],
    year: [null, null],
    playedWithinDays: null,
  };
}

export function initialLibraryState(): LibraryState {
  return {
    search: "",
    sort: { ...DEFAULT_SORT },
    filters: emptyFilters(),
    selectedId: null,
    pageOpen: false,
    advanced: false,
    editingList: null,
  };
}

export function activeFilterCount(f: Filters): number {
  return (
    f.sources.length +
    f.platforms.length +
    f.genres.length +
    f.tags.length +
    f.collections.length +
    [f.installed, f.favorites, f.hidden, f.needsConfirm, f.played, f.showHidden].filter(Boolean).length +
    [rangeSet(f.playtime), rangeSet(f.year), f.playedWithinDays !== null].filter(Boolean).length
  );
}

const rangeSet = (r: Range) => r[0] !== null || r[1] !== null;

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

/** Minúsculas e sem acento, para a busca. */
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

const collator = new Intl.Collator();
// Chaves normalizadas por objeto: a lista relida traz objetos novos, e o cache some com os velhos.
const keyCache = new WeakMap<GameSummary, { name: string; sort: string; hay: string[] }>();
function gameKeys(g: GameSummary) {
  let k = keyCache.get(g);
  if (!k) {
    const name = normalize(g.name);
    k = {
      name,
      sort: g.sortName != null ? normalize(g.sortName) : name,
      hay: [name, normalize(g.developer ?? ""), ...g.genres.map(normalize)],
    };
    keyCache.set(g, k);
  }
  return k;
}

function compare(a: GameSummary, b: GameSummary, sort: Sort): number {
  const sign = sort.dir === "asc" ? 1 : -1;
  switch (sort.key) {
    case "name":
      return sign * collator.compare(gameKeys(a).sort, gameKeys(b).sort);
    case "playtime":
      return sign * (a.playtimeSecs - b.playtimeSecs);
    case "added":
      return sign * (a.addedAt - b.addedAt);
    case "last_played": {
      // Nunca jogado vai sempre para o fim, em qualquer direção.
      if (a.lastPlayed === null && b.lastPlayed === null) return 0;
      if (a.lastPlayed === null) return 1;
      if (b.lastPlayed === null) return -1;
      return sign * (a.lastPlayed - b.lastPlayed);
    }
  }
}

/** Os filtros rápidos e a busca como regras sem nome (só o que está ligado). */
export function filtersToRules(search: string, f: Filters): Rules {
  const r: Rules = { v: 1 };
  const g: NonNullable<Rules["groups"]> = {};
  if (search.trim()) r.text = search.trim();
  if (f.platforms.length) g.platform = { any: f.platforms };
  if (f.genres.length) g.genre = { any: f.genres };
  if (f.tags.length) g.tag = f.tagsMode === "any" ? { any: f.tags } : { all: f.tags };
  if (f.sources.length) g.source = { any: f.sources };
  if (f.collections.length) g.collection = { any: f.collections };
  const state = (["installed", "favorites", "needsConfirm", "played"] as const).filter((k) => f[k]);
  if (state.length) g.state = { all: state };
  if (Object.keys(g).length) r.groups = g;
  if (f.hidden) r.hidden = "only";
  else if (f.showHidden) r.hidden = "include";
  if (rangeSet(f.playtime)) r.playtime = f.playtime;
  if (rangeSet(f.year)) r.year = f.year;
  if (f.playedWithinDays !== null) r.playedWithinDays = f.playedWithinDays;
  return r;
}

/** O inverso de `filtersToRules`, para reabrir uma lista na Busca avançada. */
export function rulesToFilters(r: Rules): { search: string; filters: Filters } {
  const g = r.groups ?? {};
  const state = g.state?.all ?? [];
  const tag = g.tag;
  return {
    search: r.text ?? "",
    filters: {
      ...emptyFilters(),
      sources: g.source?.any ?? [],
      platforms: g.platform?.any ?? [],
      genres: g.genre?.any ?? [],
      tags: tag ? ("any" in tag ? tag.any : tag.all) : [],
      tagsMode: tag && "any" in tag ? "any" : "all",
      collections: g.collection?.any ?? [],
      installed: state.includes("installed"),
      favorites: state.includes("favorites"),
      needsConfirm: state.includes("needsConfirm"),
      played: state.includes("played"),
      hidden: r.hidden === "only",
      showHidden: r.hidden === "include",
      playtime: r.playtime ?? [null, null],
      year: r.year ?? [null, null],
      playedWithinDays: r.playedWithinDays ?? null,
    },
  };
}

const inRange = (x: number | null, [lo, hi]: Range) =>
  x !== null && (lo === null || x >= lo) && (hi === null || x <= hi);
/** Todas as lojas da entrada (o mesmo jogo juntado conta em cada uma). */
const sourcesOf = (g: GameSummary) => (g.stores?.length ? g.stores.map((s) => s.source) : [g.source]);

const anyOf = <T,>(want: readonly T[] | undefined, has: readonly T[]) =>
  !want?.length || want.some((x) => has.includes(x));

/** O jogo combina com as regras? `now` em segundos (para "jogado nos últimos dias"). */
export function matchRules(g: GameSummary, r: Rules, now: number): boolean {
  if (r.hidden === "only" ? !g.hidden : r.hidden !== "include" && g.hidden) return false;
  if (r.text) {
    const q = normalize(r.text);
    if (!gameKeys(g).hay.some((h) => h.includes(q))) return false;
  }
  const gr = r.groups ?? {};
  if (!anyOf(gr.source?.any, sourcesOf(g))) return false;
  if (!anyOf(gr.platform?.any, g.platforms)) return false;
  if (!anyOf(gr.genre?.any, g.genres)) return false;
  if (!anyOf(gr.collection?.any, g.collections)) return false;
  if (gr.tag) {
    const ok = "any" in gr.tag ? anyOf(gr.tag.any, g.tags) : gr.tag.all.every((t) => g.tags.includes(t));
    if (!ok) return false;
  }
  const flag: Record<StateFlag, boolean> = {
    installed: g.installed,
    favorites: g.favorite,
    needsConfirm: inReview(g),
    played: g.playtimeSecs > 0 || g.lastPlayed !== null,
  };
  if (gr.state && !gr.state.all.every((k) => flag[k])) return false;
  if (r.playtime && !inRange(g.playtimeSecs / 3600, r.playtime)) return false;
  if (r.year && !inRange(g.year, r.year)) return false;
  if (r.playedWithinDays !== undefined) {
    if (g.lastPlayed === null || now - g.lastPlayed > r.playedWithinDays * 86400) return false;
  }
  return true;
}

/**
 * Aplica busca, filtros e ordem. Esconde `hidden`, a não ser com "ocultos". `lists`: as listas
 * marcadas na Biblioteca; o jogo precisa estar em alguma delas (vazio = todas).
 */
export function visibleGames(
  games: readonly GameSummary[],
  state: Pick<LibraryState, "search" | "sort" | "filters">,
  lists: readonly Rules[] = [],
  now = Date.now() / 1000,
): GameSummary[] {
  const rules = filtersToRules(state.search, state.filters);
  const out = games.filter(
    (g) => matchRules(g, rules, now) && (lists.length === 0 || lists.some((l) => matchRules(g, l, now))),
  );
  // Empate: nome, para a ordem ficar estável entre atualizações.
  return out.sort(
    (a, b) =>
      compare(a, b, state.sort) ||
      collator.compare(gameKeys(a).name, gameKeys(b).name),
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
    sources: { steam: 0, epic: 0, gog: 0, xbox: 0, manual: 0, emulator: 0, recomp: 0 },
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
    for (const src of sourcesOf(g)) c.sources[src] += 1;
    for (const p of g.platforms) c.platforms[p] = (c.platforms[p] ?? 0) + 1;
    if (g.installed) c.installed += 1;
    if (g.favorite) c.favorites += 1;
    if (inReview(g)) c.needsConfirm += 1;
    for (const x of g.genres) c.genres[x] = (c.genres[x] ?? 0) + 1;
    for (const t of g.tags) c.tags[t] = (c.tags[t] ?? 0) + 1;
    for (const id of g.collections) {
      c.collections[id] = (c.collections[id] ?? 0) + 1;
    }
  }
  return c;
}

/** Os jogos instalados (e não ocultos) jogados mais recentemente, do mais novo ao mais velho. */
export function recentlyPlayed(games: readonly GameSummary[], n = 5): GameSummary[] {
  return games
    .filter((g) => g.installed && !g.hidden && g.lastPlayed !== null)
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
    .slice(0, n);
}
