import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { setLang, t } from "../data/i18n";
import type { AchievementView } from "../data/types";
import { AchievementMeta } from "../desktop/game/AchievementParts";
import SoftcoreMark from "./SoftcoreMark";

const ach = (p: Partial<AchievementView>): AchievementView => ({
  apiName: "1", name: "A", description: "", hidden: false, iconPath: null, iconLockedPath: null,
  rarity: null, unlockedAt: 1_700_000_000, softcore: true, ...p,
});

describe("SoftcoreMark", () => {
  beforeEach(() => setLang("en"));

  it("labels an achievement earned only in softcore", () => {
    render(<SoftcoreMark a={ach({})} />);
    const mark = screen.getByTestId("ach-soft");
    expect(mark.textContent).toBe(t("ra.hc.softcore"));
    expect(mark.getAttribute("title")).toBe(t("ra.hc.earnedSoft.hint"));
  });

  it("shows nothing otherwise", () => {
    render(<SoftcoreMark a={ach({ softcore: false })} />);
    expect(screen.queryByTestId("ach-soft")).toBeNull();
  });

  it("appears in the achievement line only once it is unlocked", () => {
    const { rerender } = render(<AchievementMeta a={ach({})} />);
    expect(screen.queryByTestId("ach-soft")).not.toBeNull();
    rerender(<AchievementMeta a={ach({ softcore: false })} />);
    expect(screen.queryByTestId("ach-soft")).toBeNull();
    rerender(<AchievementMeta a={ach({ unlockedAt: null })} />);
    expect(screen.queryByTestId("ach-soft")).toBeNull();
  });
});
