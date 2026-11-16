import type { ReactNode } from "react";
import { useT } from "../../../data/i18n";
import type { DraftPath, EditDraft } from "./useEditDraft";

/** Rótulo, campo e "Voltar ao original" quando há edição gravada. */
export default function Field({
  label,
  htmlFor,
  draft,
  path,
  error,
  hint,
  wide,
  children,
}: {
  label: string;
  htmlFor?: string;
  draft?: EditDraft;
  path?: DraftPath;
  error?: boolean;
  hint?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className={`ge-field${wide ? " ge-wide" : ""}`} data-invalid={error || undefined}>
      <div className="ge-label">
        <label className="mono" htmlFor={htmlFor}>
          {label}
        </label>
        {draft && path && draft.canReset(path) && (
          <button
            type="button"
            className="edit-link mono"
            aria-label={t("gameEdit.resetField", { field: label })}
            onClick={() => draft.reset(path)}
          >
            {t("gameEdit.reset")}
          </button>
        )}
      </div>
      {children}
      {hint && <p className="dialog-note">{hint}</p>}
    </div>
  );
}
