import { useT } from "../data/i18n";
import type { AchievementView } from "../data/types";

/** "Softcore" ao lado da data de uma conquista do RetroAchievements ganha sem o modo hardcore. */
export default function SoftcoreMark({ a }: { a: AchievementView }) {
  const t = useT();
  if (!a.softcore || a.unlockedAt === null) return null;
  return (
    <span className="ach-soft mono" data-testid="ach-soft" title={t("ra.hc.earnedSoft.hint")}>
      {t("ra.hc.softcore")}
    </span>
  );
}
