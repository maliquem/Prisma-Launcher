import { useEffect, useRef, useState, type ReactNode } from "react";
import Button from "../ui/Button";
import { ChevronIcon } from "../ui/icons";
import type { Action } from "../tv/input/pad";
import { overlayMenu } from "./nav";

export interface Opt<T extends string> {
  value: T;
  label: string;
}

/** Altura de uma opção e a folga da lista, em px do palco (`overlay.css`). */
const OPT_H = 52;
const MENU_PAD = 16;

/**
 * Lista do overlay: A (ou clique) abre, o direcional anda, A confirma, B fecha sem mudar.
 * Enquanto aberta, as ações do controle vêm para ela (`overlayMenu`).
 */
export function PadSelect<T extends string>({
  label,
  tag,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  tag?: ReactNode;
  value: T;
  options: Opt<T>[];
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [hi, setHi] = useState(0);
  const [pop, setPop] = useState(0);
  const row = useRef<HTMLButtonElement>(null);
  const cell = useRef<HTMLDivElement>(null);
  const hiRef = useRef(0);
  hiRef.current = hi;
  const cur = options.find((o) => o.value === value);

  function show() {
    const el = row.current;
    if (!el) return;
    setHi(Math.max(0, options.findIndex((o) => o.value === value)));
    // Abre para cima quando não cabe embaixo do painel (o palco é escalado: `k` converte).
    const r = el.getBoundingClientRect();
    const k = r.height / (el.offsetHeight || 1);
    const need = (options.length * OPT_H + MENU_PAD) * k;
    const box = el.closest(".ov-panel")?.getBoundingClientRect();
    setUp(!!box && r.bottom + need > box.bottom && r.top - need > box.top);
    setOpen(true);
  }

  function pick(i: number) {
    setOpen(false);
    const v = options[i]?.value;
    if (v === undefined || v === value) return;
    setPop((n) => n + 1);
    onChange(v);
  }

  useEffect(() => {
    if (!open) return;
    overlayMenu.act = (a) => {
      if (a === "up" || a === "down") {
        setHi((i) => Math.min(options.length - 1, Math.max(0, i + (a === "down" ? 1 : -1))));
      } else if (a === "confirm") pick(hiRef.current);
      else if (a === "back" || a === "prev" || a === "next") setOpen(false);
    };
    const outside = (e: MouseEvent) => {
      if (!cell.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => {
      overlayMenu.act = null;
      document.removeEventListener("mousedown", outside);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  return (
    <div
      className="ovp-cell"
      ref={cell}
      data-open={open || undefined}
      onKeyDown={(e) => {
        // Teclado: as setas e o Enter são nativos no overlay, então a lista aberta os trata aqui.
        const a = { ArrowUp: "up", ArrowDown: "down", Enter: "confirm" }[e.key] as Action | undefined;
        if (!open || !a) return;
        e.preventDefault();
        overlayMenu.act?.(a);
      }}
    >
      <Button
        ref={row}
        className="ovp-row"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <span className="ovp-t">
          {label}
          {tag}
        </span>
        <span key={pop} className={`ovp-val${pop ? " pop" : ""}`}>
          {cur?.label ?? ""}
          <ChevronIcon />
        </span>
      </Button>
      {open && (
        <div className={`ovp-menu${up ? " up" : ""}`} role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <div
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`ovp-opt${i === hi ? " hi" : ""}${o.value === value ? " cur" : ""}`}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(i)}
            >
              <svg className="ovp-ck" viewBox="0 0 24 24" aria-hidden>
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
              {o.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
