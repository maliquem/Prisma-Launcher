import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DUR, EASE_SMOOTH } from "./motion";

/**
 * Troca de tela (aba, Grade ↔ página, Configurações): a atual sai curta, subindo 4 px, e a nova
 * aparece por cima. `popLayout` deixa as duas juntas um instante, para o `layoutId` da capa
 * (Grade → hero) continuar achando a de saída.
 */
export default function ViewSwap({ view, children }: { view: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={view}
        className="view-swap"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { duration: DUR.enter, ease: EASE_SMOOTH } }}
        exit={{ opacity: 0, y: -4, transition: { duration: DUR.exit, ease: EASE_SMOOTH } }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
