import { useEffect, type RefObject } from "react";

const FOCUSABLE = [
  'input:not([type="hidden"]):not(:disabled)',
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "button:not(:disabled)",
  "[href]",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

/** Controles que o Tab alcança dentro de `root`, na ordem do documento. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getAttribute("aria-hidden") !== "true",
  );
}

/** Há um diálogo modal aberto? Atalhos globais da janela ficam quietos enquanto houver. */
export function modalOpen(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/**
 * Armadilha de foco de um diálogo modal:
 * - Tab e Shift+Tab giram entre os controles de dentro;
 * - se o foco cair no nada (o botão focado ficou desabilitado ou sumiu), ele volta para o
 *   próprio diálogo, para o teclado (Esc, setas) continuar chegando nele.
 * O foco que vai para outro elemento de fora (um diálogo empilhado por cima) é respeitado.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Tab" || !root) return;
      const items = focusables(root);
      if (items.length === 0) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && root.contains(active);
      if (e.shiftKey && (active === first || active === root || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    }

    function onFocusOut(e: FocusEvent) {
      if (e.relatedTarget !== null) return;
      // Espera o navegador terminar de mover o foco antes de olhar onde ele ficou.
      setTimeout(() => {
        if (!root || !root.isConnected) return;
        const active = document.activeElement;
        if (active === null || active === document.body) root.focus({ preventScroll: true });
      }, 0);
    }

    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("focusout", onFocusOut);
    return () => {
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, [ref]);
}
