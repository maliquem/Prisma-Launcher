import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DUR, EASE_SMOOTH } from "./motion";
import "./components.css";

/**
 * Menu suspenso preso a um âncora. Abre com escala 0.97 em DUR.fast e fecha com 0.99 em DUR.quick.
 * Esc, clique fora e foco que sai (Tab) fecham; o foco volta ao âncora no Esc. Num `role="menu"`, o foco
 * entra no item marcado (ou no primeiro) e as setas, Home e End andam pelos itens (guia 1.8.4).
 * `top-start` abre para cima (barra de baixo). O pai do âncora precisa ser `position: relative`.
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
  placement?: "bottom-start" | "bottom-end" | "top-start" | "top-end";
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [resolved, setResolved] = useState(placement);

  useLayoutEffect(() => {
    if (!open) {
      setResolved(placement);
      return;
    }
    const el = ref.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) {
      setResolved(placement);
      return;
    }
    const er = el.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const w = Math.max(er.width, el.offsetWidth);
    const hBox = Math.max(er.height, el.offsetHeight);
    let v = placement.startsWith("top-") ? "top" : "bottom";
    let h = placement.endsWith("-end") ? "end" : "start";
    if (v === "bottom" && hBox > 0 && ar.bottom + 8 + hBox > window.innerHeight - 36 && ar.top > window.innerHeight - ar.bottom) {
      v = "top";
    }
    if (h === "start" && w > 0 && ar.left + w > window.innerWidth - 16 && ar.right > window.innerWidth - ar.left) {
      h = "end";
    } else if (h === "end" && w > 0 && ar.right - w < 16 && window.innerWidth - ar.left > ar.right) {
      h = "start";
    }
    setResolved(`${v}-${h}` as typeof placement);
  }, [open, placement, anchorRef]);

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

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const items = menuItems(ref.current);
      (items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0])?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const items = menuItems(ref.current);
    if (items.length === 0) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      e.key === "ArrowDown" ? (i + 1) % items.length
      : e.key === "ArrowUp" ? (i <= 0 ? last : i - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : -1;
    if (next < 0) return;
    e.preventDefault();
    items[next].focus();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          className="popover"
          data-placement={resolved}
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
          exit={{ opacity: 0, scale: 0.99, transition: { duration: DUR.quick, ease: EASE_SMOOTH } }}
          onKeyDown={onKeyDown}
          onBlur={(e) => {
            const to = e.relatedTarget;
            if (to && !e.currentTarget.contains(to) && !anchorRef.current?.contains(to)) onClose();
          }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function menuItems(root: HTMLElement | null): HTMLElement[] {
  return [...(root?.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]') ?? [])];
}
