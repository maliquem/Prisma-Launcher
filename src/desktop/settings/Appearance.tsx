import { ensureContrast, isHex } from "../../data/color";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import {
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
  resolveTheme,
  useThemeInputs,
} from "../../data/theme";
import { THEME_KEY, parseTheme } from "../../data/settings";
import Choice from "./Choice";
import { useSave } from "./useSave";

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

export default function Appearance() {
  const t = useT();
  const save = useSave();
  const { settings, systemDark } = useThemeInputs();
  const theme = parseTheme(useSetting(THEME_KEY, "system").value);
  const toneRaw = useSetting(NEUTRAL_TONE_KEY, "neutral").value;
  const tone = NEUTRAL_TONES.find((x) => x === toneRaw) ?? "neutral";
  const colorMode = useSetting(COLOR_MODE_KEY, "mine").value === "game" ? "game" : "mine";

  const palette = settings[PALETTE_KEY] ?? "";
  const isCustom = palette === CUSTOM_PALETTE;
  const activePreset = PRESETS.find((p) => p.id === palette) ?? DEFAULT_PRESET;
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
    <section className="set-section" aria-labelledby="set-appearance">
      <h2 id="set-appearance" className="set-title mono">
        {t("settings.appearance")}
      </h2>

      <Choice
        label={t("settings.theme")}
        value={theme}
        options={(["system", "light", "dark"] as const).map((v) => ({
          value: v,
          label: t(`settings.theme.${v}`),
        }))}
        onChange={(v) => save(THEME_KEY, v, theme)}
      />

      <div className="set-field">
        <span className="set-label mono" id="lbl-palette">
          {t("settings.palette")}
        </span>
        <div className="set-swatches" role="radiogroup" aria-labelledby="lbl-palette">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={!isCustom && activePreset.id === p.id}
              className="set-swatch mono tx-color"
              onClick={() => save(PALETTE_KEY, p.id, palette)}
            >
              <span className="set-dots" aria-hidden>
                <i style={{ background: p.primary }} />
                <i style={{ background: p.secondary }} />
                <i style={{ background: p.tertiary }} />
              </span>
              {t(`settings.palette.${p.id}`)}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={isCustom}
            className="set-swatch mono tx-color"
            onClick={pickCustom}
          >
            {t("settings.palette.custom")}
          </button>
        </div>
      </div>

      {isCustom && (
        <div className="set-custom">
          {ROLES.map(({ role, key }) => {
            const value = current(role, key);
            const adjusted = ensureContrast(value, bg);
            return (
              <div key={role} className="set-color">
                <label className="set-label mono" htmlFor={`color-${role}`}>
                  {t(`settings.color.${role}`)}
                </label>
                <input
                  id={`color-${role}`}
                  type="color"
                  value={value}
                  onChange={(e) => save(key, e.target.value, value)}
                />
                <span className="set-hex mono">{value}</span>
                {adjusted !== value && (
                  <span className="set-adjusted" data-testid={`adjusted-${role}`}>
                    <i style={{ background: adjusted }} aria-hidden />
                    <span className="mono">{t("settings.color.adjusted", { color: adjusted })}</span>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Choice
        label={t("settings.tone")}
        value={tone}
        options={NEUTRAL_TONES.map((v) => ({ value: v, label: t(`settings.tone.${v}`) }))}
        onChange={(v) => save(NEUTRAL_TONE_KEY, v, tone)}
      />

      <Choice
        label={t("settings.colorMode")}
        value={colorMode}
        options={(["mine", "game"] as const).map((v) => ({
          value: v,
          label: t(`settings.colorMode.${v}`),
        }))}
        hint={t("settings.colorMode.hint")}
        onChange={(v) => save(COLOR_MODE_KEY, v, colorMode)}
      />
    </section>
  );
}
