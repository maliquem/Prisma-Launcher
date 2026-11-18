import { useEffect, useState } from "react";
import { useT } from "../../data/i18n";
import { useAudioDevices, useFriends, useSocialSettings } from "../../data/social/queries";
import Button from "../../ui/Button";
import Choice from "./Choice";
import { useSocialSave } from "./SocialSettings";
import type { HudCorner } from "../../data/social/types";

const CORNERS: HudCorner[] = ["tl", "tr", "bl", "br"];

/** Nome da tecla para mostrar: "KeyV" → "V", "Digit4" → "4", o resto como vem. */
export const keyLabel = (code: string) => code.replace(/^Key|^Digit/, "");

/** Voz: microfone, saída, voz contínua ou aperte-para-falar, e o volume de cada amigo. */
export function VoiceSettings({ fail }: { fail(e: unknown): void }) {
  const t = useT();
  const save = useSocialSave();
  const s = useSocialSettings().data;
  const dev = useAudioDevices().data;
  const friends = (useFriends().data ?? []).filter((f) => f.state === "friend");
  const saved = s?.pttKey ?? "";
  const [ptt, setPtt] = useState(!!saved);
  const [capturing, setCapturing] = useState(false);
  useEffect(() => setPtt(!!saved), [saved]);

  useEffect(() => {
    if (!capturing) return;
    // Na fase de captura e sem propagar: o Esc que cancela não fecha as Configurações. Tab segue andando.
    const on = (e: KeyboardEvent) => {
      if (e.code === "Tab") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setCapturing(false);
      if (e.code !== "Escape") save({ pttKey: e.code }).catch(fail);
    };
    window.addEventListener("keydown", on, { capture: true });
    return () => window.removeEventListener("keydown", on, { capture: true });
  }, [capturing, save, fail]);

  if (!s) return null;
  const device = (id: string, label: string, list: string[], value: string, key: "mic" | "speaker") => (
    <div className="set-field">
      <label className="set-label mono" htmlFor={id}>
        {label}
      </label>
      <div className="set-row">
        <select id={id} value={value} onChange={(e) => save({ [key]: e.target.value }).catch(fail)}>
          <option value="">{t("social.set.voiceDefault")}</option>
          {list.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
          {value && !list.includes(value) && <option value={value}>{value}</option>}
        </select>
      </div>
    </div>
  );

  return (
    <>
      <h3 className="set-sub">{t("social.set.voice")}</h3>
      {device("social-mic", t("social.set.voiceMic"), dev?.inputs ?? [], s.mic ?? "", "mic")}
      {device("social-speaker", t("social.set.voiceSpeaker"), dev?.outputs ?? [], s.speaker ?? "", "speaker")}
      {dev && !dev.echoCancel && <p className="set-hint">{t("social.voice.headphones")}</p>}
      <Choice
        label={t("social.set.voiceMode")}
        value={ptt ? "ptt" : "open"}
        options={[
          { value: "open", label: t("social.set.voiceOpen") },
          { value: "ptt", label: t("social.set.voicePtt") },
        ]}
        onChange={(v) => {
          setPtt(v === "ptt");
          if (v === "open" && saved) save({ pttKey: "" }).catch(fail);
          if (v === "ptt" && !saved) setCapturing(true);
        }}
        hint={ptt ? t("social.set.voicePttHint") : undefined}
      />
      {ptt && (
        <div className="set-field">
          <div className="set-row">
            <Button variant="outline" className="edit-btn" onClick={() => setCapturing(true)}>
              {capturing
                ? t("social.set.voiceKeyPress")
                : saved
                  ? t("social.set.voiceKey", { key: keyLabel(saved) })
                  : t("social.set.voiceKeyPick")}
            </Button>
          </div>
        </div>
      )}
      <div className="set-field">
        <label className="edit-check">
          <input type="checkbox" checked={!!s.hud} onChange={(e) => save({ hud: e.target.checked }).catch(fail)} />
          <span>{t("social.set.voiceHud")}</span>
        </label>
      </div>
      {s.hud && (
        <Choice
          label={t("social.set.voiceHudCorner")}
          value={s.hudCorner ?? "tl"}
          options={CORNERS.map((c) => ({ value: c, label: t(`social.set.voiceHudCorner.${c}`) }))}
          onChange={(v) => save({ hudCorner: v }).catch(fail)}
        />
      )}
      {friends.length > 0 && (
        <div className="set-field">
          <span className="set-label mono">{t("social.set.voiceVolumes")}</span>
          {friends.map((f) => (
            <VolumeRow
              key={f.nodeId}
              name={f.name}
              value={s.volumes?.[f.nodeId] ?? 1}
              onCommit={(v) => save({ volumes: { [f.nodeId]: v } }).catch(fail)}
            />
          ))}
        </div>
      )}
    </>
  );
}

/** Volume de um amigo, de 0 a 200%; grava quando solta o controle (não a cada passo). */
function VolumeRow({ name, value, onCommit }: { name: string; value: number; onCommit(v: number): void }) {
  const t = useT();
  const [v, setV] = useState(Math.round(value * 100));
  useEffect(() => setV(Math.round(value * 100)), [value]);
  const commit = () => v !== Math.round(value * 100) && onCommit(v / 100);
  return (
    <label className="set-row vol-row">
      <span>{name}</span>
      <input
        type="range"
        min={0}
        max={200}
        step={5}
        value={v}
        aria-label={t("social.set.voiceVolumeOf", { name })}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="mono">{v}%</span>
    </label>
  );
}
