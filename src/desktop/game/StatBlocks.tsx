import type { ReactNode } from "react";
import { formatCount, formatPlaytime } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { useAchievements } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import AnimatedNumber from "../../ui/AnimatedNumber";
import ProgressRing from "../../ui/ProgressRing";
import { AchievementStar } from "../../ui/AchievementStar";

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="stat-block" data-testid="stat-block">
      <div className="stat-label mono">{label}</div>
      {children}
    </div>
  );
}

/** Tempo total, sessões, média por sessão e conquistas (ou "adicionado em"). */
export default function StatBlocks({ game }: { game: GameDetail }) {
  const t = useT();
  const ach = useAchievements(game.id).data;
  const n = game.sessionCount;
  const avg = n === 0 ? null : game.playtimeSecs / n;

  return (
    <div className="stat-blocks">
      <Block label={t("stats.total")}>
        <div className="stat-value">
          <AnimatedNumber value={game.playtimeSecs} format={formatPlaytime} />
        </div>
      </Block>
      <Block label={t("stats.sessions")}>
        <div className="stat-value">
          <AnimatedNumber value={n} format={formatCount} />
        </div>
      </Block>
      <Block label={t("stats.average")}>
        <div className="stat-value">
          {avg === null ? "—" : <AnimatedNumber value={avg} format={formatPlaytime} />}
        </div>
      </Block>
      {ach && ach.total > 0 ? (
        <Block label={t("stats.achievements")}>
          <div className="stat-value stat-with-ring">
            <AnimatedNumber value={ach.unlocked} format={(u) => `${u}/${ach.total}`} />
            {ach.unlocked >= ach.total ? (
              <AchievementStar size="big" label={t("stats.allAchievements")} />
            ) : (
              <ProgressRing value={ach.unlocked / ach.total} />
            )}
          </div>
        </Block>
      ) : (
        <Block label={t("stats.addedAt")}>
          <div className="stat-value stat-date">
            {new Date(game.addedAt * 1000).toLocaleDateString(getLang())}
          </div>
        </Block>
      )}
    </div>
  );
}
