import { useState } from "react";
import { useActivity } from "../../data/activity";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useRefreshLibrary, useSetting } from "../../data/queries";
import Button from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { MODE_KEY } from "../LibraryContext";
import Choice from "./Choice";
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
      <h2 id="set-library" className="set-title">
        {t("settings.library")}
      </h2>

      <div className="set-field">
        <div className="set-row">
          <Button
            variant="outline"
            className="edit-btn"
            aria-disabled={refreshing}
            onClick={onRefresh}
          >
            {refreshing ? t("settings.refreshingNow") : t("settings.refreshLibrary")}
          </Button>
          {refreshing && activity.importing.length > 0 && (
            <span className="label" data-tone="dim">
              {t("settings.refreshingSources", { sources: activity.importing.join(", ") })}
            </span>
          )}
        </div>
        <p className="set-hint">{t("settings.refreshLibraryHint")}</p>
      </div>

      <div className="set-field">
        <div className="set-row">
          <Button
            variant="outline"
            className="edit-btn"
            aria-disabled={achBusy}
            onClick={() => void onAchievements()}
          >
            {achBusy ? t("settings.achievementsBusy") : t("settings.refreshAchievements")}
          </Button>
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
        options={LIBRARY_OPTIONS.mode.map((v) => ({
          value: v,
          label: t(`topbar.mode.${v}`),
        }))}
        onChange={(v) => save(MODE_KEY, v, mode)}
      />
    </section>
  );
}
