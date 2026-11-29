import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ensureContrast, isHex } from "../../data/color";
import { useT } from "../../data/i18n";
import { keys } from "../../data/keys";
import { useSetting } from "../../data/queries";
import {
  COLOR_CHROME_KEY,
  COLOR_MODE_KEY,
  CUSTOM_PALETTE,
  DEFAULT_PRESET,
  NEUTRAL_TONES,
  NEUTRAL_TONE_KEY,
  PALETTE_KEY,
  PRESETS,
  PRIMARY_KEY,
  SECONDARY_KEY,
  TERTIARY_KEY,
  paletteId,
  resolveTheme,
  useThemeInputs,
} from "../../data/theme";
import { THEME_KEY, parseTheme } from "../../data/settings";
import Tooltip from "../../ui/Tooltip";
import Choice from "./Choice";
import { MotionChecks } from "./General";
import { Category, Check, Group, Row } from "./layout";
import { useSave } from "./useSave";

/** Valores de cada escolha desta aba (o modo TV usa os mesmos). */
export const APPEARANCE_OPTIONS = {
  theme: ["system", "light", "dark"],
  tone: NEUTRAL_TONES,
  colorMode: ["mine", "game"],
} as const;

const ROLES = [
  { role: "primary", key: PRIMARY_KEY },
  { role: "secondary", key: SECONDARY_KEY },
  { role: "tertiary", key: TERTIARY_KEY },
] as const;

function hexOr(v: string | null | undefined, fallback: string): string {
  if (!isHex(v)) return fallback;
  const s = v.trim().toLowerCase();
  return s.startsWith("#") ? s : `#${s}`;
}

/**
 * Seletor de cor. O arrasto só pré-visualiza (`input`); a gravação vem uma vez, quando o seletor
 * solta o valor (`change`) ou perde o foco. Assim nenhuma cor do meio do caminho chega ao núcleo,
 * e gravações fora de ordem não deixam uma cor diferente da escolhida.
 */
function ColorInput({
  id,
  value,
  onPreview,
  onCommit,
}: {
  id: string;
  value: string;
  onPreview: (v: string) => void;
  onCommit: (v: string, previous: string) => void;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  /** Valor gravado quando o arrasto começou; `null` fora de um arrasto. */
  const start = useRef<string | null>(null);
  const latest = useRef({ value, onPreview, onCommit });
  latest.current = { value, onPreview, onCommit };

  // Fora de um arrasto, o campo segue o valor gravado (outra paleta, rollback de erro).
  useEffect(() => {
    const el = ref.current;
    if (el && start.current === null && el.value !== value) el.value = value;
  }, [value]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onInput = () => {
      if (start.current === null) start.current = latest.current.value;
      latest.current.onPreview(el.value);
    };
    const finish = (from: string) => {
      start.current = null;
      if (el.value !== from) latest.current.onCommit(el.value, from);
    };
    const onChange = () => finish(start.current ?? latest.current.value);
    const onBlur = () => {
      if (start.current !== null) finish(start.current);
    };
    el.addEventListener("input", onInput);
    el.addEventListener("change", onChange);
    el.addEventListener("blur", onBlur);
    return () => {
      el.removeEventListener("input", onInput);
      el.removeEventListener("change", onChange);
      el.removeEventListener("blur", onBlur);
    };
  }, []);

  return <input ref={ref} id={id} type="color" defaultValue={value} />;
}

export default function Appearance() {
  const t = useT();
  const save = useSave();
  const qc = useQueryClient();
  const { settings, systemDark } = useThemeInputs();
  const theme = parseTheme(useSetting(THEME_KEY, "system").value);
  const toneRaw = useSetting(NEUTRAL_TONE_KEY, "neutral").value;
  const tone = NEUTRAL_TONES.find((x) => x === toneRaw) ?? "neutral";
  const colorMode = useSetting(COLOR_MODE_KEY, "mine").value === "game" ? "game" : "mine";
  const chrome = useSetting(COLOR_CHROME_KEY, "false").value === "true";

  const palette = settings[PALETTE_KEY] ?? "";
  const isCustom = palette === CUSTOM_PALETTE;
  const activePreset = PRESETS.find((p) => p.id === paletteId(palette)) ?? DEFAULT_PRESET;
  const bg = resolveTheme(settings, systemDark)["--bg"];

  const current = (role: (typeof ROLES)[number]["role"], key: string) =>
    isCustom ? hexOr(settings[key], DEFAULT_PRESET[role]) : activePreset[role];

  function pickCustom() {
    if (isCustom) return;
    // Começa das cores que a usuária já vê, para não haver salto.
    for (const { role, key } of ROLES) save(key, activePreset[role], settings[key] ?? "");
    save(PALETTE_KEY, CUSTOM_PALETTE, palette);
  }

  return (
    <Category id="appearance" title={t("settings.appearance")}>
      <Group title={t("settings.grp.theme")}>
        <Choice
          label={t("settings.theme")}
          value={theme}
          options={APPEARANCE_OPTIONS.theme.map((v) => ({
            value: v,
            label: t(`settings.theme.${v}`),
          }))}
          onChange={(v) => save(THEME_KEY, v, theme)}
        />

        <Row name={t("settings.palette")}>
          <div className="set-swatches" role="group" aria-label={t("settings.palette")}>
            {PRESETS.map((p) => {
              const name = t(`settings.palette.${p.id}`);
              return (
                <Tooltip key={p.id} content={name}>
                  <button
                    type="button"
                    aria-label={name}
                    aria-pressed={!isCustom && activePreset.id === p.id}
                    className="set-swatch"
                    style={{
                      background: `conic-gradient(${p.primary} 0 120deg, ${p.secondary} 0 240deg, ${p.tertiary} 0)`,
                    }}
                    onClick={() => save(PALETTE_KEY, p.id, palette)}
                  />
                </Tooltip>
              );
            })}
            <Tooltip content={t("settings.palette.custom")}>
              <button
                type="button"
                aria-label={t("settings.palette.custom")}
                aria-pressed={isCustom}
                className="set-swatch"
                data-custom
                onClick={pickCustom}
              />
            </Tooltip>
          </div>
        </Row>

        {isCustom && (
          <Row stack name={t("settings.palette.custom")}>
            <div className="set-custom">
              {ROLES.map(({ role, key }) => {
                const value = current(role, key);
                const adjusted = ensureContrast(value, bg);
                return (
                  <div key={role} className="set-color">
                    <label className="set-color-name" htmlFor={`color-${role}`}>
                      {t(`settings.color.${role}`)}
                    </label>
                    <ColorInput
                      id={`color-${role}`}
                      value={value}
                      onPreview={(v) => qc.setQueryData(keys.setting(key), v)}
                      onCommit={(v, previous) => save(key, v, previous)}
                    />
                    <span className="set-hex">{value}</span>
                    {adjusted !== value && (
                      <span className="set-adjusted" data-testid={`adjusted-${role}`}>
                        <i style={{ background: adjusted }} aria-hidden />
                        <span>{t("settings.color.adjusted", { color: adjusted })}</span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </Row>
        )}

        <Choice
          label={t("settings.tone")}
          value={tone}
          options={APPEARANCE_OPTIONS.tone.map((v) => ({ value: v, label: t(`settings.tone.${v}`) }))}
          onChange={(v) => save(NEUTRAL_TONE_KEY, v, tone)}
        />
      </Group>

      <Group title={t("settings.grp.gameColor")}>
        <Choice
          label={t("settings.colorMode")}
          value={colorMode}
          options={APPEARANCE_OPTIONS.colorMode.map((v) => ({
            value: v,
            label: t(`settings.colorMode.${v}`),
          }))}
          hint={t("settings.colorMode.hint")}
          onChange={(v) => save(COLOR_MODE_KEY, v, colorMode)}
        />
        <Check
          sub
          label={t("settings.colorChrome")}
          hint={t("settings.colorChrome.hint")}
          checked={chrome}
          disabled={colorMode !== "game"}
          onChange={(v) => save(COLOR_CHROME_KEY, v ? "true" : "false", chrome ? "true" : "false")}
        />
      </Group>

      <Group title={t("settings.grp.motion")}>
        <MotionChecks />
      </Group>
    </Category>
  );
}
