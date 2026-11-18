import { useCallback, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import DialogFrame from "./DialogFrame";

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** Texto do botão que apaga ou remove ("Remover", "Apagar"). */
  confirmLabel: string;
}

/**
 * Confirmação antes de apagar o que não volta (guia 1.4.4). O foco começa em Cancelar.
 * Uso: `const [confirm, dialog] = useConfirm();` e `{dialog}` no JSX;
 * `if (!(await confirm({...}))) return;`.
 */
export function useConfirm(): [(opts: ConfirmOptions) => Promise<boolean>, ReactNode] {
  const t = useT();
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback((o: ConfirmOptions) => {
    resolver.current?.(false);
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpts(null);
  };

  const dialog = (
    <AnimatePresence>
      {opts && (
        <DialogFrame title={opts.title} onClose={() => answer(false)} testId="confirm-dialog">
          {opts.message && <p className="confirm-msg">{opts.message}</p>}
          <div className="edit-actions">
            <Button variant="outline" className="edit-btn" data-autofocus onClick={() => answer(false)}>
              {t("common.cancel")}
            </Button>
            <Button className="edit-btn" onClick={() => answer(true)}>
              {opts.confirmLabel}
            </Button>
          </div>
        </DialogFrame>
      )}
    </AnimatePresence>
  );

  return [confirm, dialog];
}
