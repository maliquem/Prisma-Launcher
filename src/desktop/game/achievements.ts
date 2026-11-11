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
