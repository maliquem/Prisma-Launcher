import { useState } from "react";
import * as api from "../../data/api";
import { guideUrl } from "../../data/guide";
import { AUTO_CHECK_KEY, checkNow, setPendingUpdate } from "../../data/updates";
import { useToast } from "../../ui/Toast";
import { errorText } from "../../data/errors";
import { getLang, LANGS, setLang, useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import { ANIM_OPEN_KEY, ANIM_TRANSITIONS_KEY, START_FULLSCREEN_KEY, WELCOME_DONE_KEY } from "../../data/screenMode";
import { ON_CLOSE_KEY, ON_CLOSE_VALUES, parseOnClose } from "../../data/window";
import Button from "../../ui/Button";
import Autostart from "./Autostart";
import Choice from "./Choice";
import { GlyphsChoice, OpenOnControllerCheck, TvSoundSettings } from "./Fullscreen";
import OverlaySettings from "./Overlay";
import Storage from "./Storage";
import { Category, Check, Group, Row } from "./layout";
import { useSave } from "./useSave";

export const LANG_KEY = "lang";
export const TRAY_KEY = "tray.on_launch";
/** Bloqueador de anúncios do navegador interno (ausente = ligado); o Rust lê a mesma chave. */
export const ADBLOCK_KEY = "browser.adblock";
/** Valores de cada escolha desta aba (o modo TV usa os mesmos). */
export const GENERAL_OPTIONS = { lang: LANGS, onClose: ON_CLOSE_VALUES, startFullscreen: ["0", "1"] } as const;

export { WELCOME_DONE_KEY };

/** Bloqueador de anúncios do navegador interno. Também na boas-vindas. */
export function AdblockCheck() {
  const t = useT();
  const save = useSave();
  const adblock = useSetting(ADBLOCK_KEY, "true").value !== "false";
  return (
    <Check
      label={t("settings.adblock")}
      hint={t("settings.adblockHint")}
      checked={adblock}
      onChange={(v) => save(ADBLOCK_KEY, v ? "true" : "false", adblock ? "true" : "false")}
    />
  );
}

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
  const box = (key: string, on: boolean, label: string, hint?: string) => (
    <Check
      label={label}
      hint={hint}
      checked={on}
      onChange={(v) => save(key, v ? "true" : "false", on ? "true" : "false")}
    />
  );
  return (
    <>
      {box(ANIM_OPEN_KEY, open, t("settings.animOpen"))}
      {box(ANIM_TRANSITIONS_KEY, tr, t("settings.animTransitions"), t("settings.animHint"))}
    </>
  );
}

/** "Procurar atualizações automaticamente" (ausente = sim). */
export function AutoUpdateCheck() {
  const t = useT();
  const save = useSave();
  const on = useSetting(AUTO_CHECK_KEY, "true").value !== "false";
  return (
    <Check
      label={t("settings.autoUpdate")}
      checked={on}
      onChange={(v) => save(AUTO_CHECK_KEY, v ? "true" : "false", on ? "true" : "false")}
    />
  );
}

/** "Procurar agora": abre o diálogo da atualização ou avisa que já está na mais nova. */
function CheckUpdatesNow() {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Row name={t("settings.row.checkNow")} hint={t("settings.row.checkNowHint")}>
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
    </Row>
  );
}

export default function General() {
  const t = useT();
  const save = useSave();
  const tray = useSetting(TRAY_KEY, "true").value !== "false";

  return (
    <Category id="general" title={t("settings.general")}>
      <Group title={t("settings.language")}>
        <LanguageChoice />
      </Group>

      <Group title={t("settings.grp.startClose")}>
        <StartFullscreenChoice />
        <Autostart />
        <OnCloseChoice />
        <Check
          label={t("settings.tray")}
          hint={t("settings.trayHint")}
          checked={tray}
          onChange={(v) => save(TRAY_KEY, v ? "true" : "false", tray ? "true" : "false")}
        />
      </Group>

      <Group title={t("settings.grp.fullscreen")}>
        <OpenOnControllerCheck />
        <TvSoundSettings />
        <GlyphsChoice />
      </Group>

      <Group title={t("settings.grp.browser")}>
        <AdblockCheck />
      </Group>

      <Group title={t("settings.grp.overlay")}>
        <OverlaySettings />
      </Group>

      <Group title={t("settings.grp.storage")}>
        <Storage />
      </Group>

      <Group title={t("settings.grp.updates")}>
        <AutoUpdateCheck />
        <CheckUpdatesNow />
      </Group>

      <Group title={t("settings.grp.help")}>
        <Row name={t("settings.row.welcome")} hint={t("settings.row.welcomeHint")}>
          <Button className="edit-btn" variant="outline" onClick={() => save(WELCOME_DONE_KEY, "false", "true")}>
            {t("settings.openWelcome")}
          </Button>
          <Button className="edit-btn" variant="outline" onClick={() => void api.openExternal(guideUrl())}>
            {t("common.guide")}
          </Button>
        </Row>
      </Group>
    </Category>
  );
}
