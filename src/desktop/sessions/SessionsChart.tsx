import type { CSSProperties } from "react";
import { getLang, useT } from "../../data/i18n";
import { bucketLabel, formatDuration, type Column } from "../../data/sessions";
import { STAGGER_MAX } from "../../ui/motion";
import "./sessions.css";

/**
 * Uma barra por coluna do período. Simples: secundária, com a de hoje na primária; empilhada
 * (`color`): uma fatia por jogo. Coluna sem jogo é um traço na cor da linha.
 */
export default function SessionsChart({
  columns,
  today = false,
  color,
  name,
  axis = false,
  label,
}: {
  columns: readonly Column[];
  /** A última coluna é hoje (semana e mês). */
  today?: boolean;
  /** Presente: empilha por jogo, com a cor de cada um. */
  color?: (gameId: number) => string;
  /** Nome do jogo, para a dica das colunas empilhadas. */
  name?: (gameId: number) => string;
  axis?: boolean;
  label?: string;
}) {
  const t = useT();
  const max = Math.max(...columns.map((c) => c.total), 1);
  const names = columns.map((c) => bucketLabel(c.bucket, getLang(), t));
  const last = columns.length - 1;
  const ends = [...new Set([0, Math.floor(columns.length / 2), last])].filter((i) => i >= 0);
  return (
    <>
      <div className="sessions-chart" role="img" aria-label={label ?? t("sessions.chart.label")} data-testid="sessions-chart">
        {columns.map((c, i) => {
          const tip = [
            t("sessions.chart.tip", {
              label: names[i],
              time: c.total ? formatDuration(c.total) : t("sessions.chart.none"),
            }),
            ...(color ? c.games.map((g) => `${name?.(g.gameId) ?? g.gameId}: ${formatDuration(g.secs)}`) : []),
          ].join("\n");
          const height = (secs: number, least: number) => `${Math.max(least, (100 * secs) / max)}%`;
          return (
            <div key={c.bucket.from} className="chart-col" title={tip} style={{ "--i": Math.min(i, STAGGER_MAX) } as CSSProperties}>
              {c.total === 0 ? (
                <i className="chart-bar" data-empty />
              ) : color ? (
                c.games.map((g) => (
                  <i key={g.gameId} className="chart-bar" style={{ height: height(g.secs, 2), background: color(g.gameId) }} />
                ))
              ) : (
                <i className="chart-bar" data-today={(today && i === last) || undefined} style={{ height: height(c.total, 4) }} />
              )}
            </div>
          );
        })}
      </div>
      {axis && (
        <div className="chart-axis" aria-hidden>
          {ends.map((i) => (
            <span key={i}>{today && i === last ? t("format.today") : names[i]}</span>
          ))}
        </div>
      )}
    </>
  );
}
