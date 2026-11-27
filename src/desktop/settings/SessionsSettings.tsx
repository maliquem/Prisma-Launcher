import * as api from "../../data/api";
import { getLang, useT } from "../../data/i18n";
import { SESSIONS_UNTIL, useAfkMode, useGames, useSetting } from "../../data/queries";
import { allFileName, SESSION_KEYS, toCsv } from "../../data/sessions";
import Button from "../../ui/Button";
import { useExportCsv } from "../sessions/hooks";
import Choice from "./Choice";
import { Check, Group, Row } from "./layout";
import { useSave } from "./useSave";

const MINUTES = ["5", "10", "15", "30"] as const;

/** Grupo "Sessões de jogo": a detecção de ausência (AFK) e o CSV com todos os jogos. */
export default function SessionsSettings() {
  const t = useT();
  const save = useSave();
  const afk = useSetting(SESSION_KEYS.afk, "on").value !== "off";
  const minutes = useSetting(SESSION_KEYS.minutes, "10").value;
  const mode = useAfkMode();
  const background = useSetting(SESSION_KEYS.background, "off").value === "on";
  const games = useGames().data;
  const exportCsv = useExportCsv();
  const onOff = (v: boolean) => (v ? "on" : "off");

  function exportAll() {
    const now = Math.floor(Date.now() / 1000);
    const lang = getLang();
    void exportCsv(allFileName(now, lang), async () => {
      const sessions = await api.sessionsList(0, SESSIONS_UNTIL, null);
      return toCsv(sessions, new Map((games ?? []).map((g) => [g.id, g])), lang, mode, now);
    });
  }

  return (
    <Group title={t("settings.grp.sessions")}>
      <Check
        label={t("settings.afk")}
        hint={t("settings.afkHint")}
        checked={afk}
        onChange={(v) => save(SESSION_KEYS.afk, onOff(v), onOff(afk))}
      />
      {/* As três dependem do AFK: recuam e apagam com ele desligado. */}
      <Choice
        sub
        disabled={!afk}
        label={t("settings.afkMinutes")}
        hint={t("settings.afkMinutesHint")}
        value={minutes}
        options={MINUTES.map((v) => ({ value: v, label: t("settings.minutes", { n: v }) }))}
        onChange={(v) => save(SESSION_KEYS.minutes, v, minutes)}
      />
      <Choice
        sub
        disabled={!afk}
        label={t("settings.afkMode")}
        hint={t("settings.afkModeHint")}
        value={mode}
        options={(["discount", "apart"] as const).map((v) => ({ value: v, label: t(`settings.afkMode.${v}`) }))}
        onChange={(v) => save(SESSION_KEYS.mode, v, mode)}
      />
      <Check
        sub
        disabled={!afk}
        label={t("settings.afkBackground")}
        hint={t("settings.afkBackgroundHint")}
        checked={background}
        onChange={(v) => save(SESSION_KEYS.background, onOff(v), onOff(background))}
      />
      <Row name={t("settings.row.exportSessions")} hint={t("settings.exportSessionsHint")}>
        <Button variant="outline" className="edit-btn" onClick={exportAll}>
          {t("settings.exportSessionsBtn")}
        </Button>
      </Row>
    </Group>
  );
}
