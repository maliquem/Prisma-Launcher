import { describe, expect, it } from "vitest";
import type { GameSummary } from "../data/types";
import {
  continueGame,
  filterCounts,
  activeNav,
  emptyFilters,
  initialLibraryState,
  filtersToRules,
  matchRules,
  navTarget,
  rulesToFilters,
  visibleGames,
  type Rules,
  type Sort,
  type LibraryState,
} from "./library";

let nextId = 1;
function game(p: Partial<GameSummary>): GameSummary {
  return {
    id: nextId++,
    source: "steam",
    sourceId: String(nextId),
    name: "Jogo",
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
    iconThumb: null, genres: [], platforms: [], year: null, developer: null,
    ...p,
  };
}

function state(p: Partial<LibraryState> = {}): LibraryState {
  const base = initialLibraryState();
  return { ...base, ...p, filters: { ...base.filters, ...(p.filters ?? {}) } };
}

const names = (gs: GameSummary[]) => gs.map((g) => g.name);

describe("visibleGames", () => {
  it("a busca ignora acento e caixa", () => {
    const gs = [game({ name: "Pokémon Red" }), game({ name: "Celeste" })];
    expect(names(visibleGames(gs, state({ search: "pokemon" })))).toEqual([
      "Pokémon Red",
    ]);
    expect(names(visibleGames(gs, state({ search: "CELÊS" })))).toEqual([
      "Celeste",
    ]);
  });

  it("fonte e instalados combinam", () => {
    const gs = [
      game({ name: "A", source: "steam", installed: true }),
      game({ name: "B", source: "steam", installed: false }),
      game({ name: "C", source: "gog", installed: true }),
      game({ name: "D", source: "epic", installed: true }),
    ];
    const s = state({
      sort: { key: "name", dir: "asc" },
      filters: {
        ...initialLibraryState().filters,
        sources: ["steam", "gog"],
        installed: true,
      },
    });
    expect(names(visibleGames(gs, s))).toEqual(["A", "C"]);
  });

  it("favoritos, tags, coleções e precisa confirmar", () => {
    const gs = [
      game({ name: "A", favorite: true, tags: ["rpg"], collections: [1] }),
      game({
        name: "B",
        tags: ["rpg", "indie"],
        metadataState: "needs_confirm",
      }),
      game({ name: "C" }),
    ];
    const f = initialLibraryState().filters;
    const sort = { key: "name", dir: "asc" } as const;
    const run = (over: Partial<typeof f>) =>
      names(visibleGames(gs, state({ sort, filters: { ...f, ...over } })));
    expect(run({ favorites: true })).toEqual(["A"]);
    expect(run({ tags: ["rpg"] })).toEqual(["A", "B"]);
    expect(run({ tags: ["rpg", "indie"] })).toEqual(["B"]);
    expect(run({ collections: [1] })).toEqual(["A"]);
    expect(run({ needsConfirm: true })).toEqual(["B"]);
  });

  it("gênero é OU, tags têm qualquer/todas, e os grupos se somam com E", () => {
    const gs = [
      game({ name: "A", genres: ["RPG", "Ação"], tags: ["curto"] }),
      game({ name: "B", genres: ["RPG"], tags: ["curto", "co-op"] }),
      game({ name: "C", genres: ["Puzzle"], tags: ["co-op"] }),
    ];
    const sort = { key: "name", dir: "asc" } as const;
    const run = (over: Partial<ReturnType<typeof emptyFilters>>) =>
      names(visibleGames(gs, state({ sort, filters: { ...emptyFilters(), ...over } })));
    expect(run({ genres: ["Ação", "Puzzle"] })).toEqual(["A", "C"]);
    expect(run({ tags: ["curto", "co-op"] })).toEqual(["B"]);
    expect(run({ tags: ["curto", "co-op"], tagsMode: "any" })).toEqual(["A", "B", "C"]);
    expect(run({ genres: ["RPG"], tags: ["co-op"], tagsMode: "any" })).toEqual(["B"]);
    // Tag não casa com gênero.
    expect(run({ tags: ["RPG"] })).toEqual([]);
    const c = filterCounts(gs);
    expect(c.genres).toEqual({ RPG: 2, Ação: 1, Puzzle: 1 });
    expect(c.tags).toEqual({ curto: 2, "co-op": 2 });
  });

  it("plataforma filtra com OU e conta cada uma", () => {
    const gs = [
      game({ name: "A", platforms: ["PS1"] }),
      game({ name: "B", platforms: ["PS1", "PC"] }),
      game({ name: "C", platforms: ["PC"] }),
      game({ name: "D" }),
    ];
    const sort = { key: "name", dir: "asc" } as const;
    const run = (platforms: string[]) =>
      names(visibleGames(gs, state({ sort, filters: { ...emptyFilters(), platforms } })));
    expect(run(["PS1"])).toEqual(["A", "B"]);
    expect(run(["PS1", "PC"])).toEqual(["A", "B", "C"]);
    expect(run([])).toEqual(["A", "B", "C", "D"]);
    expect(filterCounts(gs).platforms).toEqual({ PS1: 2, PC: 2 });
  });

  it("ordena com lastPlayed nulo no fim, nas duas direções", () => {
    const gs = [
      game({ name: "Nunca", lastPlayed: null }),
      game({ name: "Velho", lastPlayed: 100 }),
      game({ name: "Novo", lastPlayed: 200 }),
    ];
    expect(
      names(visibleGames(gs, state({ sort: { key: "last_played", dir: "desc" } }))),
    ).toEqual(["Novo", "Velho", "Nunca"]);
    expect(
      names(visibleGames(gs, state({ sort: { key: "last_played", dir: "asc" } }))),
    ).toEqual(["Velho", "Novo", "Nunca"]);
  });

  it("ordena por nome (sem acento) e por tempo jogado", () => {
    const gs = [
      game({ name: "b", playtimeSecs: 10 }),
      game({ name: "Á", playtimeSecs: 50 }),
      game({ name: "c", playtimeSecs: 0 }),
    ];
    const run = (key: "name" | "playtime", dir: "asc" | "desc") =>
      names(visibleGames(gs, state({ sort: { key, dir } })));
    expect(run("name", "asc")).toEqual(["Á", "b", "c"]);
    expect(run("name", "desc")).toEqual(["c", "b", "Á"]);
    expect(run("playtime", "desc")).toEqual(["Á", "b", "c"]);
    expect(run("playtime", "asc")).toEqual(["c", "b", "Á"]);
  });

  it("jogo oculto fica fora, salvo com o filtro ocultos", () => {
    const gs = [game({ name: "A" }), game({ name: "B", hidden: true })];
    expect(names(visibleGames(gs, state({})))).toEqual(["A"]);
    const f = { ...initialLibraryState().filters, hidden: true };
    expect(names(visibleGames(gs, state({ filters: f })))).toEqual(["B"]);
  });

  it("a ordem padrão é último jogado, do mais novo", () => {
    expect(initialLibraryState().sort).toEqual({
      key: "last_played",
      dir: "desc",
    });
  });
});

describe("continueGame", () => {
  it("devolve o instalado jogado mais recentemente", () => {
    const gs = [
      game({ name: "A", lastPlayed: 10 }),
      game({ name: "B", lastPlayed: 50, installed: false }),
      game({ name: "C", lastPlayed: 30 }),
    ];
    expect(continueGame(gs)?.name).toBe("C");
  });

  it("devolve null quando nada foi jogado ou nada está instalado", () => {
    expect(
      continueGame([game({}), game({ lastPlayed: 5, installed: false })]),
    ).toBeNull();
    expect(continueGame([])).toBeNull();
  });
});

describe("filterCounts", () => {
  it("conta cada linha do painel; ocultos só entram em hidden", () => {
    const gs = [
      game({
        source: "steam",
        favorite: true,
        tags: ["rpg"],
        collections: [1],
      }),
      game({
        source: "steam",
        installed: false,
        metadataState: "needs_confirm",
        tags: ["rpg"],
      }),
      game({ source: "gog", hidden: true }),
    ];
    const c = filterCounts(gs);
    expect(c.sources).toEqual({ steam: 2, epic: 0, gog: 0, xbox: 0, manual: 0, emulator: 0, recomp: 0 });
    expect(c.installed).toBe(1);
    expect(c.favorites).toBe(1);
    expect(c.hidden).toBe(1);
    expect(c.needsConfirm).toBe(1);
    expect(c.tags).toEqual({ rpg: 2 });
    expect(c.collections).toEqual({ 1: 1 });
  });
});

describe("activeNav", () => {
  const byName: Sort = { key: "name", dir: "asc" };
  const recent: Sort = { key: "last_played", dir: "desc" };
  const st = (p: Partial<LibraryState>): LibraryState => ({ ...initialLibraryState(), ...p });

  it("só favoritos e busca vazia → favorites", () => {
    expect(activeNav(st({ filters: { ...emptyFilters(), favorites: true } }), byName)).toBe("favorites");
  });
  it("favoritos com busca → library", () => {
    expect(activeNav(st({ search: "x", filters: { ...emptyFilters(), favorites: true } }), byName)).toBe("library");
  });
  it("favoritos + instalados → library", () => {
    const filters = { ...emptyFilters(), favorites: true, installed: true };
    expect(activeNav(st({ filters }), byName)).toBe("library");
  });
  it("sem filtro e último jogado ↓ → recent", () => {
    expect(activeNav(st({ sort: recent }), byName)).toBe("recent");
  });
  it("ordem salva já é último jogado ↓ → library", () => {
    expect(activeNav(st({ sort: recent }), recent)).toBe("library");
  });
  it("nome ↑ sem filtro → library", () => {
    expect(activeNav(st({ sort: byName }), byName)).toBe("library");
  });
});

describe("navTarget", () => {
  const byName: Sort = { key: "name", dir: "asc" };
  it("Biblioteca limpa filtros e volta à ordem salva", () => {
    expect(navTarget("library", byName, { key: "playtime", dir: "asc" })).toEqual({ filters: emptyFilters(), sort: byName });
  });
  it("Recentes limpa filtros e ordena por último jogado", () => {
    expect(navTarget("recent", byName, byName)).toEqual({ filters: emptyFilters(), sort: { key: "last_played", dir: "desc" } });
  });
  it("Favoritos liga só favoritos e mantém a ordem", () => {
    const cur: Sort = { key: "playtime", dir: "desc" };
    expect(navTarget("favorites", byName, cur)).toEqual({ filters: { ...emptyFilters(), favorites: true }, sort: cur });
  });
});

describe("matchRules", () => {
  const NOW = 1_000_000;
  const g = game({
    name: "Breath of Fire IV",
    developer: "Capcom",
    genres: ["RPG"],
    platforms: ["PS1"],
    tags: ["jrpg", "classico"],
    collections: [7],
    favorite: true,
    year: 2000,
    playtimeSecs: 5 * 3600,
    lastPlayed: NOW - 3 * 86400,
  });
  const cases: [string, Rules, boolean][] = [
    ["vazio", { v: 1 }, true],
    ["texto no nome", { v: 1, text: "breath" }, true],
    ["texto na desenvolvedora", { v: 1, text: "CAPCOM" }, true],
    ["texto no gênero", { v: 1, text: "rpg" }, true],
    ["texto que não está", { v: 1, text: "zelda" }, false],
    ["plataforma qualquer", { v: 1, groups: { platform: { any: ["PS2", "PS1"] } } }, true],
    ["plataforma errada", { v: 1, groups: { platform: { any: ["PC"] } } }, false],
    ["tags todas", { v: 1, groups: { tag: { all: ["jrpg", "classico"] } } }, true],
    ["tags todas falta uma", { v: 1, groups: { tag: { all: ["jrpg", "x"] } } }, false],
    ["tags qualquer", { v: 1, groups: { tag: { any: ["jrpg", "x"] } } }, true],
    ["coleção", { v: 1, groups: { collection: { any: [7] } } }, true],
    ["estado favorito e jogado", { v: 1, groups: { state: { all: ["favorites", "played"] } } }, true],
    ["estado precisa confirmar", { v: 1, groups: { state: { all: ["needsConfirm"] } } }, false],
    ["horas 4 a 6", { v: 1, playtime: [4, 6] }, true],
    ["horas mais de 10", { v: 1, playtime: [10, null] }, false],
    ["ano até 2000", { v: 1, year: [null, 2000] }, true],
    ["ano depois de 2001", { v: 1, year: [2001, null] }, false],
    ["jogado nos últimos 7 dias", { v: 1, playedWithinDays: 7 }, true],
    ["jogado nos últimos 2 dias", { v: 1, playedWithinDays: 2 }, false],
    ["só ocultos", { v: 1, hidden: "only" }, false],
  ];
  it.each(cases)("%s", (_n, r, want) => {
    expect(matchRules(g, r, NOW)).toBe(want);
  });

  it("ocultos: fora por padrão, dentro com include", () => {
    const h = game({ hidden: true });
    expect(matchRules(h, { v: 1 }, NOW)).toBe(false);
    expect(matchRules(h, { v: 1, hidden: "include" }, NOW)).toBe(true);
    expect(matchRules(h, { v: 1, hidden: "only" }, NOW)).toBe(true);
  });

  it("sem ano não entra numa faixa de ano", () => {
    expect(matchRules(game({ year: null }), { v: 1, year: [1990, null] }, NOW)).toBe(false);
  });

  it("filtros viram regras e voltam iguais", () => {
    const f = {
      ...emptyFilters(),
      platforms: ["PS1"],
      tags: ["jrpg"],
      tagsMode: "any" as const,
      favorites: true,
      played: true,
      showHidden: true,
      year: [1995, null] as [number, null],
    };
    const r = filtersToRules("  fire ", f);
    expect(r).toEqual({
      v: 1,
      text: "fire",
      groups: { platform: { any: ["PS1"] }, tag: { any: ["jrpg"] }, state: { all: ["favorites", "played"] } },
      hidden: "include",
      year: [1995, null],
    });
    expect(rulesToFilters(r)).toEqual({ search: "fire", filters: f });
    expect(filtersToRules("", emptyFilters())).toEqual({ v: 1 });
  });

  it("listas marcadas somam (OU) e os filtros valem por cima", () => {
    const a = game({ name: "A", platforms: ["PS1"] });
    const b = game({ name: "B", genres: ["RPG"], installed: false });
    const c = game({ name: "C" });
    const lists: Rules[] = [
      { v: 1, groups: { platform: { any: ["PS1"] } } },
      { v: 1, groups: { genre: { any: ["RPG"] } } },
    ];
    const s = state({ sort: { key: "name", dir: "asc" } });
    expect(names(visibleGames([a, b, c], s, lists, NOW))).toEqual(["A", "B"]);
    const inst = state({ sort: { key: "name", dir: "asc" }, filters: { ...emptyFilters(), installed: true } });
    expect(names(visibleGames([a, b, c], inst, lists, NOW))).toEqual(["A"]);
  });

  it("ordem por adicionado", () => {
    const gs = [game({ name: "Velho", addedAt: 1 }), game({ name: "Novo", addedAt: 9 })];
    expect(names(visibleGames(gs, state({ sort: { key: "added", dir: "desc" } })))).toEqual(["Novo", "Velho"]);
  });
});
