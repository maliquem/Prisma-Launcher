import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useEffect } from "react";
import { dismissNotice, useNotices } from "../../data/social/notices";
import type { Notice, NoticeTarget } from "../../data/social/types";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { NotificationCard } from "./NotificationCard";
import "../social.css";

/** No máximo 3 na tela; o resto espera a vez. */
export const MAX_VISIBLE = 3;
/** Cada aviso fica 5 s depois de aparecer. */
export const NOTICE_MS = 5000;

function Timed({ n, onOpen }: { n: Notice; onOpen: (t: NoticeTarget | null) => void }) {
  // Saindo: some para o leitor de tela antes de a animação acabar.
  const present = useIsPresent();
  useEffect(() => {
    const id = setTimeout(() => dismissNotice(n.id), NOTICE_MS);
    return () => clearTimeout(id);
  }, [n.id]);
  return (
    <motion.div
      layout
      aria-hidden={!present || undefined}
      initial={{ opacity: 0, y: -10, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: DUR.medium, ease: EASE_SMOOTH } }}
      exit={{ opacity: 0, y: -6, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
    >
      <NotificationCard
        notice={n}
        onClick={() => {
          dismissNotice(n.id);
          onOpen(n.target);
        }}
      />
    </motion.div>
  );
}

type Props = {
  placement: "desk" | "tv" | "window";
  onOpen: (t: NoticeTarget | null) => void;
  /** A fila esvaziou (a janela própria se esconde). */
  onEmpty?: () => void;
};

/** Pilha de avisos no canto: dentro do launcher, na tela cheia ou na janela própria. */
export function NotificationCenter({ placement, onOpen, onEmpty }: Props) {
  const all = useNotices();
  const empty = all.length === 0;
  useEffect(() => {
    if (empty) onEmpty?.();
  }, [empty, onEmpty]);
  return (
    <div className={`ntf-stack ntf-${placement}${placement === "tv" ? " social-tv" : ""}`} aria-live="polite">
      <AnimatePresence initial={false}>
        {all.slice(0, MAX_VISIBLE).map((n) => (
          <Timed key={n.id} n={n} onOpen={onOpen} />
        ))}
      </AnimatePresence>
    </div>
  );
}
