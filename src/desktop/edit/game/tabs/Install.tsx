import { useState } from "react";
import { cancelMeasureInstallSize, measureInstallSize, pickFolder } from "../../../../data/api";
import { useT } from "../../../../data/i18n";
import Button from "../../../../ui/Button";
import Field from "../Field";
import type { EditDraft } from "../useEditDraft";

/** 1536 -> "1,5 KB" (base 1024). */
export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString(undefined, { maximumFractionDigits: i === 0 ? 0 : 1 })} ${units[i]}`;
}

export default function Install({ draft, onError }: { draft: EditDraft; onError(e: unknown): void }) {
  const t = useT();
  const d = draft.draft;
  const [override, setOverride] = useState(draft.edit.install.installed.edited !== null);
  const [measuring, setMeasuring] = useState(false);

  async function measure() {
    if (!d.installDir) return;
    setMeasuring(true);
    try {
      const size = await measureInstallSize(d.installDir);
      if (size !== null) draft.set("installSize", size);
    } catch (e) {
      onError(e);
    } finally {
      setMeasuring(false);
    }
  }

  return (
    <div className="ge-grid">
      <Field label={t("gameEdit.installDir")} htmlFor="ge-installDir" draft={draft} path="installDir" wide>
        <div className="edit-inline">
          <input id="ge-installDir" value={d.installDir ?? ""} onChange={(e) => draft.set("installDir", e.target.value)} />
          <Button
            variant="outline"
            className="edit-btn"
            onClick={() => pickFolder().then((p) => p && draft.set("installDir", p), onError)}
          >
            {t("gameEdit.choose")}
          </Button>
        </div>
      </Field>
      <div className="ge-field ge-wide">
        <div className="edit-inline edit-flags">
          <label className="edit-check">
            <input
              type="checkbox"
              checked={override}
              onChange={(e) => {
                setOverride(e.target.checked);
                if (!e.target.checked) draft.reset("installed");
              }}
            />
            <span>{t("gameEdit.installedOverride")}</span>
          </label>
          <label className="edit-check">
            <input
              type="checkbox"
              disabled={!override}
              checked={d.installed ?? false}
              onChange={(e) => draft.set("installed", e.target.checked)}
            />
            <span>{t("gameEdit.installed")}</span>
          </label>
        </div>
        <p className="dialog-note">{t("gameEdit.installedHint")}</p>
      </div>
      <Field label={t("gameEdit.installSize")} wide>
        <div className="edit-inline">
          <span className="ge-readonly mono" aria-live="polite">
            {measuring ? t("gameEdit.measuring") : d.installSize !== null ? formatBytes(d.installSize) : "—"}
          </span>
          {measuring ? (
            <Button variant="outline" className="edit-btn" onClick={() => void cancelMeasureInstallSize()}>
              {t("common.cancel")}
            </Button>
          ) : (
            <Button variant="outline" className="edit-btn" disabled={!d.installDir} onClick={() => void measure()}>
              {t("gameEdit.measure")}
            </Button>
          )}
        </div>
      </Field>
    </div>
  );
}
