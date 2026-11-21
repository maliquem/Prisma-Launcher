import type { ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import DialogFrame from "../edit/DialogFrame";
import { StoreChoiceProvider } from "../grid/storeChoice";

/** Na janela, o Jogar de um jogo em várias lojas pergunta num diálogo; Esc e Cancelar desistem. */
export default function DesktopStoreChoice({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <StoreChoiceProvider
      view={(ask, answer) => (
        <AnimatePresence>
          {ask && (
            <DialogFrame
              title={t(ask.mode === "launch" ? "storePick.playTitle" : "storePick.installTitle")}
              onClose={() => answer(null)}
              testId="store-pick"
            >
              <p className="confirm-msg">{t("storePick.message", { name: ask.name })}</p>
              <div className="store-pick" role="group" aria-label={t("storePick.stores")}>
                {ask.options.map((s) => (
                  <Button key={s.id} variant="outline" onClick={() => answer(s)}>
                    {t(`source.${s.source}`)}
                  </Button>
                ))}
              </div>
              <p className="label" data-tone="dim">{t("storePick.hint")}</p>
              <div className="edit-actions">
                <Button variant="ghost" className="edit-btn" onClick={() => answer(null)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </DialogFrame>
          )}
        </AnimatePresence>
      )}
    >
      {children}
    </StoreChoiceProvider>
  );
}
