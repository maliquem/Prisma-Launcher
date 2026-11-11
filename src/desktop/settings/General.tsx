import { getLang, LANGS, setLang, useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import Choice from "./Choice";
import { useSave } from "./useSave";

export const LANG_KEY = "lang";
export const TRAY_KEY = "tray.on_launch";

export default function General() {
  const t = useT();
  const save = useSave();
  const tray = useSetting(TRAY_KEY, "true").value !== "false";
  const lang = getLang();

  return (
    <section className="set-section" aria-labelledby="set-general">
      <h2 id="set-general" className="set-title mono">
        {t("settings.general")}
      </h2>

      <Choice
        label={t("settings.language")}
        value={lang}
        options={LANGS.map((v) => ({ value: v, label: t(`settings.language.${v}`) }))}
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
    </section>
  );
}
