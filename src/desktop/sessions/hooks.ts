import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import * as api from "../../data/api";
import { isGamePalette } from "../../data/color";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { dayStart, inRange, isoDate, periodRange, type CustomDates, type Period } from "../../data/sessions";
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
