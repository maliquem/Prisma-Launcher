import { useRef, useState } from "react";
import { useT } from "../../data/i18n";
import { useAchievements } from "../../data/queries";
import type { AchievementView } from "../../data/types";
import { orderAchievements } from "./achievements";
import AchievementsList from "./AchievementsList";
import {
  AchievementIcon,
  AchievementMeta,
  achievementDescription,
} from "./AchievementParts";
import SectionTitle from "./SectionTitle";

const SHOWN = 24;

export default function AchievementsSection({ id }: { id: number }) {
  const t = useT();
  const q = useAchievements(id);
  const [active, setActive] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const data = q.data;
  if (!data || data.total === 0 || data.items.length === 0) return null;
  const ordered = orderAchievements(data.items);
  const items = ordered.slice(0, SHOWN);

  return (
    <section className="ach-section">
      <div className="ach-head">
        <SectionTitle n="04">{t("section.achievements")}</SectionTitle>
        <span className="ach-count mono" data-testid="ach-count">
          {data.unlocked}/{data.total}
        </span>
        <button
          ref={moreRef}
          type="button"
          className="ach-all mono"
          onClick={() => setListOpen(true)}
        >
          {t("achievements.viewAll")}
        </button>
      </div>
      <div className="ach-grid">
        {items.map((a: AchievementView) => (
          <div
            key={a.apiName}
            className="ach-cell"
            tabIndex={0}
            role="group"
            aria-label={a.name}
            onMouseEnter={() => setActive(a.apiName)}
            onMouseLeave={() => setActive((c) => (c === a.apiName ? null : c))}
            onFocus={() => setActive(a.apiName)}
            onBlur={() => setActive((c) => (c === a.apiName ? null : c))}
          >
            <AchievementIcon a={a} />
            {active === a.apiName && (
              <div
                className="ach-panel chamfer-sm"
                role="tooltip"
                data-testid="ach-panel"
              >
                <strong>{a.name}</strong>
                <span className="ach-desc">{achievementDescription(a, t)}</span>
                <AchievementMeta a={a} />
              </div>
            )}
          </div>
        ))}
      </div>
      {listOpen && (
        <AchievementsList
          items={ordered}
          onClose={() => {
            setListOpen(false);
            moreRef.current?.focus();
          }}
        />
      )}
    </section>
  );
}
