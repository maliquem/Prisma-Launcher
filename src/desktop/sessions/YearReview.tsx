import type { CSSProperties } from "react";
import { useQueries } from "@tanstack/react-query";
import * as api from "../../data/api";
import { assetUrl } from "../../data/assets";
import { getLang, useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import {
  dayMonth,
  formatDuration,
  formatHours,
  sessionYears,
  yearRange,
  yearReview,
  type AfkMode,
} from "../../data/sessions";
import type { SessionRow } from "../../data/types";
import Button from "../../ui/Button";
import GeneratedCover from "../../ui/GeneratedCover";
import { ArrowLeftIcon } from "../../ui/icons";
import Segmented from "../../ui/Segmented";
import { useGameMap } from "./hooks";
import "./sessions.css";

const TOP = 5;

/** A retrospectiva de um ano: horas, os mais jogados e os recordes. Ocupa o lugar da aba. */
export default function YearReview({
  sessions,
  year,
  onYear,
  onBack,
  mode,
  now,
}: {
  /** A história inteira. */
  sessions: readonly SessionRow[];
  year: number;
  onYear: (year: number) => void;
  onBack: () => void;
  mode: AfkMode;
  now: number;
}) {
  const t = useT();
  const lang = getLang();
  const games = useGameMap();
  const name = (id: number) => games.get(id)?.name ?? t("sessions.unknownGame");
  const data = yearReview(sessions, year, mode, now);
  const years = sessionYears(sessions);
  const range = yearRange(year);

  // shortcut: uma consulta por jogo do ano; virar um comando só se passar de umas centenas de jogos.
  const events = useQueries({
    queries: data.games.map((g) => ({
      queryKey: keys.sessionEvents(g.gameId, range.from, range.to - 1),
      queryFn: () => api.sessionEvents(g.gameId, range.from, range.to - 1),
      staleTime: 5 * 60_000,
    })),
  });
  const counts = events.map((q) => q.data?.achievements.length ?? 0);
  const achievements = counts.reduce((a, b) => a + b, 0);
  // Platina do ano: o jogo está completo e alguma conquista dele saiu neste ano.
  const platinums = data.games.filter((g, i) => {
    const a = games.get(g.gameId)?.achievements;
    return counts[i] > 0 && a && a.total > 0 && a.unlocked === a.total;
  }).length;

  const hours = data.played / 3600;
  const month =
    data.topMonth === null ? null : new Date(data.topMonth * 1000).toLocaleDateString(lang, { month: "long" });
  const { longest, streak } = data;
  const records = [
    longest && {
      key: "longest",
      value: formatDuration(longest.secs),
      sub: `${name(longest.session.gameId)} · ${dayMonth(longest.session.startedAt, lang)}`,
    },
    streak.recordFrom !== null && {
      key: "streak",
      value: t("sessions.streakDays", { count: streak.record }),
      sub: t("sessions.year.range", {
        from: dayMonth(streak.recordFrom, lang),
        to: dayMonth(streak.recordTo ?? streak.recordFrom, lang),
      }),
    },
    {
      key: "achievements",
      value: events.some((q) => q.isLoading) ? "…" : String(achievements),
      sub: t("sessions.year.platinums", { count: platinums }),
    },
    { key: "newGames", value: String(data.newGames), sub: t("sessions.year.newGamesSub", { year }) },
    {
      key: "afk",
      value: formatDuration(data.afk),
      sub: t(mode === "discount" ? "sessions.year.afkDiscounted" : "sessions.year.afkApart"),
    },
  ].filter((r) => !!r);

  return (
    <div
      className="sess-year"
      data-testid="year-review"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        onBack();
      }}
    >
      <div className="sess-year-top">
        <Button variant="ghost" autoFocus onClick={onBack}>
          <ArrowLeftIcon /> {t("nav.sessions")}
        </Button>
        <span className="sess-label mono">{t("sessions.year.title")}</span>
        {years.length > 1 && (
          <Segmented<string>
            value={String(year)}
            label={t("sessions.year.pick")}
            onChange={(y) => onYear(Number(y))}
            options={[...years].reverse().map((y) => ({ value: String(y), label: String(y) }))}
          />
        )}
      </div>
      {/* A chave refaz a entrada quando o ano muda. */}
      <div className="sess-year-body" key={year}>
        <p className="sess-label mono">
          {t(year === new Date(now * 1000).getFullYear() ? "sessions.year.toDate" : "sessions.year.whole", { year })}
        </p>
        <h2 className="sess-year-big">
          {formatHours(data.played, lang)}
          <small> {t("sessions.year.hours", { count: Number(hours.toFixed(hours < 10 ? 1 : 0)) })}</small>
        </h2>
        <p className="sess-year-sub">
          {t("sessions.year.sub", {
            sessions: t("sessions.year.sessions", { count: data.count }),
            games: t("sessions.year.games", { count: data.games.length }),
            days: t("sessions.year.days", { count: data.days }),
          })}
          {month !== null && data.topHour !== null && ` ${t("sessions.year.favorite", { month, hour: data.topHour })}`}
        </p>
        <h3 className="sess-label mono">{t("sessions.year.top")}</h3>
        <ol className="sess-year-cards">
          {data.games.slice(0, TOP).map((g, i) => {
            const cover = assetUrl(games.get(g.gameId)?.coverThumb);
            return (
              <li key={g.gameId} style={{ "--i": i } as CSSProperties}>
                <div className="sess-year-cover" aria-hidden>
                  {cover ? <img src={cover} alt="" draggable={false} /> : <GeneratedCover name={name(g.gameId)} />}
                </div>
                <em className="mono" aria-hidden>
                  {i + 1}
                </em>
                <strong>{formatDuration(g.secs)}</strong>
                <span title={name(g.gameId)}>{name(g.gameId)}</span>
              </li>
            );
          })}
        </ol>
        <dl className="sess-year-records">
          {records.map((r, i) => (
            <div key={r.key} style={{ "--i": TOP + i } as CSSProperties}>
              <dt className="mono">{t(`sessions.year.${r.key}`)}</dt>
              <dd>
                {r.value}
                <small>{r.sub}</small>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
