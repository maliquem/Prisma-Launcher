import { useT } from "../data/i18n";
import { formatPlaytime, formatRelativeDay } from "../data/format";
import { latestSession, sessionSeconds } from "../desktop/game/sessions";
import type { AfkMode } from "../data/sessions";
import type { SessionInfo } from "../data/types";
import { AchievementStar } from "./AchievementStar";
import "./band.css";

type T = ReturnType<typeof useT>;

/** "Última sessão · quando · duração" da faixa: a duração só existe com a sessão mais recente em mãos. */
export function lastSessionText(
  t: T,
  lastPlayed: number | null,
  sessions?: readonly SessionInfo[],
  mode: AfkMode = "discount",
): string {
  const now = Math.floor(Date.now() / 1000);
  const last = latestSession(sessions ?? []);
  const when = lastPlayed ?? last?.startedAt ?? null;
  if (when === null) return t("page.lastSessionNever");
  const day = formatRelativeDay(when, now);
  if (!last) return t("page.lastSessionDay", { when: day });
  const afk = mode === "discount" ? (last.afkSecs ?? 0) : 0;
  return t("page.lastSession", { when: day, time: formatPlaytime(Math.max(0, sessionSeconds(last, now) - afk)) });
}

/** Linha de dados da faixa: os dados à esquerda (reticências se faltar espaço) e a última sessão inteira. */
export function BandMeta({ facts, last, installed }: { facts: string; last: string; installed: boolean }) {
  return (
    <div className="band-meta">
      {facts && (
        <>
          <span className="band-facts">{facts}</span>
          <span className="band-sep">·</span>
        </>
      )}
      <span className="band-last">
        <i className="band-dot" data-installed={installed} aria-hidden />
        {last}
      </span>
    </div>
  );
}

/** Números "Conquistas" (some sem conquistas) e "Tempo total", sem fundo próprio. */
export function BandStats({
  playtimeSecs,
  achievements,
  onOpenTotal,
}: {
  playtimeSecs: number;
  achievements?: { unlocked: number; total: number } | null;
  /** Presente: o "Tempo total" vira o botão das sessões. */
  onOpenTotal?: () => void;
}) {
  const t = useT();
  const Total = onOpenTotal ? "button" : "div";
  return (
    <div className="band-stats">
      {achievements && achievements.total > 0 && (
        <div className="band-stat" role="group" aria-label={t("grid.achievements", achievements)}>
          <span className="band-stat-lbl" aria-hidden>
            {t("stats.achievements")}
          </span>
          <b aria-hidden>
            {achievements.unlocked}
            <small>/{achievements.total}</small>
            {achievements.unlocked >= achievements.total && <AchievementStar label={t("stats.allAchievements")} />}
          </b>
        </div>
      )}
      <Total className="band-stat" {...(onOpenTotal && { type: "button" as const, onClick: onOpenTotal, title: t("sessions.view") })}>
        <span className="band-stat-lbl">{t("stats.total")}</span>
        <b>{formatPlaytime(playtimeSecs)}</b>
      </Total>
    </div>
  );
}
