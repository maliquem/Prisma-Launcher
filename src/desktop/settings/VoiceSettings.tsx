import { useEffect, useState } from "react";
import { useT } from "../../data/i18n";
import { useAudioDevices, useFriends, useSocialSave, useSocialSettings } from "../../data/social/queries";
import Button from "../../ui/Button";
import Choice from "./Choice";
import { Check, Row } from "./layout";
import type { HudCorner } from "../../data/social/types";

const CORNERS: HudCorner[] = ["tl", "tr", "bl", "br"];

/** Nome da tecla para mostrar: "KeyV" → "V", "Digit4" → "4", o resto como vem. */
export const keyLabel = (code: string) => code.replace(/^Key|^Digit/, "");

/** Voz: microfone, saída, voz contínua ou aperte-para-falar, DSP, boost e (em Amigos) volume por amigo. */
export function VoiceSettings({
  fail,
  showFriendVolumes = false,
  idPrefix = "social",
}: {
  fail(e: unknown): void;
  /** Mostra "Volume de cada amigo" (em Amigos; fora das Configurações gerais). */
  showFriendVolumes?: boolean;
  /** Prefixo dos IDs dos selects para evitar colisão entre telas. */
  idPrefix?: string;
}) {
  const t = useT();
  const save = useSocialSave();
  const s = useSocialSettings().data;
  const dev = useAudioDevices().data;
  const friends = (useFriends(showFriendVolumes).data ?? []).filter((f) => f.state === "friend");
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
  const device = (id: string, label: string, list: string[], value: string, key: "mic" | "speaker", hint?: string) => (
    <Row name={label} htmlFor={id} hint={hint}>
      <select id={id} className="field set-select" value={value} onChange={(e) => save({ [key]: e.target.value }).catch(fail)}>
        <option value="">{t("social.set.voiceDefault")}</option>
        {list.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
        {value && !list.includes(value) && <option value={value}>{value}</option>}
      </select>
    </Row>
  );

  return (
    <>
      {device(
        `${idPrefix}-mic`,
        t("social.set.voiceMic"),
        dev?.inputs ?? [],
        s.mic ?? "",
        "mic",
        (dev && !dev.echoCancel) || s.echoCancel === false ? t("social.voice.headphones") : undefined,
      )}
      {device(`${idPrefix}-speaker`, t("social.set.voiceSpeaker"), dev?.outputs ?? [], s.speaker ?? "", "speaker")}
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
        <Row data-sub name={t("social.set.voiceKeyName")}>
          <Button variant="outline" className="edit-btn" onClick={() => setCapturing(true)}>
            {capturing
              ? t("social.set.voiceKeyPress")
              : saved
                ? t("social.set.voiceKey", { key: keyLabel(saved) })
                : t("social.set.voiceKeyPick")}
          </Button>
        </Row>
      )}
      <Check
        label={t("social.set.voiceAec")}
        checked={s.echoCancel ?? true}
        onChange={(v) => save({ echoCancel: v }).catch(fail)}
        hint={t("social.set.voiceAecHint")}
      />
      <Check
        label={t("social.set.voiceNs")}
        checked={s.noiseSuppress ?? true}
        onChange={(v) => save({ noiseSuppress: v }).catch(fail)}
        hint={t("social.set.voiceNsHint")}
      />
      <Check label={t("social.set.voiceHud")} checked={!!s.hud} onChange={(v) => save({ hud: v }).catch(fail)} />
      {s.hud && (
        <Choice
          sub
          stack
          label={t("social.set.voiceHudCorner")}
          value={s.hudCorner ?? "tl"}
          options={CORNERS.map((c) => ({ value: c, label: t(`social.set.voiceHudCorner.${c}`) }))}
          onChange={(v) => save({ hudCorner: v }).catch(fail)}
        />
      )}
      <Row stack name={t("social.set.voiceBoostGroup")}>
        <VolumeRow
          name={t("social.set.voiceMaster")}
          value={s.masterVolume ?? 1}
          max={300}
          onCommit={(v) => save({ masterVolume: v }).catch(fail)}
        />
        <VolumeRow
          name={t("social.set.voiceMicGain")}
          value={s.micGain ?? 1}
          max={200}
          onCommit={(v) => save({ micGain: v }).catch(fail)}
        />
      </Row>
      {showFriendVolumes && friends.length > 0 && (
        <Row stack name={t("social.set.voiceVolumes")}>
          {friends.map((f) => (
            <VolumeRow
              key={f.nodeId}
              name={f.name}
              value={s.volumes?.[f.nodeId] ?? 1}
              max={300}
              muted={!!s.peerMutes?.[f.nodeId]}
              onToggleMute={(m) => save({ peerMutes: { [f.nodeId]: m } }).catch(fail)}
              onCommit={(v) => save({ volumes: { [f.nodeId]: v } }).catch(fail)}
            />
          ))}
        </Row>
      )}
    </>
  );
}

/** Volume com boost (0–300% ou 0–200%) e botão opcional de mudo local; grava ao soltar. */
function VolumeRow({
  name,
  value,
  max = 300,
  muted,
  onToggleMute,
  onCommit,
}: {
  name: string;
  value: number;
  max?: number;
  muted?: boolean;
  onToggleMute?: (muted: boolean) => void;
  onCommit(v: number): void;
}) {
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
        max={max}
        step={5}
        value={v}
        disabled={muted}
        aria-label={t("social.set.voiceVolumeOf", { name })}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="set-num">{muted ? "0%" : `${v}%`}</span>
      {onToggleMute && (
        <Button
          size="sm"
          variant={muted ? "solid" : "outline"}
          className="vol-mute-btn"
          onClick={(e) => {
            e.preventDefault();
            onToggleMute(!muted);
          }}
        >
          {t(muted ? "social.ctx.unmuteFriend" : "social.ctx.muteFriend")}
        </Button>
      )}
    </label>
  );
}
