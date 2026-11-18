import { useState } from "react";
import * as api from "../../data/api";
import { guideUrl } from "../../data/guide";
import { AUTO_CHECK_KEY, checkNow, setPendingUpdate } from "../../data/updates";
import { useToast } from "../../ui/Toast";
import { errorText } from "../../data/errors";
import { getLang, LANGS, setLang, useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import { ANIM_OPEN_KEY, ANIM_TRANSITIONS_KEY, START_FULLSCREEN_KEY } from "../../data/screenMode";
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

/** Abertura e transições de tela cheia (ausente = ligadas). Desligadas, a troca é corte direto. */
export function MotionChecks() {
  const t = useT();
  const save = useSave();
  const open = useSetting(ANIM_OPEN_KEY, "true").value !== "false";
  const tr = useSetting(ANIM_TRANSITIONS_KEY, "true").value !== "false";
  const box = (key: string, on: boolean, label: string) => (
    <label className="edit-check">
      <input type="checkbox" checked={on} onChange={(e) => save(key, e.target.checked ? "true" : "false", on ? "true" : "false")} />
      <span>{label}</span>
    </label>
  );
  return (
    <div className="set-field">
      {box(ANIM_OPEN_KEY, open, t("settings.animOpen"))}
      {box(ANIM_TRANSITIONS_KEY, tr, t("settings.animTransitions"))}
      <p className="set-hint">{t("settings.animHint")}</p>
    </div>
  );
}

/** "Procurar atualizações automaticamente" (ausente = sim). */
export function AutoUpdateCheck() {
  const t = useT();
  const save = useSave();
  const on = useSetting(AUTO_CHECK_KEY, "true").value !== "false";
  return (
    <div className="set-field">
      <label className="edit-check">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => save(AUTO_CHECK_KEY, e.target.checked ? "true" : "false", on ? "true" : "false")}
        />
        <span>{t("settings.autoUpdate")}</span>
      </label>
    </div>
  );
}

/** "Procurar agora": abre o diálogo da atualização ou avisa que já está na mais nova. */
function CheckUpdatesNow() {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <div className="set-row">
      <Button
        className="edit-btn"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const found = await checkNow();
            if (found) setPendingUpdate(found);
            else toast.show(t("update.upToDate"));
          } catch (e) {
            toast.show(errorText(e), { tone: "error" });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? t("update.checking") : t("update.checkNow")}
      </Button>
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

      <MotionChecks />

      <Autostart />

      <AutoUpdateCheck />
      <CheckUpdatesNow />

      <CapturesFolder />

      <div className="set-field">
        <div className="set-row">
          <Button className="edit-btn" variant="outline" onClick={() => save(WELCOME_DONE_KEY, "false", "true")}>
            {t("settings.openWelcome")}
          </Button>
          <Button className="edit-btn" variant="outline" onClick={() => void api.openExternal(guideUrl())}>
            {t("common.guide")}
          </Button>
        </div>
      </div>
    </section>
  );
}
