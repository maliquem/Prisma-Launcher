import { describe, expect, it } from "vitest";
import type { AchievementView } from "../../data/types";
import { isRare, orderAchievements } from "./achievements";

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
});
