import { useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { useT } from "../../data/i18n";
import { useAchievements, useRaMatch } from "../../data/queries";
import type { AchievementView } from "../../data/types";
import { orderAchievements } from "./achievements";
import AchievementsList from "./AchievementsList";
import { AchievementRow } from "./AchievementParts";
import { RaChoose, RaOrigin, raWantsPanel, useRaPageRefresh } from "./RaParts";
import RaModeNote from "../../ui/RaModeNote";
import SectionTitle from "./SectionTitle";

const SHOWN = 6;

export default function AchievementsSection({ id }: { id: number }) {
  const t = useT();
  const q = useAchievements(id);
  const ra = useRaMatch(id).data;
  useRaPageRefresh(id, ra?.state === "matched");
  const [listOpen, setListOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const data = q.data;
  const head = <SectionTitle n="06">{t("section.achievements")}</SectionTitle>;
  if (ra && raWantsPanel(ra)) {
    return (
      <section className="ach-section" data-section="achievements">
        <div className="ach-head">{head}</div>
        <RaChoose id={id} match={ra} />
      </section>
    );
  }
  if (!data || data.total === 0 || data.items.length === 0) {
    // Jogo achado no RA, mas sem conquistas: a linha de origem fica, para trocar um casamento errado.
    if (!q.isSuccess || ra?.state !== "matched") return null;
    return (
      <section className="ach-section" data-section="achievements">
        <div className="ach-head">{head}</div>
        <RaOrigin id={id} match={ra} />
        {ra.game?.achievements === 0 && <p className="ra-state">{t("ra.noAchievements")}</p>}
      </section>
    );
  }
  const ordered = orderAchievements(data.items);
  const items = ordered.slice(0, SHOWN);

  return (
    <section className="ach-section" data-section="achievements">
      <div className="ach-head">
        {head}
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
      {ra && <RaOrigin id={id} match={ra} />}
      <RaModeNote id={id} />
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
