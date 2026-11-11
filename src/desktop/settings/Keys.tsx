import { useState } from "react";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useClearCredential, useHasCredential, useSetCredential } from "../../data/queries";
import { CornerButton } from "../../ui/Corners";
import { useToast } from "../../ui/Toast";

/** Chaves do cofre (constantes de `sys/credentials.rs`) com o texto do passo a passo. */
export const CREDENTIALS = [
  { key: "steamgriddb.key", name: "settings.key.steamgriddb", steps: "settings.key.steamgriddb.steps" },
  { key: "igdb.client_id", name: "settings.key.igdbId", steps: "settings.key.igdbId.steps" },
  { key: "igdb.client_secret", name: "settings.key.igdbSecret", steps: "settings.key.igdbSecret.steps" },
  { key: "steam.web_api_key", name: "settings.key.steamWeb", steps: "settings.key.steamWeb.steps" },
] as const;

function KeyRow({ credKey, name, steps }: { credKey: string; name: string; steps: string }) {
  const t = useT();
  const toast = useToast();
  const has = useHasCredential(credKey);
  const set = useSetCredential();
  const clear = useClearCredential();
  const [value, setValue] = useState("");
  const label = t(name);
  const saved = has.data === true;
  const busy = set.isPending || clear.isPending;

  function onSave() {
    const v = value.trim();
    if (!v || busy) return;
    set.mutate(
      { key: credKey, value: v },
      {
        onSuccess: () => {
          setValue("");
          toast.show(t("settings.key.savedToast"));
        },
        onError: (e) => toast.show(errorText(e), { tone: "error" }),
      },
    );
  }

  return (
    <div className="set-key" data-testid={`key-${credKey}`}>
      <div className="set-key-head">
        <label className="set-label mono" htmlFor={`key-${credKey}`}>
          {label}
        </label>
        <span className="set-state mono" data-saved={saved} aria-live="polite">
          {saved ? t("settings.key.saved") : t("settings.key.notSaved")}
        </span>
      </div>
      <div className="set-row">
        <input
          id={`key-${credKey}`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          placeholder={t("settings.key.placeholder")}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSave()}
        />
        <CornerButton
          className="edit-btn edit-primary mono"
          disabled={value.trim() === "" || busy}
          aria-label={`${t("settings.key.save")}: ${label}`}
          onClick={onSave}
        >
          {t("settings.key.save")}
        </CornerButton>
        {saved && (
          <CornerButton
            className="edit-btn mono"
            disabled={busy}
            aria-label={`${t("settings.key.remove")}: ${label}`}
            onClick={() =>
              clear.mutate(credKey, {
                onSuccess: () => toast.show(t("settings.key.removedToast")),
                onError: (e) => toast.show(errorText(e), { tone: "error" }),
              })
            }
          >
            {t("settings.key.remove")}
          </CornerButton>
        )}
      </div>
      <p className="set-hint">
        <span className="mono">{t("settings.key.stepsTitle")}: </span>
        {t(steps)}
      </p>
    </div>
  );
}

export default function Keys() {
  const t = useT();
  return (
    <section className="set-section" aria-labelledby="set-keys">
      <h2 id="set-keys" className="set-title mono">
        {t("settings.keys")}
      </h2>
      <p className="set-hint">{t("settings.keysIntro")}</p>
      {CREDENTIALS.map((c) => (
        <KeyRow key={c.key} credKey={c.key} name={c.name} steps={c.steps} />
      ))}
    </section>
  );
}
