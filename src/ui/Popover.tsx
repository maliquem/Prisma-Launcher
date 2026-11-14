import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DUR, EASE_SMOOTH } from "./motion";
import "./components.css";

/**
 * Menu suspenso preso a um âncora. Abre com escala 0.97 em DUR.fast e fecha com 0.99 em DUR.quick.
 * Esc e clique fora fecham; o foco volta ao âncora. O pai do âncora precisa ser `position: relative`.
 */
export default function Popover({
  open,
  onClose,
  anchorRef,
  children,
  placement = "bottom-start",
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  placement?: "bottom-start" | "bottom-end";
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      onClose();
      anchorRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, onClose, anchorRef]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          className="popover"
          data-placement={placement}
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
          exit={{ opacity: 0, scale: 0.99, transition: { duration: DUR.quick, ease: "easeOut" } }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
