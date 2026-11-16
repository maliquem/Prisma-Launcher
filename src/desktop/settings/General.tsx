import { getLang, LANGS, setLang, useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import { START_FULLSCREEN_KEY } from "../../data/screenMode";
import { ON_CLOSE_KEY, ON_CLOSE_VALUES, parseOnClose } from "../../data/window";
import Button from "../../ui/Button";
import Autostart from "./Autostart";
import CapturesFolder from "./CapturesFolder";
import Choice from "./Choice";
import { useSave } from "./useSave";

export const LANG_KEY = "lang";
export const TRAY_KEY = "tray.on_launch";
/** Valores de cada escolha desta aba (o modo TV usa os mesmos). */
export const GENERAL_OPTIONS = { lang: LANGS, onClose: ON_CLOSE_VALUES, startFullscreen: ["0", "1"] } as const;

export const AUTO_UPDATE_KEY = "updates.auto_check";
export const WELCOME_DONE_KEY = "welcome.done";

/** Idioma: troca a tela na hora. Também na boas-vindas. */
export function LanguageChoice() {
  const t = useT();
  const save = useSave();
  const lang = getLang();
  return (
    <Choice
      label={t("settings.language")}
      value={lang}
      options={GENERAL_OPTIONS.lang.map((v) => ({ value: v, label: t(`settings.language.${v}`) }))}
      onChange={(v) => {
        setLang(v);
        save(LANG_KEY, v, lang);
      }}
    />
  );
}

export function OnCloseChoice() {
  const t = useT();
  const save = useSave();
  const onClose = parseOnClose(useSetting(ON_CLOSE_KEY, "ask").value);
  return (
    <Choice
      label={t("settings.onClose")}
      value={onClose}
      options={GENERAL_OPTIONS.onClose.map((v) => ({ value: v, label: t(`settings.onClose.${v}`) }))}
      onChange={(v) => save(ON_CLOSE_KEY, v, onClose)}
      hint={t("settings.onCloseHint")}
    />
  );
}

export function StartFullscreenChoice() {
  const t = useT();
  const save = useSave();
  const startTv = useSetting(START_FULLSCREEN_KEY, "0").value === "1";
  return (
    <Choice
      label={t("settings.startFullscreen")}
      value={startTv ? "1" : "0"}
      options={GENERAL_OPTIONS.startFullscreen.map((v) => ({ value: v, label: t(`settings.startFullscreen.${v}`) }))}
      onChange={(v) => save(START_FULLSCREEN_KEY, v, startTv ? "1" : "0")}
    />
  );
}

/** "Procurar atualizações automaticamente" (ausente = sim). */
export function AutoUpdateCheck() {
  const t = useT();
  const save = useSave();
  const on = useSetting(AUTO_UPDATE_KEY, "true").value !== "false";
  return (
    <div className="set-field">
      <label className="edit-check">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => save(AUTO_UPDATE_KEY, e.target.checked ? "true" : "false", on ? "true" : "false")}
        />
        <span>{t("settings.autoUpdate")}</span>
      </label>
    </div>
  );
}

export default function General() {
  const t = useT();
  const save = useSave();
  const tray = useSetting(TRAY_KEY, "true").value !== "false";

  return (
    <section className="set-section" aria-labelledby="set-general">
      <h2 id="set-general" className="set-title">
        {t("settings.general")}
      </h2>

      <LanguageChoice />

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

      <OnCloseChoice />

      <StartFullscreenChoice />

      <Autostart />

      <AutoUpdateCheck />

      <CapturesFolder />

      <div className="set-field">
        <div className="set-row">
          <Button className="edit-btn" onClick={() => save(WELCOME_DONE_KEY, "false", "true")}>
            {t("settings.openWelcome")}
          </Button>
        </div>
      </div>
    </section>
  );
}
