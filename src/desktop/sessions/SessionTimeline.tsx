import { openCapture, openExternal } from "../../data/api";
import { getLang, useT } from "../../data/i18n";
import { SESSIONS_UNTIL, useSessionEvents } from "../../data/queries";
import {
  afkSecs,
  dayMonth,
  endOf,
  formatDuration,
  isoTime,
  played,
  segments,
  type AfkMode,
} from "../../data/sessions";
import type { Capture, SessionRow } from "../../data/types";
import { ImageIcon, StarIcon } from "../../ui/icons";
import { useErrorToast } from "../../ui/Toast";
import { useLibrary } from "../LibraryContext";

/** Distância mínima (% da barra) entre dois rótulos, para um não cobrir o outro. */
const GAP_TICK = 12;
const GAP_TAG = 24;

/** Os que ficam, de uma lista de posições crescentes, sem dois mais perto que `min`. */
function spaced<T>(items: T[], at: (x: T) => number, min: number, taken: number[] = []): T[] {
  const used = [...taken];
  return items.filter((x) => {
    const p = at(x);
    if (used.some((u) => Math.abs(u - p) < min)) return false;
    used.push(p);
    return true;
  });
}

/**
 * A sessão numa barra: jogando na secundária, ausente listrado; em cima, as capturas e conquistas
 * do intervalo. Quem não enxerga recebe a lista dos trechos.
 */
export default function SessionTimeline({
  session: s,
  now,
  mode,
  gameName,
}: {
  session: SessionRow;
  now: number;
  mode: AfkMode;
  gameName: string;
}) {
  const t = useT();
  const lib = useLibrary();
  const fail = useErrorToast();
  const open = s.endedAt === null;
  const end = endOf(s, now);
  const length = Math.max(1, end - s.startedAt);
  const pct = (at: number) => (100 * (at - s.startedAt)) / length;
  // Aberta: o fim não entra na consulta, senão ela mudaria a cada meio minuto.
  const events = useSessionEvents(s.gameId, s.startedAt, s.endedAt ?? SESSIONS_UNTIL).data;
  const parts = segments(s, now);
  const gaps = parts.filter((p) => p.afk);

  const hours: number[] = [];
  const first = new Date(s.startedAt * 1000);
  first.setHours(first.getHours() + 1, 0, 0, 0);
  for (let at = first.getTime() / 1000; at < end; at += 3600) hours.push(at);
  const ticks = spaced(hours, pct, GAP_TICK, [0, 100]);
  const tags = spaced(gaps, (g) => pct((g.from + g.to) / 2), GAP_TAG);

  const openIt = (c: Capture) =>
    void (c.path ? openCapture(s.gameId, c.path) : openExternal(c.url ?? "")).catch(fail);
  const marks = [
    ...(events?.captures ?? []).map((c) => ({
      at: c.takenAt ?? 0,
      key: c.path ?? c.url ?? String(c.takenAt),
      title: t("sessions.tl.capture", { time: isoTime(c.takenAt ?? 0) }),
      icon: <ImageIcon />,
      onClick: () => openIt(c),
    })),
    ...(events?.achievements ?? []).map((a) => ({
      at: a.unlockedAt ?? 0,
      key: a.apiName,
      title: t("sessions.tl.achievement", { name: a.name, time: isoTime(a.unlockedAt ?? 0) }),
      icon: <StarIcon filled />,
      onClick: () => lib.openAchievements(s.gameId, a.apiName),
    })),
  ]
    .filter((m) => m.at >= s.startedAt && m.at <= end)
    .sort((a, b) => a.at - b.at);
  const afk = afkSecs(s, now);

  return (
    <div className="sess-tl" data-apart={mode === "apart" || undefined} data-testid="session-timeline">
      <div className="tl-track">
        {marks.length > 0 && (
          <div className="tl-events">
            {marks.map((m) => (
              <button
                key={m.key}
                type="button"
                className="tl-event"
                style={{ left: `${pct(m.at)}%` }}
                title={m.title}
                aria-label={m.title}
                onClick={m.onClick}
              >
                {m.icon}
              </button>
            ))}
          </div>
        )}
        <div className="tl-bar" data-open={open || undefined} aria-hidden>
          {gaps.map((g) => (
            <span key={g.from} className="tl-gap" style={{ left: `${pct(g.from)}%`, width: `${pct(g.to) - pct(g.from)}%` }} />
          ))}
        </div>
        <div className="tl-ticks" aria-hidden>
          <span data-edge="start">{isoTime(s.startedAt)}</span>
          {ticks.map((at) => (
            <span key={at} style={{ left: `${pct(at)}%` }}>
              {isoTime(at)}
            </span>
          ))}
          <span data-edge="end">{open ? t("sessions.now") : isoTime(end)}</span>
        </div>
        {tags.length > 0 && (
          <div className="tl-tags" aria-hidden>
            {tags.map((g) => (
              <span key={g.from} style={{ left: `clamp(56px, ${pct((g.from + g.to) / 2)}%, 100% - 56px)` }}>
                {t("sessions.tl.tag", { from: isoTime(g.from), to: isoTime(g.to) })}
                <br />
                {formatDuration(g.to - g.from)}
              </span>
            ))}
          </div>
        )}
      </div>
      <ul className="sr-only" aria-label={t("sessions.tl.label")}>
        {parts.map((p) => (
          <li key={p.from}>
            {t(p.afk ? "sessions.tl.segAfk" : "sessions.tl.segPlay", {
              from: isoTime(p.from),
              to: isoTime(p.to),
              time: formatDuration(p.to - p.from),
            })}
          </li>
        ))}
      </ul>
      {(gaps.length > 0 || marks.length > 0) && (
        <p className="tl-legend" aria-hidden>
          <span>
            <i /> {t("sessions.tl.playing")}
          </span>
          {gaps.length > 0 && (
            <span>
              <i data-afk /> {t("sessions.tl.afk")}
            </span>
          )}
          {marks.length > 0 && (
            <span>
              <StarIcon filled /> {t("sessions.tl.marks")}
            </span>
          )}
        </p>
      )}
      <p className="tl-caption">
        {t("sessions.tl.caption", {
          game: gameName,
          date: dayMonth(s.startedAt, getLang()),
          played: formatDuration(played(s, mode, now)),
        })}
        {" · "}
        {afk ? <span className="tl-afk">{t("sessions.tl.captionAfk", { time: formatDuration(afk) })}</span> : t("sessions.tl.noAfk")}
      </p>
      {s.note && <p className="tl-note">{s.note}</p>}
    </div>
  );
}
