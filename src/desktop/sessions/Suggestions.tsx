import { useId, useState, type FormEvent } from "react";
import { AnimatePresence } from "motion/react";
import { getLang, useT } from "../../data/i18n";
import { useSetSetting, useSetting } from "../../data/queries";
import {
  dayMonth,
  formatDuration,
  heatmap,
  records,
  SESSION_KEYS,
  streak,
  weekGoal,
  type AfkMode,
} from "../../data/sessions";
import type { SessionRow } from "../../data/types";
import Button from "../../ui/Button";
import ProgressRing from "../../ui/ProgressRing";
import { useErrorToast } from "../../ui/Toast";
import DialogFrame from "../edit/DialogFrame";

/** Segunda a domingo, no idioma da tela (5/1/2026 foi uma segunda). */
const weekDays = (lang: string) =>
  Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 5 + i).toLocaleDateString(lang, { weekday: "short" }));

/** Sequência, recordes, meta da semana e mapa de calor, sobre a história inteira. */
export default function Suggestions({
  sessions,
  mode,
  now,
  gameName,
}: {
  sessions: readonly SessionRow[];
  mode: AfkMode;
  now: number;
  /** Presente na visão de todos os jogos: diz de quem é a sessão mais longa. */
  gameName?: (id: number) => string;
}) {
  const t = useT();
  const lang = getLang();
  const goalSetting = useSetting(SESSION_KEYS.goal, "").value;
  const [editing, setEditing] = useState(false);
  const run = streak(sessions, now);
  const best = records(sessions, mode, now);
  const goal = weekGoal(sessions, mode, now, Number(goalSetting));
  const heat = heatmap(sessions, mode, now);
  const max = Math.max(...heat.flat(), 1);
  const days = weekDays(lang);
  const month = (at: number) => new Date(at * 1000).toLocaleDateString(lang, { month: "long", year: "numeric" });

  return (
    <div className="sess-extra">
      <section>
        <h4 className="sess-label mono">{t("sessions.streak")}</h4>
        <b className="sess-big">{t("sessions.streakDays", { count: run.current })}</b>
        <p>{t("sessions.streakSub", { record: run.record })}</p>
      </section>
      <section>
        <h4 className="sess-label mono">{t("sessions.records")}</h4>
        <dl className="sess-records">
          {best.longest && (
            <div>
              <dt>{t("sessions.rec.longest")}</dt>
              <dd>
                {formatDuration(best.longest.secs)} ·{" "}
                {gameName ? gameName(best.longest.session.gameId) : dayMonth(best.longest.session.startedAt, lang)}
              </dd>
            </div>
          )}
          {best.bestDay && (
            <div>
              <dt>{t("sessions.rec.bestDay")}</dt>
              <dd>
                {formatDuration(best.bestDay.secs)} · {dayMonth(best.bestDay.from, lang)}
              </dd>
            </div>
          )}
          {best.bestMonth && (
            <div>
              <dt>{t("sessions.rec.bestMonth")}</dt>
              <dd>
                {month(best.bestMonth.from)} · {formatDuration(best.bestMonth.secs)}
              </dd>
            </div>
          )}
        </dl>
      </section>
      <section>
        <h4 className="sess-label mono">{t("sessions.goal")}</h4>
        {goal ? (
          <div className="sess-goal">
            <ProgressRing value={goal.ratio} />
            <div>
              <p>
                {t("sessions.goalOf", { played: formatDuration(goal.played), goal: formatDuration(goal.goal) })}
                <br />
                {goal.left > 0 ? t("sessions.goalLeft", { time: formatDuration(goal.left) }) : t("sessions.goalDone")}
              </p>
              <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                {t("sessions.goalEdit")}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {t("sessions.goalSet")}
          </Button>
        )}
      </section>
      <section className="sess-heat-box">
        <h4 className="sess-label mono">{t("sessions.heat")}</h4>
        <div className="sess-heat" role="img" aria-label={t("sessions.heat")}>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="sess-hour">
              {h % 3 ? "" : h}
            </span>
          ))}
          {heat.map((row, d) => [
            <span key={days[d]}>{days[d]}</span>,
            ...row.map((min, h) => (
              <i
                key={`${d}-${h}`}
                style={{ background: `color-mix(in srgb, var(--secondary) ${Math.round((100 * min) / max)}%, var(--surface-2))` }}
                title={t("sessions.heatCell", { day: days[d], hour: h, time: formatDuration(min * 60) })}
              />
            )),
          ])}
        </div>
      </section>
      <AnimatePresence>
        {editing && <GoalDialog secs={Number(goalSetting)} saved={goalSetting} onClose={() => setEditing(false)} />}
      </AnimatePresence>
    </div>
  );
}

function GoalDialog({ secs, saved, onClose }: { secs: number; saved: string; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const set = useSetSetting();
  const fail = useErrorToast();
  const [hours, setHours] = useState(secs > 0 ? String(secs / 3600) : "");
  const [error, setError] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(hours.replace(",", "."));
    // A semana tem 168 horas; vazio tira a meta.
    if (hours.trim() && !(n > 0 && n <= 168)) return setError(true);
    const value = hours.trim() ? String(Math.round(n * 3600)) : "";
    if (value === saved) return onClose();
    set.mutate({ key: SESSION_KEYS.goal, value }, { onSuccess: onClose, onError: fail });
  }

  return (
    <DialogFrame title={t("sessions.goal")} onClose={onClose} testId="session-goal">
      <form className="sess-form" onSubmit={submit} noValidate>
        <div className="sess-field">
          <label className="mono" htmlFor={id}>
            {t("sessions.goalHours")}
          </label>
          <input
            id={id}
            className="field field-num"
            inputMode="decimal"
            value={hours}
            aria-invalid={error || undefined}
            aria-describedby={`${id}-hint`}
            onChange={(e) => {
              setHours(e.target.value);
              setError(false);
            }}
          />
          <p className={error ? "err-text" : "dialog-note"} id={`${id}-hint`} role={error ? "alert" : undefined}>
            {t(error ? "sessions.goalError" : "sessions.goalHint")}
          </p>
        </div>
        <div className="edit-actions">
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" disabled={set.isPending}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}
