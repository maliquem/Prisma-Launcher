import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../../data/i18n";
import "./edit.css";

const FOCUSABLE =
  'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [href]';

/**
 * Moldura dos diálogos de edição: foco inicial no primeiro campo, Esc fecha, Tab fica dentro
 * e o foco volta a quem abriu. Esc para aqui (não fecha o diálogo de baixo).
 */
export default function DialogFrame({
  title,
  onClose,
  wide,
  children,
  testId,
  ready = true,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
  testId?: string;
  /** Falso enquanto o conteúdo carrega: o foco inicial espera. */
  ready?: boolean;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement | null>(null);
  const [opener] = useState<Element | null>(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const first =
      root.querySelector<HTMLElement>(
        '[data-autofocus], .dialog-body input:not([type="hidden"]):not(:disabled), .dialog-body select:not(:disabled), .dialog-body textarea:not(:disabled), .dialog-body button:not(:disabled)',
      ) ?? root.querySelector<HTMLElement>(".dialog-close");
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
    } else if (e.key === "Tab" && ref.current) {
      const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  return (
    <div className="dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className={`dialog edit-dialog chamfer-lg${wide ? " dialog-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        onKeyDown={onKeyDown}
      >
        <div className="dialog-head">
          <h2 className="mono">{title}</h2>
          <button
            type="button"
            className="dialog-close mono"
            aria-label={t("common.close")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </div>
  );
}
