import { useRef, useState, type KeyboardEvent } from "react";
import { getLang, useT } from "../../data/i18n";
import { afkSecs, formatDuration, isoTime, played, weekDayMonth, type AfkMode } from "../../data/sessions";
import type { SessionRow } from "../../data/types";
import Button from "../../ui/Button";

/** Linhas desenhadas por vez: "Tudo" pode ter milhares. */
const PAGE = 100;

/** As sessões do período; ↑ e ↓ trocam a escolhida. */
export default function SessionList({
  sessions,
  selected,
  onSelect,
  mode,
  now,
  game,
}: {
  sessions: readonly SessionRow[];
  selected: number | null;
  onSelect: (id: number) => void;
  mode: AfkMode;
  now: number;
  /** Presente: mostra a coluna do jogo, com o ponto na cor dele. */
  game?: { name: (id: number) => string; color: (id: number) => string };
}) {
  const t = useT();
  const body = useRef<HTMLTableSectionElement | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const shown = sessions.slice(0, limit);
  const current = shown.some((s) => s.id === selected) ? selected : (shown[0]?.id ?? null);

  function onKeyDown(e: KeyboardEvent) {
    const i = shown.findIndex((s) => s.id === current);
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: shown.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const s = shown[Math.max(0, Math.min(shown.length - 1, next))];
    onSelect(s.id);
    body.current?.querySelector<HTMLElement>(`[data-id="${s.id}"]`)?.focus();
  }

  return (
    <div className="sess-scroll">
      <table className="sess-table" role="grid" aria-label={t("sessions.list")}>
        <thead>
          <tr>
            {game && <th scope="col">{t("sessions.col.game")}</th>}
            <th scope="col">{t("sessions.col.date")}</th>
            <th scope="col">{t("sessions.col.start")}</th>
            <th scope="col">{t("sessions.col.end")}</th>
            <th scope="col">{t("sessions.col.played")}</th>
            <th scope="col">{t("sessions.col.afk")}</th>
            <th scope="col">
              <span className="sr-only">{t("sessions.manual")}</span>
            </th>
          </tr>
        </thead>
        <tbody ref={body} onKeyDown={onKeyDown}>
          {shown.map((s) => {
            const afk = afkSecs(s, now);
            return (
              <tr
                key={s.id}
                data-id={s.id}
                aria-selected={s.id === current}
                tabIndex={s.id === current ? 0 : -1}
                onClick={() => onSelect(s.id)}
              >
                {game && (
                  <td className="sess-game" title={game.name(s.gameId)}>
                    <i style={{ background: game.color(s.gameId) }} aria-hidden />
                    {game.name(s.gameId)}
                  </td>
                )}
                <td>{weekDayMonth(s.startedAt, getLang())}</td>
                <td>{isoTime(s.startedAt)}</td>
                <td>{s.endedAt === null ? t("sessions.now") : isoTime(s.endedAt)}</td>
                <td>{formatDuration(played(s, mode, now))}</td>
                <td className={afk ? "tl-afk" : "sess-dim"}>
                  {!afk ? "—" : mode === "discount" ? `(−${formatDuration(afk)})` : formatDuration(afk)}
                </td>
                <td className="sess-manual mono">{s.manual && t("sessions.manual")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sessions.length > limit && (
        <Button variant="outline" size="sm" className="sess-more" onClick={() => setLimit((n) => n + PAGE)}>
          {t("sessions.more")}
        </Button>
      )}
    </div>
  );
}
