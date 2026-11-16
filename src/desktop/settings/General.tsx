import { getLang, LANGS, setLang, useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import { START_FULLSCREEN_KEY } from "../../data/screenMode";
import { ON_CLOSE_KEY, ON_CLOSE_VALUES, parseOnClose } from "../../data/window";
import Autostart from "./Autostart";
import CapturesFolder from "./CapturesFolder";
import Choice from "./Choice";
import { useSave } from "./useSave";

export const LANG_KEY = "lang";
export const TRAY_KEY = "tray.on_launch";
/** Valores de cada escolha desta aba (o modo TV usa os mesmos). */
export const GENERAL_OPTIONS = { lang: LANGS, onClose: ON_CLOSE_VALUES, startFullscreen: ["0", "1"] } as const;

export default function General() {
  const t = useT();
  const save = useSave();
  const tray = useSetting(TRAY_KEY, "true").value !== "false";
  const onClose = parseOnClose(useSetting(ON_CLOSE_KEY, "ask").value);
  const startTv = useSetting(START_FULLSCREEN_KEY, "0").value === "1";
  const lang = getLang();

  return (
    <section className="set-section" aria-labelledby="set-general">
      <h2 id="set-general" className="set-title">
        {t("settings.general")}
      </h2>

      <Choice
        label={t("settings.language")}
        value={lang}
        options={GENERAL_OPTIONS.lang.map((v) => ({ value: v, label: t(`settings.language.${v}`) }))}
        onChange={(v) => {
          setLang(v);
          save(LANG_KEY, v, lang);
        }}
      />

      <div className="set-field">
        <label className="edit-check">
          <input
            type="checkbox"
            checked={tray}
            onChange={(e) =>
              save(TRAY_KEY, e.target.checked ? "true" : "false", tray ? "true" : "false")
            }
          />
          <span>{t("settings.tray")}</span>
        </label>
        <p className="set-hint">{t("settings.trayHint")}</p>
      </div>

      <Choice
        label={t("settings.onClose")}
        value={onClose}
        options={GENERAL_OPTIONS.onClose.map((v) => ({ value: v, label: t(`settings.onClose.${v}`) }))}
        onChange={(v) => save(ON_CLOSE_KEY, v, onClose)}
        hint={t("settings.onCloseHint")}
      />

      <Choice
        label={t("settings.startFullscreen")}
        value={startTv ? "1" : "0"}
        options={GENERAL_OPTIONS.startFullscreen.map((v) => ({ value: v, label: t(`settings.startFullscreen.${v}`) }))}
        onChange={(v) => save(START_FULLSCREEN_KEY, v, startTv ? "1" : "0")}
      />

      <Autostart />

      <CapturesFolder />
    </section>
  );
}
