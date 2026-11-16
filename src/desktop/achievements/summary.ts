import type { GameSummary } from "../../data/types";

export type AchFilter = "all" | "complete" | "progress" | "none";
export const ACH_FILTERS: AchFilter[] = ["all", "complete", "progress", "none"];

/** Jogo com conquistas (total > 0) e a fração desbloqueada. */
export interface AchGame {
  game: GameSummary;
  unlocked: number;
  total: number;
  ratio: number;
}

export function achGames(games: GameSummary[]): AchGame[] {
  const out: AchGame[] = [];
  for (const g of games) {
    const a = g.achievements;
    if (a && a.total > 0) out.push({ game: g, unlocked: a.unlocked, total: a.total, ratio: a.unlocked / a.total });
  }
  return out;
}

export function totals(list: AchGame[]) {
  const unlocked = list.reduce((s, g) => s + g.unlocked, 0);
  const total = list.reduce((s, g) => s + g.total, 0);
  const complete = list.filter((g) => g.unlocked === g.total).length;
  const average = list.length ? list.reduce((s, g) => s + g.ratio, 0) / list.length : 0;
  return { unlocked, total, complete, games: list.length, average };
}

/** Filtra e ordena: maior porcentagem primeiro, empate pelo nome. */
export function filterGames(list: AchGame[], filter: AchFilter): AchGame[] {
  const keep = (g: AchGame) =>
    filter === "all" ||
    (filter === "complete" && g.unlocked === g.total) ||
    (filter === "progress" && g.unlocked > 0 && g.unlocked < g.total) ||
    (filter === "none" && g.unlocked === 0);
  return list
    .filter(keep)
    .sort((a, b) => b.ratio - a.ratio || a.game.name.localeCompare(b.game.name));
}
