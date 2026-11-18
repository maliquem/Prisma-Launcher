import * as api from "../../data/api";
import { useT } from "../../data/i18n";
import { useSetting } from "../../data/queries";
import Button from "../../ui/Button";
import { useSave } from "./useSave";

export const EXTRA_CAPTURES_KEY = "captures.extra_dir";

/** Pasta extra de capturas: caminho, Escolher e Limpar. Também usado na boas-vindas. */
export default function CapturesFolder() {
  const t = useT();
  const save = useSave();
  const dir = useSetting(EXTRA_CAPTURES_KEY, "").value;

  return (
    <div className="set-field">
      <span className="set-label mono">{t("settings.capturesFolder")}</span>
      <p className="set-value mono" data-testid="captures-folder">
        {dir || t("settings.capturesFolderNone")}
      </p>
      <div className="set-row">
        <Button
          variant="outline"
          className="edit-btn"
          onClick={async () => {
            const picked = await api.pickFolder();
            if (picked) save(EXTRA_CAPTURES_KEY, picked, dir);
          }}
        >
          {t("settings.capturesFolderPick")}
        </Button>
        {dir && (
          <Button variant="ghost" className="edit-btn" onClick={() => save(EXTRA_CAPTURES_KEY, "", dir)}>
            {t("settings.capturesFolderClear")}
          </Button>
        )}
      </div>
      <p className="set-hint">{t("settings.capturesFolderHint")}</p>
    </div>
  );
}
