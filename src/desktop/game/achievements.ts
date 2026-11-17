import type { AchievementView } from "../../data/types";

/** Desbloqueadas primeiro (mais recente antes), depois as bloqueadas na ordem original. */
export function orderAchievements(items: AchievementView[]): AchievementView[] {
  const unlocked = items
    .filter((a) => a.unlockedAt !== null)
    .sort((a, b) => (b.unlockedAt as number) - (a.unlockedAt as number));
  const locked = items.filter((a) => a.unlockedAt === null);
  return [...unlocked, ...locked];
}

/** Rara: menos de 10% dos jogadores. Raridade ausente não conta. */
export function isRare(a: AchievementView): boolean {
  return a.rarity !== null && a.rarity !== undefined && a.rarity < 10;
}

/** Secreta ainda bloqueada: nome e descrição ficam escondidos até revelar. */
export function isSecret(a: AchievementView): boolean {
  return a.hidden && a.unlockedAt === null;
}

export type AchItemFilter = "all" | "unlocked" | "locked" | "rare";
export const ACH_ITEM_FILTERS: AchItemFilter[] = ["all", "unlocked", "locked", "rare"];

export function matchesFilter(a: AchievementView, f: AchItemFilter): boolean {
  if (f === "unlocked") return a.unlockedAt !== null;
  if (f === "locked") return a.unlockedAt === null;
  if (f === "rare") return isRare(a);
  return true;
}

export type AchSort = "recent" | "rarity" | "name";
export const ACH_SORTS: AchSort[] = ["recent", "rarity", "name"];

/** Recentes: a ordem de `orderAchievements`. Raridade: a mais rara antes, sem raridade no fim. */
export function sortAchievements(items: AchievementView[], s: AchSort): AchievementView[] {
  if (s === "recent") return orderAchievements(items);
  if (s === "name") return [...items].sort((a, b) => a.name.localeCompare(b.name));
  return [...items].sort((a, b) => (a.rarity ?? 101) - (b.rarity ?? 101));
}
