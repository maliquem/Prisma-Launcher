import { useEffect, useId, useRef, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { useSocialSave, useSocialSettings, useSocialStatus } from "../data/social/queries";
import type { Status } from "../data/social/types";
import Button from "../ui/Button";
import Segmented from "../ui/Segmented";
import { Avatar } from "./Avatar";
import { PencilIcon } from "./icons";
import { toAvatarPng } from "./photo";
import { myDot, photoOf } from "./presence";

export const STATUSES: Status[] = ["online", "away", "busy", "invisible"];
export const NAME_MAX = 32;
export const NOTE_MAX = 60;

/**
 * Meu perfil: foto, apelido, status e recado. Status e foto gravam na hora; apelido e recado,
 * no Salvar (Cancelar ou Esc descartam o texto).
 */
export function ProfileEditor({ onDone }: { onDone?: () => void }) {
  const t = useT();
  const save = useSocialSave();
  const me = useSocialStatus().data;
  const s = useSocialSettings().data;
  const file = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const noteId = useId();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const savedName = s?.name ?? "";
  const savedNote = s?.note ?? "";
  useEffect(() => setName(savedName), [savedName]);
  useEffect(() => setNote(savedNote), [savedNote]);

  if (!me?.nodeId || !s) return null;
  const status: Status = s.status ?? "online";
  const run = (p: Promise<unknown>) => {
    setErr("");
    return p.then(
      () => true,
      (e) => {
        setErr(errorText(e));
        return false;
      },
    );
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setErr("");
    try {
      await save({ avatar: await toAvatarPng(f) });
    } catch {
      setErr(t("social.profile.photoBad"));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };

  const submit = async () => {
    const n = name.trim();
    const patch: { name?: string; note?: string } = {};
    if (n && n !== savedName) patch.name = n;
    else if (!n) setName(savedName);
    if (note.trim() !== savedNote) patch.note = note.trim();
    if (Object.keys(patch).length && !(await run(save(patch)))) return;
    onDone?.();
  };

  return (
    <form
      className="prof"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="prof-ph">
        <Avatar id={me.nodeId} name={name || me.name} photo={photoOf(s.avatar)} size={96} presence={myDot(status)} />
        <div>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => file.current?.click()}>
            <PencilIcon />
            {t("social.profile.pickPhoto")}
          </Button>
          {s.avatar && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(save({ avatar: "" }))}>
              {t("social.profile.removePhoto")}
            </Button>
          )}
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            aria-label={t("social.profile.pickPhoto")}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
        </div>
      </div>

      <label className="flabel" htmlFor={nameId}>
        {t("social.profile.name")}
      </label>
      <div className="sfield">
        <input id={nameId} data-autofocus value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} />
      </div>

      <span className="flabel">
        {t("social.profile.status")}
      </span>
      <Segmented
        label={t("social.profile.status")}
        value={status}
        options={STATUSES.map((v) => ({
          value: v,
          label: (
            <>
              <i className="dot" data-k={v === "invisible" ? "off" : v === "online" ? "on" : v} aria-hidden />
              {t(`social.status.${v}`)}
            </>
          ),
        }))}
        onChange={(v) => void run(save({ status: v }))}
      />
      <p className="hint">
        {status === "busy" || status === "invisible" ? t(`social.status.${status}Hint`) : " "}
      </p>

      <label className="flabel" htmlFor={noteId}>
        {t("social.profile.note")}
      </label>
      <div className="sfield">
        <input
          id={noteId}
          value={note}
          maxLength={NOTE_MAX}
          placeholder={t("social.profile.notePh")}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      {err && (
        <p className="err-line" role="alert">
          {err}
        </p>
      )}
      <footer className="soc-foot">
        <Button variant="ghost" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button type="submit">{t("common.save")}</Button>
      </footer>
    </form>
  );
}
