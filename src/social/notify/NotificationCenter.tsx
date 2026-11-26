import { AnimatePresence, motion, useIsPresent } from "motion/react";
import { useEffect, useState } from "react";
import { dismissNotice, useNotices } from "../../data/social/notices";
import type { Notice, NoticeTarget } from "../../data/social/types";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { NotificationCard } from "./NotificationCard";
import "../social.css";

/** No máximo 3 na tela; o resto espera a vez. */
export const MAX_VISIBLE = 3;
/** Cada aviso fica 5 s depois de aparecer. */
export const NOTICE_MS = 5000;

function Timed({ n, paused, onOpen, art }: { n: Notice; paused: boolean; onOpen: (t: NoticeTarget | null) => void; art?: Art }) {
  // Saindo: some para o leitor de tela antes de a animação acabar.
  const present = useIsPresent();
  // Com o ponteiro ou o foco na pilha o tempo para; ao sair, conta de novo os 5 s.
  useEffect(() => {
    if (paused) return;
    const id = setTimeout(() => dismissNotice(n.id), NOTICE_MS);
    return () => clearTimeout(id);
  }, [n.id, paused]);
  return (
    <motion.div
      layout
      aria-hidden={!present || undefined}
      initial={false}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: DUR.medium, ease: EASE_SMOOTH } }}
      exit={{ opacity: 0, y: -6, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
    >
      <NotificationCard
        notice={n}
        art={art}
        onClick={() => {
          dismissNotice(n.id);
          onOpen(n.target);
        }}
      />
    </motion.div>
  );
}

type Art = (game: string) => string | null;

type Props = {
  /** Arte do jogo pelo nome (a janela de avisos não tem consultas e fica sem). */
  art?: Art;
  placement: "desk" | "tv" | "window";
  onOpen: (t: NoticeTarget | null) => void;
  /** A fila esvaziou (a janela própria se esconde). */
  onEmpty?: () => void;
};

/** Pilha de avisos no canto: dentro do launcher, na tela cheia ou na janela própria. */
export function NotificationCenter({ placement, onOpen, onEmpty, art }: Props) {
  const all = useNotices();
  const [paused, setPaused] = useState(false);
  const empty = all.length === 0;
  useEffect(() => {
    if (empty) onEmpty?.();
  }, [empty, onEmpty]);
  return (
    <div className={`ntf-stack ntf-${placement}${placement === "tv" ? " social-tv" : ""}`} aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <AnimatePresence initial={false}>
        {all.slice(0, MAX_VISIBLE).map((n) => (
          <Timed key={n.id} n={n} paused={paused} onOpen={onOpen} art={art} />
        ))}
      </AnimatePresence>
    </div>
  );
}
