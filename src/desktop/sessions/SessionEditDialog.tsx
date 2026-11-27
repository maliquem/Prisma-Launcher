import { useId, useState, type FormEvent } from "react";
import { errorText } from "../../data/errors";
import { getLang, useT } from "../../data/i18n";
import { useSessionAdd, useSessionDelete, useSessionEdit } from "../../data/queries";
import { dayStart, isoDate, isoTime, localTime, weekDayMonth } from "../../data/sessions";
import type { SessionRow } from "../../data/types";
import Button from "../../ui/Button";
import { useErrorToast } from "../../ui/Toast";
import { useConfirm } from "../edit/ConfirmDialog";
import DialogFrame from "../edit/DialogFrame";

/** Pergunta e apaga uma sessão; `dialog` vai no JSX de quem chama. */
export function useDeleteSession(gameName: string) {
  const t = useT();
  const [confirm, dialog] = useConfirm();
  const remove = useSessionDelete();
  const fail = useErrorToast();
  async function ask(s: SessionRow, done?: () => void) {
    const ok = await confirm({
      title: t("sessions.form.deleteTitle"),
      message: t("sessions.form.deleteMessage", {
        game: gameName,
        date: weekDayMonth(s.startedAt, getLang()),
        start: isoTime(s.startedAt),
      }),
      confirmLabel: t("common.delete"),
    });
    if (ok) remove.mutate(s.id, { onSuccess: done, onError: fail });
  }
  return [ask, dialog] as const;
}

/**
 * Adiciona uma sessão à mão ou muda uma registrada: data, início, fim e nota. Campo que não
 * mudou mantém o horário exato (com os segundos) que estava gravado.
 */
export default function SessionEditDialog({
  gameId,
  gameName,
  session,
  onClose,
}: {
  gameId: number;
  gameName: string;
  /** Ausente: sessão nova. */
  session?: SessionRow;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const add = useSessionAdd();
  const edit = useSessionEdit();
  const [ask, askDialog] = useDeleteSession(gameName);
  const end = session?.endedAt ?? null;
  const [date, setDate] = useState(() => isoDate(session?.startedAt ?? Date.now() / 1000));
  const [from, setFrom] = useState(() => (session ? isoTime(session.startedAt) : ""));
  const [to, setTo] = useState(() => (end === null ? "" : isoTime(end)));
  const [nextDay, setNextDay] = useState(() => !!session && end !== null && isoDate(session.startedAt) !== isoDate(end));
  const [note, setNote] = useState(session?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const title = t(session ? "sessions.form.editTitle" : "sessions.form.addTitle", { game: gameName });
  // O fim antes do início só vale no dia seguinte; a caixa aparece quando pode ser isso.
  const wraps = !!from && !!to && to <= from;

  function times(): [number, number] | null {
    const a = localTime(date, from);
    const b = localTime(date, to);
    if (a === null || b === null) return null;
    const start = session && date === isoDate(session.startedAt) && from === isoTime(session.startedAt) ? session.startedAt : a;
    const later = nextDay && wraps ? dayStart(b, 1) + (b - dayStart(b)) : b;
    const same =
      session && end !== null && date === isoDate(session.startedAt) && to === isoTime(end) &&
      nextDay === (isoDate(session.startedAt) !== isoDate(end));
    return [start, same ? end : later];
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const range = times();
    if (!range) return setError(t("sessions.form.missing"));
    const [startedAt, endedAt] = range;
    if (endedAt <= startedAt) return setError(t("error.session_end_before_start"));
    setError(null);
    const text = note.trim() || null;
    const opts = { onSuccess: onClose, onError: (err: unknown) => setError(errorText(err, t)) };
    if (session) edit.mutate({ id: session.id, startedAt, endedAt, note: text }, opts);
    else add.mutate({ gameId, startedAt, endedAt, note: text }, opts);
  }

  const field = (key: string, type: "date" | "time", value: string, set: (v: string) => void, invalid = false) => (
    <div className="sess-field">
      <label className="mono" htmlFor={`${id}-${key}`}>
        {t(`sessions.form.${key}`)}
      </label>
      <input
        id={`${id}-${key}`}
        className="field"
        type={type}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
        onChange={(e) => {
          set(e.target.value);
          setError(null);
        }}
      />
    </div>
  );

  return (
    <>
      <DialogFrame title={title} onClose={onClose} testId="session-edit">
        <form className="sess-form" onSubmit={submit} noValidate>
          {field("date", "date", date, setDate)}
          <div className="sess-times">
            {field("start", "time", from, setFrom)}
            {field("end", "time", to, setTo, error !== null)}
          </div>
          {wraps && (
            <label className="edit-check">
              <input
                type="checkbox"
                checked={nextDay}
                onChange={(e) => {
                  setNextDay(e.target.checked);
                  setError(null);
                }}
              />
              <span>{t("sessions.form.nextDay")}</span>
            </label>
          )}
          {error !== null && (
            <p className="err-text" id={`${id}-error`} role="alert">
              {error}
            </p>
          )}
          <div className="sess-field">
            <label className="mono" htmlFor={`${id}-note`}>
              {t("sessions.form.note")}
            </label>
            <textarea id={`${id}-note`} className="field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="edit-actions">
            {session && (
              <Button variant="outline" className="sess-left" onClick={() => void ask(session, onClose)}>
                {t("sessions.form.delete")}
              </Button>
            )}
            <Button variant="outline" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={add.isPending || edit.isPending}>
              {t(session ? "common.save" : "sessions.add")}
            </Button>
          </div>
        </form>
      </DialogFrame>
      {askDialog}
    </>
  );
}
