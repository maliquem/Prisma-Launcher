import { assetUrl } from "../../data/assets";
import { formatRelativeDay } from "../../data/format";
import { useT } from "../../data/i18n";
import type { AchievementView } from "../../data/types";
import SoftcoreMark from "../../ui/SoftcoreMark";
import { isRare } from "./achievements";

/** Ícone redondo e contornado; bloqueada em cinza com 40% de opacidade; rara com marquinha na terciária. */
export function AchievementIcon({ a }: { a: AchievementView }) {
  const locked = a.unlockedAt === null;
  const path = locked ? (a.iconLockedPath ?? a.iconPath) : a.iconPath;
  const src = assetUrl(path);
  return (
    <span
      className={`ach-icon${locked ? " is-locked" : ""}`}
      data-testid="ach-icon"
      data-locked={locked ? "true" : "false"}
    >
      {src ? (
        <img src={src} alt="" draggable={false} decoding="async" />
      ) : (
        <span className="ach-icon-empty" />
      )}
      {isRare(a) && (
        <i className="ach-rare" data-testid="ach-rare" aria-hidden />
      )}
    </span>
  );
}

export function achievementDescription(
  a: AchievementView,
  t: (k: string) => string,
): string {
  return a.hidden && a.unlockedAt === null
    ? t("achievements.hidden")
    : a.description;
}

export function AchievementMeta({ a }: { a: AchievementView }) {
  const t = useT();
  const now = Math.floor(Date.now() / 1000);
  return (
    <span className="ach-meta mono">
      {a.unlockedAt !== null
        ? formatRelativeDay(a.unlockedAt, now)
        : t("achievements.locked")}
      <SoftcoreMark a={a} />
      {a.rarity !== null && ` · ${a.rarity.toFixed(1)}%`}
    </span>
  );
}

/** Linha da conquista: ícone, nome, descrição apagada e data/raridade em mono. */
export function AchievementRow({ a }: { a: AchievementView }) {
  const t = useT();
  return (
    <li className="ach-row">
      <AchievementIcon a={a} />
      <span className="ach-row-text">
        <strong>{a.name}</strong>
        <span className="ach-desc">{achievementDescription(a, t)}</span>
      </span>
      <AchievementMeta a={a} />
    </li>
  );
}
