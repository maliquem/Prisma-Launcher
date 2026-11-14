import type { CSSProperties } from "react";
import { formatPlaytime } from "../../data/format";
import { getLang, useT } from "../../data/i18n";
import type { SessionInfo } from "../../data/types";
import { dayStarts, last30Days } from "./sessions";

/**
 * 30 barras, uma por dia: secundária; hoje na primária; dia sem jogo é um traço na cor da linha.
 * Crescem de baixo, uma depois da outra (`--i` × `--stagger-bar`).
 */
export default function SessionsChart({ sessions }: { sessions: readonly SessionInfo[] }) {
  const t = useT();
  const now = Math.floor(Date.now() / 1000);
  const totals = last30Days(sessions, now);
  const starts = dayStarts(now);
  const max = Math.max(...totals, 1);
  return (
    <div
      className="sessions-chart"
      role="img"
      aria-label={t("chart.label")}
      data-testid="sessions-chart"
    >
      {totals.map((secs, i) => (
        <div
          key={starts[i]}
          className="chart-col"
          title={t("chart.day", {
            date: new Date(starts[i] * 1000).toLocaleDateString(getLang()),
            time: formatPlaytime(secs),
          })}
        >
          <i
            className="chart-bar"
            data-today={i === totals.length - 1}
            data-empty={secs === 0}
            style={
              {
                "--i": i,
                ...(secs === 0 ? {} : { height: `${Math.max(4, (100 * secs) / max)}%` }),
              } as CSSProperties
            }
          />
        </div>
      ))}
    </div>
  );
}
