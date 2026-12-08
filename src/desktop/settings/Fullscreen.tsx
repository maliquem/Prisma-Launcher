import { useEffect, useState } from "react";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import { OPEN_ON_CONTROLLER_KEY } from "../../data/screenMode";
import { GLYPH_PREFS, GLYPHS_KEY } from "../../tv/glyphs";
import { DEFAULT_VOLUME, parseVolume, playSound, SOUNDS_KEY, VOLUME_KEY } from "../../tv/sounds";
import { CLOCK_FORMAT_KEY, CLOCK_FORMATS, parseClockFormat } from "../../tv/ui/Clock";
import Button from "../../ui/Button";
import Choice from "./Choice";
import { Check, Row } from "./layout";
import { useSave } from "./useSave";

/** Abrir a tela cheia quando um controle conectar (ausente = não). Também serve à Boas-vindas. */
export function OpenOnControllerCheck() {
  const t = useT();
  const save = useSave();
  const on = useSetting(OPEN_ON_CONTROLLER_KEY, "false").value === "true";
  return (
    <Check
      label={t("settings.openOnController")}
      hint={t("settings.openOnControllerHint")}
      checked={on}
      onChange={(v) => save(OPEN_ON_CONTROLLER_KEY, String(v), String(on))}
    />
  );
}

/** Sons da tela cheia: liga (ausente = sim), "Ouvir" e o volume, gravado ao soltar o controle. */
export function TvSoundSettings() {
  const t = useT();
  const save = useSave();
  const on = useSetting(SOUNDS_KEY, "true").value !== "false";
  const saved = parseVolume(useSetting(VOLUME_KEY, String(DEFAULT_VOLUME)).value);
  const [volume, setVolume] = useState(saved);
  useEffect(() => setVolume(saved), [saved]);
  const commit = () => {
    if (volume !== saved) save(VOLUME_KEY, String(volume), String(saved));
  };
  return (
    <>
      <Check
        label={t("settings.tvSounds")}
        hint={t("settings.tvSoundsHint")}
        checked={on}
        onChange={(v) => save(SOUNDS_KEY, String(v), String(on))}
        extra={
          <Button className="edit-btn" variant="ghost" onClick={() => void playSound("confirm", volume)}>
            {t("settings.tvSoundsPlay")}
          </Button>
        }
      />
      <Row data-sub name={t("settings.tvSoundsVolume")} htmlFor="tv-volume">
        <input
          id="tv-volume"
          className="set-range"
          type="range"
          min={0}
          max={100}
          step={5}
          value={volume}
          disabled={!on}
          onChange={(e) => setVolume(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        <span className="set-num">{volume}%</span>
      </Row>
    </>
  );
}

/** Formato do relógio na barra superior da tela cheia (24h ou AM/PM). */
export function ClockFormatChoice() {
  const t = useT();
  const save = useSave();
  const value = parseClockFormat(useSetting(CLOCK_FORMAT_KEY, "24h").value);
  return (
    <Choice
      label={t("settings.tvClockFormat")}
      hint={t("settings.tvClockFormatHint")}
      value={value}
      options={CLOCK_FORMATS.map((v) => ({ value: v, label: t(`settings.tvClockFormat.${v}`) }))}
      onChange={(v) => save(CLOCK_FORMAT_KEY, v, value)}
    />
  );
}

/** Que desenho os botões têm na tela cheia e no overlay, seguido do formato do relógio. */
export function GlyphsChoice() {
  const t = useT();
  const save = useSave();
  const saved = useSetting(GLYPHS_KEY, "auto").value;
  const value = GLYPH_PREFS.find((v) => v === saved) ?? "auto";
  return (
    <>
      <Choice
        label={t("settings.tvGlyphs")}
        hint={t("settings.tvGlyphsHint")}
        value={value}
        options={GLYPH_PREFS.map((v) => ({ value: v, label: t(`settings.tvGlyphs.${v}`) }))}
        onChange={(v) => save(GLYPHS_KEY, v, value)}
      />
      <ClockFormatChoice />
    </>
  );
}
