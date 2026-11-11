import { useEffect, useRef, useState } from "react";
import { useT } from "../../data/i18n";
import { useFocusTrap } from "../../ui/focusTrap";
import type { AchievementView } from "../../data/types";
import {
  AchievementIcon,
  AchievementMeta,
  achievementDescription,
} from "./AchievementParts";

type Filter = "all" | "unlocked" | "locked";

/** Lista completa de conquistas num diálogo, com filtro desbloqueadas/bloqueadas. */
export default function AchievementsList({
  items,
  onClose,
}: {
  items: AchievementView[];
  onClose: () => void;
}) {
  const t = useT();
  const [filter, setFilter] = useState<Filter>("all");
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef);
  useEffect(() => closeRef.current?.focus(), []);
  const shown = items.filter(
    (a) =>
      filter === "all" || (filter === "unlocked") === (a.unlockedAt !== null),
  );
  const filters: [Filter, string][] = [
    ["all", t("achievements.all")],
    ["unlocked", t("achievements.unlocked")],
    ["locked", t("achievements.locked")],
  ];
  return (
    <div
      className="dialog-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dialog dialog-wide chamfer-lg"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={t("section.achievements")}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="dialog-head">
          <h2 className="mono">{t("section.achievements")}</h2>
          <button
            ref={closeRef}
            type="button"
            className="dialog-close mono"
            aria-label={t("common.close")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        <div
          className="ach-filters"
          role="group"
          aria-label={t("achievements.filter")}
        >
          {filters.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className="ach-filter mono"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
            >
              {label}
            </button>
          ))}
        </div>
        <ul className="ach-list">
          {shown.map((a) => (
            <li key={a.apiName} className="ach-row">
              <AchievementIcon a={a} />
              <span className="ach-row-text">
                <strong>{a.name}</strong>
                <span className="ach-desc">{achievementDescription(a, t)}</span>
              </span>
              <AchievementMeta a={a} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
