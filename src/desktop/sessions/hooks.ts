import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import * as api from "../../data/api";
import { isGamePalette } from "../../data/color";
import { getLang, useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import {
  dayMonth,
  dayStart,
  formatDuration,
  inRange,
  isoDate,
  periodRange,
  sessionYears,
  yearRange,
  yearReview,
  type AfkMode,
  type CustomDates,
  type Period,
} from "../../data/sessions";
import type { GameSummary, SessionRow } from "../../data/types";
import { useErrorToast, useToast } from "../../ui/Toast";
import { useLibrary } from "../LibraryContext";

const nowSecs = () => Math.floor(Date.now() / 1000);

/** O agora em segundos, relido a cada meio minuto (a sessão em andamento cresce). */
export function useNow(): number {
  const [now, setNow] = useState(nowSecs);
  useEffect(() => {
    const h = setInterval(() => setNow(nowSecs()), 30_000);
    return () => clearInterval(h);
  }, []);
  return now;
}

/** Os jogos da biblioteca pelo id. */
export function useGameMap(): ReadonlyMap<number, GameSummary> {
  const { games } = useLibrary();
  return useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
}

/** Quantos jogos ganham a própria cor no gráfico; os outros saem na cor neutra. */
const COLORED = 12;

/** A primeira cor da paleta de cada jogo (a lista não traz a paleta: vem do detalhe). */
export function useGameColors(ids: readonly number[]): (id: number) => string {
  const wanted = ids.slice(0, COLORED);
  const queries = useQueries({
    queries: wanted.map((id) => ({
      queryKey: keys.game(id),
      queryFn: () => api.getGame(id),
      staleTime: 5 * 60_000,
    })),
  });
  return (id) => {
    const palette = queries[wanted.indexOf(id)]?.data?.palette;
    return isGamePalette(palette) ? palette[0] : "var(--text-2)";
  };
}

/** O período escolhido (3 meses de saída) e as datas do personalizado (últimos 30 dias). */
export function usePeriod() {
  const [period, setPeriod] = useState<Period>("3m");
  const [custom, setCustom] = useState<CustomDates>(() => ({
    from: isoDate(dayStart(nowSecs(), -29)),
    to: isoDate(nowSecs()),
  }));
  return { period, setPeriod, custom, setCustom };
}
export type PeriodState = ReturnType<typeof usePeriod>;

/** O intervalo do período e as sessões dele; `history` vem da mais nova à mais antiga. */
export function inPeriod(p: PeriodState, history: readonly SessionRow[], now: number) {
  const first = history.length ? history[history.length - 1].startedAt : null;
  const range = periodRange(p.period, now, first, p.custom);
  return { range, list: inRange(history, range) };
}

/** A retrospectiva de um ano com os recordes prontos para mostrar (janela e tela cheia). */
export function useYearReview(sessions: readonly SessionRow[], year: number, mode: AfkMode, now: number) {
  const t = useT();
  const lang = getLang();
  const games = useGameMap();
  const name = (id: number) => games.get(id)?.name ?? t("sessions.unknownGame");
  const data = yearReview(sessions, year, mode, now);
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

  return { data, years: sessionYears(sessions), month, records };
}

/** Pergunta onde salvar, grava o CSV e avisa com "Abrir pasta". */
export function useExportCsv(): (name: string, contents: () => string | Promise<string>) => Promise<void> {
  const t = useT();
  const { show } = useToast();
  const fail = useErrorToast();
  return useCallback(
    async (name, contents) => {
      try {
        const path = await api.pickCsvPath(name);
        if (path === null) return;
        const saved = await api.saveCsv(name, await contents(), path);
        show(t("sessions.exported", { path: saved }), {
          duration: 8000,
          action: { label: t("sessions.openFolder"), onClick: () => void api.revealFile(saved).catch(fail) },
        });
      } catch (e) {
        fail(e);
      }
    },
    [t, show, fail],
  );
}
