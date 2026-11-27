import { useMemo, useRef, useState, type CSSProperties } from "react";
import { assetUrl } from "../../data/assets";
import { getLang, useT } from "../../data/i18n";
import { useAfkMode, useSessions } from "../../data/queries";
import {
  allFileName,
  formatDuration,
  gameFileName,
  periodFileName,
  ranking,
  sessionYears,
  toCsv,
} from "../../data/sessions";
import type { GameSummary } from "../../data/types";
import Button from "../../ui/Button";
import LoadError from "../../ui/LoadError";
import Skeleton from "../../ui/Skeleton";
import { useLibrary } from "../LibraryContext";
import { normalize } from "../library";
import { inPeriod, useExportCsv, useGameColors, useGameMap, useNow, usePeriod } from "./hooks";
import SessionsView from "./SessionsView";
import YearReview from "./YearReview";
import "../../ui/fields.css";
import "./sessions.css";

/** Aba Sessões: os jogos à esquerda, as sessões de todos (ou do escolhido) à direita. */
export default function SessionsPage({ initialId = null }: { initialId?: number | null }) {
  const t = useT();
  const lib = useLibrary();
  const games = useGameMap();
  const q = useSessions(null);
  const all = useMemo(() => q.data ?? [], [q.data]);
  const now = useNow();
  const mode = useAfkMode();
  const period = usePeriod();
  const exportCsv = useExportCsv();
  const [picked, setPicked] = useState<number | null>(initialId);
  const [query, setQuery] = useState("");
  const [year, setYear] = useState<number | null>(null);
  // Voltando da retrospectiva, o foco retorna ao botão que a abriu.
  const cameBack = useRef(false);

  const ranked = ranking(inPeriod(period, all, now).list, mode, now);
  const color = useGameColors(ranked.map((g) => g.gameId));

  if (q.isLoading || lib.isLoading) {
    return (
      <div className="sess-page">
        <div className="sess-loading">
          <Skeleton height={420} />
        </div>
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="sess-page">
        <LoadError className="sess-loading" error={q.error} onRetry={() => void q.refetch()} />
      </div>
    );
  }

  const game = picked === null ? undefined : games.get(picked);
  const gameId = game?.id ?? null;
  const history = gameId === null ? all : all.filter((s) => s.gameId === gameId);
  const { range, list } = inPeriod(period, history, now);
  const years = sessionYears(all);

  if (year !== null) {
    const back = () => {
      cameBack.current = true;
      setYear(null);
    };
    return <YearReview sessions={all} year={year} onYear={setYear} onBack={back} mode={mode} now={now} />;
  }

  // Quem busca vê qualquer jogo da biblioteca; sem busca, só quem tem sessão.
  const wanted = normalize(query.trim());
  const matches = (g: GameSummary) => !wanted || normalize(g.name).includes(wanted);
  const played = ranked.flatMap((r) => {
    const g = games.get(r.gameId);
    return g && matches(g) ? [{ g, secs: r.secs }] : [];
  });
  const inRankedIds = new Set(ranked.map((r) => r.gameId));
  const withSessions = new Set(all.map((s) => s.gameId));
  const idle = lib.games
    .filter((g) => !inRankedIds.has(g.id) && (wanted ? matches(g) : withSessions.has(g.id)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const thisYear = new Date(now * 1000).getFullYear();
  const reviewYear = years.includes(thisYear) ? thisYear : years[0];

  const row = (g: GameSummary, i: number, secs?: number) => {
    const icon = assetUrl(g.iconThumb ?? g.coverThumb);
    return (
      <li key={g.id} style={{ "--i": i } as CSSProperties}>
        <button type="button" className="sess-row" aria-pressed={g.id === gameId} onClick={() => setPicked(g.id)}>
          <span className="sess-row-icon">{icon && <img src={icon} alt="" draggable={false} />}</span>
          <strong title={g.name}>{g.name}</strong>
          {secs !== undefined && (
            <>
              <span className="sess-row-time">{formatDuration(secs)}</span>
              <i style={{ width: `${(100 * secs) / (ranked[0]?.secs || 1)}%`, background: color(g.id) }} aria-hidden />
            </>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="sess-page">
      <aside className="sess-games">
        <h1>{t("nav.sessions")}</h1>
        <input
          className="field"
          type="search"
          value={query}
          placeholder={t("sessions.search")}
          aria-label={t("sessions.search")}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              setQuery("");
            }
          }}
        />
        <div className="sess-games-scroll">
          <button type="button" className="sess-row sess-row-all" aria-pressed={gameId === null} onClick={() => setPicked(null)}>
            <strong>{t("sessions.allGames")}</strong>
            <span className="sess-row-time">{formatDuration(ranked.reduce((sum, r) => sum + r.secs, 0))}</span>
          </button>
          {played.length > 0 && (
            <>
              <h2 className="sess-label mono">{t("sessions.inPeriod")}</h2>
              <ul>{played.map((p, i) => row(p.g, i, p.secs))}</ul>
            </>
          )}
          {idle.length > 0 && (
            <>
              <h2 className="sess-label mono">{t("sessions.outOfPeriod")}</h2>
              <ul>{idle.map((g, i) => row(g, played.length + i))}</ul>
            </>
          )}
          {wanted !== "" && played.length + idle.length === 0 && <p className="sess-dim">{t("sessions.noMatch")}</p>}
        </div>
      </aside>
      <section className="sess-main" aria-label={game?.name ?? t("sessions.allGames")}>
        <header className="sess-main-head">
          <div>
            <h2>{game?.name ?? t("sessions.allGames")}</h2>
            <p>
              {game
                ? game.platforms.join(" · ") || t(`source.${game.source}`)
                : t("sessions.gamesInPeriod", { count: ranked.length })}
            </p>
          </div>
          {gameId === null && reviewYear !== undefined && (
            <Button
              variant="ghost"
              ref={(el) => {
                if (el && cameBack.current) {
                  cameBack.current = false;
                  el.focus();
                }
              }}
              onClick={() => setYear(reviewYear)}
            >
              {t("sessions.review", { year: reviewYear })}
            </Button>
          )}
          <Button
            disabled={list.length === 0}
            onClick={() =>
              void exportCsv(
                game
                  ? gameFileName(game.name, getLang())
                  : period.period === "all"
                    ? allFileName(now, getLang())
                    : periodFileName(period.period, range, getLang()),
                () => toCsv(list, games, getLang(), mode, now),
              )
            }
          >
            {t("sessions.export")}
          </Button>
        </header>
        <SessionsView
          key={gameId ?? "all"}
          history={history}
          gameId={gameId}
          period={period}
          now={now}
          mode={mode}
        />
      </section>
    </div>
  );
}
