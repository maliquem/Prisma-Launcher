import { useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { useT } from "../../data/i18n";
import { useAchievements } from "../../data/queries";
import type { AchievementView } from "../../data/types";
import { orderAchievements } from "./achievements";
import AchievementsList from "./AchievementsList";
import { AchievementRow } from "./AchievementParts";
import SectionTitle from "./SectionTitle";

const SHOWN = 6;

export default function AchievementsSection({ id }: { id: number }) {
  const t = useT();
  const q = useAchievements(id);
  const [listOpen, setListOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const data = q.data;
  if (!data || data.total === 0 || data.items.length === 0) return null;
  const ordered = orderAchievements(data.items);
  const items = ordered.slice(0, SHOWN);

  return (
    <section className="ach-section">
      <div className="ach-head">
        <SectionTitle n="05">{t("section.achievements")}</SectionTitle>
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
      <div className="ach-progress" aria-hidden>
        <i style={{ transform: `scaleX(${data.unlocked / data.total})` }} />
      </div>
      <ul className="ach-list">
        {items.map((a: AchievementView) => (
          <AchievementRow key={a.apiName} a={a} />
        ))}
      </ul>
      <AnimatePresence>
      {listOpen && (
        <AchievementsList
          items={ordered}
          onClose={() => {
            setListOpen(false);
            moreRef.current?.focus();
          }}
        />
      )}
      </AnimatePresence>
    </section>
  );
}
