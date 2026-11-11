import type { ReactNode } from "react";
import { formatCount, formatPlaytime } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import { useAchievements } from "../../data/queries";
import type { GameDetail } from "../../data/types";
import Chamfer from "../../ui/Chamfer";
import { sessionSeconds } from "./sessions";

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Chamfer size="sm" className="stat-block" data-testid="stat-block">
      <span className="stat-mark" aria-hidden />
      <div className="stat-label mono">{label}</div>
      {children}
    </Chamfer>
  );
}

/** Tempo total, sessões, média por sessão e conquistas (ou "adicionado em"). */
export default function StatBlocks({ game }: { game: GameDetail }) {
  const t = useT();
  const ach = useAchievements(game.id).data;
  const now = Math.floor(Date.now() / 1000);
  const n = game.sessions.length;
  const avg =
    n === 0 ? null : game.sessions.reduce((sum, s) => sum + sessionSeconds(s, now), 0) / n;

  return (
    <div className="stat-blocks">
      <Block label={t("stats.total")}>
        <div className="stat-value">{formatPlaytime(game.playtimeSecs)}</div>
      </Block>
      <Block label={t("stats.sessions")}>
        <div className="stat-value">{formatCount(n)}</div>
      </Block>
      <Block label={t("stats.average")}>
        <div className="stat-value">{avg === null ? "—" : formatPlaytime(avg)}</div>
      </Block>
      {ach && ach.total > 0 ? (
        <Block label={t("stats.achievements")}>
          <div className="stat-value">
            {ach.unlocked}/{ach.total}
          </div>
          <div className="stat-bar" aria-hidden>
            <i style={{ width: `${(100 * ach.unlocked) / ach.total}%` }} />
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
