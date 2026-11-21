import { useState, type FormEvent } from "react";
import * as api from "../data/api";
import { errorText } from "../data/errors";
import { getLang, useT } from "../data/i18n";
import Button from "../ui/Button";
import { useToast } from "../ui/Toast";
import DialogFrame from "./edit/DialogFrame";

const AREAS = ["library", "stores", "metadata", "achievements", "friends", "settings", "tv", "overlay", "prisma", "other"] as const;

/**
 * Relatório de bug: monta o texto (com a versão, o PC e o fim do registro, sem nomes nem caminhos)
 * e abre a página de nova issue do GitHub no navegador. Não envia nada sozinho.
 */
export default function BugReportDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const toast = useToast();
  const [area, setArea] = useState<(typeof AREAS)[number]>("library");
  const [what, setWhat] = useState("");
  const [steps, setSteps] = useState("");
  const [photo, setPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = what.trim() !== "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.bugReport({ area: t(`bug.area.${area}`), what, steps, photo, lang: getLang() });
      // O texto não coube no endereço: vai para a área de transferência, para colar na página.
      const copied = r.cut && (await navigator.clipboard.writeText(r.full).then(() => true, () => false));
      await api.openExternal(r.url);
      if (r.cut) toast.show(t(copied ? "bug.cut" : "bug.cutNoCopy"), { tone: copied ? undefined : "error" });
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <DialogFrame title={t("bug.title")} onClose={onClose} wide testId="bug-dialog">
      <form className="edit-form bug-form" onSubmit={(e) => void submit(e)}>
        <div className="edit-field">
          <label htmlFor="bug-area">{t("bug.area")}</label>
          <select id="bug-area" value={area} onChange={(e) => setArea(e.target.value as typeof area)}>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {t(`bug.area.${a}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="edit-field">
          <label htmlFor="bug-what">{t("bug.what")}</label>
          <textarea id="bug-what" className="field" data-autofocus required value={what} onChange={(e) => setWhat(e.target.value)} />
        </div>
        <div className="edit-field">
          <label htmlFor="bug-steps">{t("bug.steps")}</label>
          <textarea id="bug-steps" className="field" value={steps} onChange={(e) => setSteps(e.target.value)} />
        </div>
        <label className="edit-check">
          <input type="checkbox" checked={photo} onChange={(e) => setPhoto(e.target.checked)} />
          <span>{t("bug.photo")}</span>
        </label>
        <p className="dialog-note">{t("bug.public")}</p>
        {error && (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        <div className="edit-actions">
          <Button variant="outline" className="edit-btn" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            className="edit-btn"
            disabled={!ready || busy}
            title={ready ? undefined : t("bug.needWhat")}
          >
            {t("bug.open")}
          </Button>
        </div>
      </form>
    </DialogFrame>
  );
}
