import type { ReactNode } from "react";
import { openHltbPage } from "../../data/api";
import { campaignPercent, formatCount, formatPlaytime } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { useAchievements, useHltbGame, useHltbStatus } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import AnimatedNumber from "../../ui/AnimatedNumber";
import ProgressRing from "../../ui/ProgressRing";
import { AchievementStar } from "../../ui/AchievementStar";
import Skeleton from "../../ui/Skeleton";
import Tooltip from "../../ui/Tooltip";

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="stat-block" data-testid="stat-block">
      <div className="stat-label mono">{label}</div>
      {children}
    </div>
  );
}

/** Duração da campanha no How Long to Beat e quanto dela já foi jogado. Some sem dado ou desligado. */
function HltbBlock({ game }: { game: GameDetail }) {
  const t = useT();
  const status = useHltbStatus().data;
  const q = useHltbGame(game.id);
  if (!status?.enabled) return null;
  if (q.isLoading)
    return (
      <Block label={t("stats.hltb")}>
        <Skeleton className="stat-value" width={120} height={40} />
      </Block>
    );
  const times = q.data;
  if (!times || times.main <= 0) return null;
  const pct = campaignPercent(game.playtimeSecs, times.main) ?? 0;
  const main = formatPlaytime(times.main);
  const stale = status.state === "site_changed";
  const sub = stale
    ? t("hltb.stale", { date: new Date(times.fetchedAt * 1000).toLocaleDateString(getLang()) })
    : t("hltb.percent", { pct });
  const extras = t("hltb.extras", { plus: formatPlaytime(times.plus), full: formatPlaytime(times.full) });
  return (
    <Block label={t("stats.hltb")}>
      <Tooltip content={extras}>
        <button
          type="button"
          className="stat-link"
          data-stale={stale || undefined}
          aria-label={`${main}, ${sub}. ${t("hltb.open")}`}
          onClick={() => void openHltbPage(times.hltbId)}
        >
          <span className="stat-value">{main}</span>
          <span className="stat-sub mono">{sub}</span>
          <span className="stat-bar" aria-hidden>
            <i style={{ width: `${Math.min(100, pct)}%` }} />
          </span>
        </button>
      </Tooltip>
    </Block>
  );
}

/** Tempo total, sessões, média por sessão, campanha (How Long to Beat) e conquistas (ou "adicionado em"). */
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
      <HltbBlock game={game} />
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
