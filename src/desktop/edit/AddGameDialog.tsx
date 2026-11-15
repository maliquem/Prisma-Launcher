import { useState } from "react";
import * as api from "../../data/api";
import { errorText } from "../../data/errors";
import { useT } from "../../data/i18n";
import { useAddManualGame } from "../../data/queries";
import Button from "../../ui/Button";
import DialogFrame from "./DialogFrame";

/**
 * Adicionar jogo manual: um .exe (com nome opcional) ou a varredura de uma pasta. Depois do
 * .exe, quem chama abre a escolha de metadados (`onAdded`).
 */
export default function AddGameDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  /** Recebe o id do jogo adicionado por um .exe. */
  onAdded?: (id: number) => void;
}) {
  const t = useT();
  const add = useAddManualGame();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<string[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());

  async function pickOne() {
    setError(null);
    setBusy(true);
    try {
      const exe = await api.pickExe();
      if (exe === null) return;
      const id = await add.mutateAsync({ exe, name: name.trim() || null });
      onAdded?.(id);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function scan() {
    setError(null);
    setBusy(true);
    try {
      const folder = await api.pickFolder();
      if (folder === null) return;
      const exes = await api.scanFolder(folder);
      setFound(exes);
      setChecked(new Set());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function addChecked() {
    if (!found) return;
    setError(null);
    setBusy(true);
    const failed: string[] = [];
    let lastError: unknown = null;
    for (const exe of found.filter((p) => checked.has(p))) {
      try {
        await add.mutateAsync({ exe, name: null });
      } catch (e) {
        failed.push(exe);
        lastError = e;
      }
    }
    setBusy(false);
    if (failed.length === 0) {
      onClose();
      return;
    }
    // Os que falharam ficam marcados, para tentar de novo.
    setFound(failed);
    setChecked(new Set(failed));
    setError(errorText(lastError));
  }

  function toggle(p: string) {
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  }

  return (
    <DialogFrame title={t("add.title")} onClose={onClose} wide testId="add-dialog">
      <div className="edit-form">
      <div className="edit-field">
        <label className="mono" htmlFor="add-name">
          {t("add.name")}
        </label>
        <input id="add-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="add-buttons">
        <Button className="edit-btn edit-primary" disabled={busy} onClick={() => void pickOne()}>
          {t("add.pickExe")}
        </Button>
        <Button variant="outline" className="edit-btn" disabled={busy} onClick={() => void scan()}>
          {t("add.scan")}
        </Button>
      </div>
      {found !== null && found.length === 0 && (
        <p className="dialog-note" role="status">
          {t("add.scanEmpty")}
        </p>
      )}
      {found !== null && found.length > 0 && (
        <>
          <p className="dialog-note mono">{t("add.scanResults", { count: found.length })}</p>
          <ul className="add-found" aria-label={t("add.scanResultsLabel")}>
            {found.map((p) => (
              <li key={p}>
                <label className="edit-check">
                  <input type="checkbox" checked={checked.has(p)} onChange={() => toggle(p)} />
                  <span className="add-path" title={p}>
                    {p}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="edit-actions">
            <Button
              className="edit-btn edit-primary"
              disabled={busy || checked.size === 0}
              onClick={() => void addChecked()}
            >
              {t("add.addSelected", { count: checked.size })}
            </Button>
          </div>
        </>
      )}
      {error && (
        <p className="dialog-error" role="alert" data-testid="add-error">
          {error}
        </p>
      )}
      </div>
    </DialogFrame>
  );
}
