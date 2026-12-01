import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "motion/react";
import { useT } from "../../data/i18n";
import Button from "../../ui/Button";
import { CloseIcon } from "../../ui/icons";
import { DUR, EASE_SMOOTH } from "../../ui/motion";
import { useFocusTrap } from "../../ui/focusTrap";
import "../../ui/fields.css";
import "./edit.css";

/**
 * Moldura dos diálogos de edição: foco inicial no primeiro campo, Esc fecha, Tab fica dentro
 * e o foco volta a quem abriu. Esc para aqui (não fecha o diálogo de baixo).
 */
export default function DialogFrame({
  title,
  onClose,
  wide,
  className,
  children,
  testId,
  ready = true,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  /** Classe extra da caixa (ex.: o tamanho do "Editar jogo"). */
  className?: string;
  children: ReactNode;
  testId?: string;
  /** Falso enquanto o conteúdo carrega: o foco inicial espera. */
  ready?: boolean;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement | null>(null);
  // Fecha só se o clique começou no fundo: arrastar uma seleção de texto para fora não fecha.
  const downOnBackdrop = useRef(false);
  useFocusTrap(ref);
  const [opener] = useState<Element | null>(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    // `data-autofocus` ganha de qualquer campo que venha antes dele.
    const first =
      root.querySelector<HTMLElement>("[data-autofocus]") ??
      root.querySelector<HTMLElement>(
        '.dialog-body input:not([type="hidden"]):not(:disabled), .dialog-body select:not(:disabled), .dialog-body textarea:not(:disabled), .dialog-body button:not(:disabled)',
      ) ??
      root.querySelector<HTMLElement>(".dialog-close");
    first?.focus();
  }, [ready]);

  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    },
    [opener],
  );

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      onClose();
    }
  }

  return (
    <motion.div
      className="dialog-backdrop"
      onMouseDown={(e) => (downOnBackdrop.current = e.target === e.currentTarget)}
      onClick={(e) => e.target === e.currentTarget && downOnBackdrop.current && onClose()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: DUR.fast } }}
      exit={{ opacity: 0, transition: { duration: DUR.quick } }}
    >
      {/* A saída só anima onde o pai envolve o diálogo em AnimatePresence. */}
      <motion.div
        ref={ref}
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
        exit={{ opacity: 0, scale: 0.98, transition: { duration: DUR.quick, ease: EASE_SMOOTH } }}
        className={`dialog edit-dialog${wide ? " dialog-wide" : ""}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="dialog-head">
          <h2>{title}</h2>
          <Button variant="icon" size="sm" className="dialog-close" aria-label={t("common.close")} onClick={onClose}>
            <CloseIcon />
          </Button>
        </div>
        <div className="dialog-body">{children}</div>
      </motion.div>
    </motion.div>
  );
}
