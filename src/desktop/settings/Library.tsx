import { useState } from "react";
import { useActivity } from "../../data/activity";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useRefreshLibrary, useSetting } from "../../data/queries";
import { CornerButton } from "../../ui/Corners";
import Readout from "../../ui/Readout";
import { useToast } from "../../ui/Toast";
import { MODE_KEY } from "../LibraryContext";
import Choice from "./Choice";
import { useSave } from "./useSave";

export default function Library() {
  const t = useT();
  const toast = useToast();
  const save = useSave();
  const activity = useActivity();
  const refresh = useRefreshLibrary();
  const mode = useSetting(MODE_KEY, "grid").value === "detail" ? "detail" : "grid";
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
    <section className="set-section" aria-labelledby="set-library">
      <h2 id="set-library" className="set-title mono">
        {t("settings.library")}
      </h2>

      <div className="set-field">
        <div className="set-row">
          <CornerButton
            className="edit-btn edit-primary mono"
            aria-disabled={refreshing}
            onClick={onRefresh}
          >
            {refreshing ? t("settings.refreshingNow") : t("settings.refreshLibrary")}
          </CornerButton>
          {refreshing && activity.importing.length > 0 && (
            <Readout tone="dim">
              {t("settings.refreshingSources", { sources: activity.importing.join(", ") })}
            </Readout>
          )}
        </div>
        <p className="set-hint">{t("settings.refreshLibraryHint")}</p>
      </div>

      <div className="set-field">
        <div className="set-row">
          <CornerButton
            className="edit-btn mono"
            aria-disabled={achBusy}
            onClick={() => void onAchievements()}
          >
            {achBusy ? t("settings.achievementsBusy") : t("settings.refreshAchievements")}
          </CornerButton>
        </div>
        <p className="set-hint">{t("settings.refreshAchievementsHint")}</p>
        {achStarted && (
          <p className="set-hint" role="status">
            {t("settings.achievementsBackground")}
          </p>
        )}
      </div>

      <Choice
        label={t("settings.mode")}
        value={mode}
        options={(["grid", "detail"] as const).map((v) => ({
          value: v,
          label: t(`topbar.mode.${v}`),
        }))}
        onChange={(v) => save(MODE_KEY, v, mode)}
      />
    </section>
  );
}
