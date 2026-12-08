import { useState } from "react";
import { useActivity } from "../../data/activity";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useRefreshLibrary, useSetting } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { MODE_KEY } from "../LibraryContext";
import CapturesFolder from "./CapturesFolder";
import Choice from "./Choice";
import IgnoredGames from "./IgnoredGames";
import SessionsSettings from "./SessionsSettings";
import { Category, Check, Group, Row } from "./layout";
import { useSave } from "./useSave";

/** Valores de cada escolha desta aba (o modo TV usa os mesmos). */
export const LIBRARY_OPTIONS = { mode: ["grid", "detail"] } as const;

export default function Library() {
  const t = useT();
  const toast = useToast();
  const save = useSave();
  const activity = useActivity();
  const refresh = useRefreshLibrary();
  const mode = useSetting(MODE_KEY, "grid").value === "detail" ? "detail" : "grid";
  const importRl = useSetting("sources.import_recomp_launcher", "true").value !== "false";
  const [achBusy, setAchBusy] = useState(false);
  const [achStarted, setAchStarted] = useState(false);

  const refreshing = refresh.isPending || activity.refreshing;

  function onRefresh() {
    if (refreshing) return;
    refresh.mutate(undefined, {
      onError: (e) => toast.show(errorText(e), { tone: "error" }),
    });
  }

  async function onAchievements() {
    if (achBusy) return;
    setAchBusy(true);
    try {
      await api.refreshAchievements(null);
      setAchStarted(true);
    } catch (e) {
      toast.show(errorText(e), { tone: "error" });
    } finally {
      setAchBusy(false);
    }
  }

  return (
    <Category id="library" title={t("settings.library")}>
      <Group title={t("settings.grp.display")}>
        <Choice
          label={t("settings.mode")}
          value={mode}
          options={LIBRARY_OPTIONS.mode.map((v) => ({
            value: v,
            label: t(`topbar.mode.${v}`),
          }))}
          onChange={(v) => save(MODE_KEY, v, mode)}
        />
      </Group>

      <Group title={t("settings.grp.refresh")}>
        <Check
          label={t("settings.row.importRecompLauncher")}
          hint={t("settings.importRecompLauncherHint")}
          checked={importRl}
          onChange={(v) => {
            void api
              .setSetting("sources.import_recomp_launcher", v ? "true" : "false")
              .then(() => {
                save("sources.import_recomp_launcher", v ? "true" : "false", importRl ? "true" : "false");
                if (!refreshing) onRefresh();
              })
              .catch((e) => toast.show(errorText(e), { tone: "error" }));
          }}
        />
        <Row
          name={t("settings.row.refreshLibrary")}
          hint={
            refreshing && activity.importing.length > 0
              ? t("settings.refreshingSources", { sources: activity.importing.join(", ") })
              : t("settings.refreshLibraryHint")
          }
        >
          <Button variant="outline" className="edit-btn" aria-disabled={refreshing} onClick={onRefresh}>
            {refreshing ? t("settings.refreshingNow") : t("settings.refreshLibraryBtn")}
          </Button>
        </Row>
        <Row
          name={t("settings.row.refreshAchievements")}
          hint={
            <>
              {t("settings.refreshAchievementsHint")}
              {achStarted && (
                <span className="set-status" role="status">
                  {" "}
                  {t("settings.achievementsBackground")}
                </span>
              )}
            </>
          }
        >
          <Button variant="outline" className="edit-btn" aria-disabled={achBusy} onClick={() => void onAchievements()}>
            {achBusy ? t("settings.achievementsBusy") : t("settings.refreshAchievementsBtn")}
          </Button>
        </Row>
      </Group>

      <Group title={t("settings.grp.captures")}>
        <CapturesFolder />
      </Group>

      <SessionsSettings />

      <IgnoredGames />
    </Category>
  );
}
