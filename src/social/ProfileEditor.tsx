import { useEffect, useRef, useState } from "react";
import { errorText } from "../data/errors";
import { useT } from "../data/i18n";
import { useSocialSave, useSocialSettings, useSocialStatus } from "../data/social/queries";
import type { Status } from "../data/social/types";
import Segmented from "../ui/Segmented";
import { Avatar } from "./Avatar";
import { toAvatarPng } from "./photo";
import { myDot, photoOf } from "./presence";

export const STATUSES: Status[] = ["online", "away", "busy", "invisible"];
export const NAME_MAX = 32;
export const NOTE_MAX = 60;

/** Meu perfil: foto, apelido, status e recado. Cada campo grava sozinho (o status ao clicar, o texto ao sair). */
export function ProfileEditor() {
  const t = useT();
  const save = useSocialSave();
  const me = useSocialStatus().data;
  const s = useSocialSettings().data;
  const file = useRef<HTMLInputElement>(null);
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
  const fail = (e: unknown) => setErr(errorText(e));
  const run = (p: Promise<unknown>) => {
    setErr("");
    p.catch(fail);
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

  const enterBlurs = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  return (
    <div className="addf prof">
      <h2>{t("social.profile.title")}</h2>

      <div className="prof-photo">
        <Avatar id={me.nodeId} name={name || me.name} photo={photoOf(s.avatar)} size={88} presence={myDot(status)} />
        <div className="prof-photo-act">
          <button type="button" className="pill" disabled={busy} onClick={() => file.current?.click()}>
            {t("social.profile.pickPhoto")}
          </button>
          {s.avatar && (
            <button type="button" className="pill" disabled={busy} onClick={() => run(save({ avatar: "" }))}>
              {t("social.profile.removePhoto")}
            </button>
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

      <label className="prof-field">
        <span>{t("social.profile.name")}</span>
        <input
          autoFocus
          value={name}
          maxLength={NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={enterBlurs}
          onBlur={() => {
            const v = name.trim();
            if (!v) setName(savedName);
            else if (v !== savedName) run(save({ name: v }));
          }}
        />
      </label>

      <div className="prof-field">
        <span>{t("social.profile.status")}</span>
        <Segmented
          label={t("social.profile.status")}
          value={status}
          options={STATUSES.map((v) => ({ value: v, label: t(`social.status.${v}`) }))}
          onChange={(v) => run(save({ status: v }))}
        />
        {(status === "busy" || status === "invisible") && (
          <small className="prof-hint">{t(`social.status.${status}Hint`)}</small>
        )}
      </div>

      <label className="prof-field">
        <span>{t("social.profile.note")}</span>
        <input
          value={note}
          maxLength={NOTE_MAX}
          placeholder={t("social.profile.notePh")}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={enterBlurs}
          onBlur={() => note.trim() !== savedNote && run(save({ note: note.trim() }))}
        />
      </label>

      {err && (
        <p className="prof-err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}
