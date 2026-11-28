import type { ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import DialogFrame from "../edit/DialogFrame";
import { fileName, StoreChoiceProvider } from "../grid/storeChoice";
import { whenText } from "../saves/parts";

/**
 * Na janela, o Jogar de um jogo em várias lojas pergunta a loja num diálogo, e o de um jogo de vários
 * discos pergunta o disco, e o backup em Só o Launcher pergunta qual save manter; Esc e Cancelar desistem.
 */
export default function DesktopStoreChoice({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <StoreChoiceProvider
      view={(ask, answer) => (
        <AnimatePresence>
          {ask?.mode === "disc" && (
            <DialogFrame title={t("discPick.title")} onClose={() => answer(null)} testId="disc-pick">
              <p className="confirm-msg">{t("discPick.message", { name: ask.name })}</p>
              {/* O disco 1 recebe o foco inicial do DialogFrame: Enter já começa por ele. */}
              <div className="store-pick" role="group" aria-label={t("discPick.discs")}>
                {ask.discs.map((d, i) => (
                  <Button key={i} variant="outline" title={d} onClick={() => answer(i)}>
                    {t("discPick.disc", { n: i + 1 })}
                    {" "}
                    <span className="store-pick-file">{fileName(d)}</span>
                  </Button>
                ))}
              </div>
              <div className="edit-actions">
                <Button variant="ghost" className="edit-btn" onClick={() => answer(null)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </DialogFrame>
          )}
          {ask?.mode === "save" && (
            <DialogFrame title={t("saves.keep.title")} onClose={() => answer(null)} testId="save-keep">
              <p className="confirm-msg">{t("saves.keep.message", { name: ask.name, pc: ask.slot.pc })}</p>
              <div className="store-pick" role="group" aria-label={t("saves.keep.choices")}>
                <Button variant="outline" onClick={() => answer("local")}>
                  {t("saves.keep.local")} <span className="store-pick-file">{t("saves.keep.localWhen", { when: whenText(ask.localChangedAt, t) })}</span>
                </Button>
                <Button variant="outline" onClick={() => answer("remote")}>
                  {ask.slot.pc} <span className="store-pick-file">{t("saves.keep.remoteWhen", { when: whenText(ask.slot.at, t) })}</span>
                </Button>
              </div>
              <div className="edit-actions">
                <Button variant="ghost" className="edit-btn" onClick={() => answer(null)}>
                  {t("common.cancel")}
                </Button>
              </div>
            </DialogFrame>
          )}
          {(ask?.mode === "launch" || ask?.mode === "install") && (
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
