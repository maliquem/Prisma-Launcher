import { describe, expect, it } from "vitest";
import type { AchievementView } from "../../data/types";
import { isRare, isSecret, matchesFilter, orderAchievements, sortAchievements } from "./achievements";

function a(apiName: string, p: Partial<AchievementView> = {}): AchievementView {
  return {
    apiName,
    name: apiName,
    description: "",
    hidden: false,
    iconPath: null,
    iconLockedPath: null,
    rarity: null,
    unlockedAt: null,
    softcore: false,
    ...p,
  };
}

describe("achievements", () => {
  it("põe desbloqueadas primeiro, da mais recente à mais antiga, e as bloqueadas na ordem original", () => {
    const out = orderAchievements([
      a("l1"),
      a("u1", { unlockedAt: 100 }),
      a("l2"),
      a("u2", { unlockedAt: 300 }),
      a("u3", { unlockedAt: 200 }),
    ]);
    expect(out.map((x) => x.apiName)).toEqual(["u2", "u3", "u1", "l1", "l2"]);
  });

  it("isRare é rarity < 10 e raridade ausente não conta", () => {
    expect(isRare(a("x", { rarity: 9.9 }))).toBe(true);
    expect(isRare(a("x", { rarity: 10 }))).toBe(false);
    expect(isRare(a("x", { rarity: 0 }))).toBe(true);
    expect(isRare(a("x", { rarity: null }))).toBe(false);
  });

  it("ordena por raridade com as sem raridade no fim, e por nome", () => {
    const list = [a("b", { rarity: 40 }), a("c"), a("a", { rarity: 2 })];
    expect(sortAchievements(list, "rarity").map((x) => x.apiName)).toEqual(["a", "b", "c"]);
    expect(sortAchievements(list, "name").map((x) => x.apiName)).toEqual(["a", "b", "c"]);
  });

  it("filtra raras e bloqueadas, e só a secreta bloqueada fica escondida", () => {
    const rare = a("r", { rarity: 3, unlockedAt: 5, softcore: false });
    expect(matchesFilter(rare, "rare")).toBe(true);
    expect(matchesFilter(rare, "locked")).toBe(false);
    expect(isSecret(a("h", { hidden: true }))).toBe(true);
    expect(isSecret(a("h", { hidden: true, unlockedAt: 1 }))).toBe(false);
  });
});
