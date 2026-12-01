import { useRef } from "react";
import { useFocusAction } from "../focus/Focus";
import type { Action } from "../input/pad";
import { SwapText } from "./SwapText";
import { ChevronLeftIcon, ChevronRightIcon } from "../../ui/icons";

type Base = { label: string; hint?: string; disabled?: boolean };
export type OptionRowProps = Base &
  (
    | { kind: "toggle"; value: boolean; onChange(v: boolean): void }
    | { kind: "cycle"; value: string; options: { value: string; label: string }[]; onChange(v: string): void }
  );

/** Linha de opção do modo TV: liga/desliga ou ciclo `‹ valor ›`. */
export function OptionRow(p: OptionRowProps) {
  const ref = useRef<HTMLDivElement>(null);

  const step = (d: 1 | -1) => {
    if (p.kind !== "cycle" || p.options.length === 0) return;
    const n = p.options.length;
    if (n === 1 && p.options[0].value === p.value) return;
    const i = p.options.findIndex((o) => o.value === p.value);
    p.onChange(p.options[(((i < 0 ? 0 : i) + d) % n + n) % n].value);
  };
  const handle = (a: Action): boolean => {
    if (p.kind === "toggle") {
      if (a !== "confirm") return false;
      if (!p.disabled) p.onChange(!p.value);
      return true;
    }
    const d = a === "confirm" || a === "right" ? 1 : a === "left" ? -1 : 0;
    if (!d) return false;
    if (!p.disabled) step(d);
    return true;
  };
  useFocusAction(ref, handle);

  const on = p.kind === "toggle" && p.value;
  return (
    <div
      ref={ref}
      role="button"
      aria-disabled={p.disabled || undefined}
      aria-pressed={p.kind === "toggle" ? p.value : undefined}
      className={`tv-opt${on ? " on" : ""}${p.disabled ? " off" : ""}`}
      data-f
    >
      <div>
        {p.label}
        {p.hint && <small>{p.hint}</small>}
      </div>
      {p.kind === "toggle" ? (
        <i className="tv-toggle" aria-hidden />
      ) : (
        <span className="tv-val">
          <i aria-hidden><ChevronLeftIcon size="1em" /></i>
          <SwapText text={p.options.find((o) => o.value === p.value)?.label ?? p.value} />
          <i aria-hidden><ChevronRightIcon size="1em" /></i>
        </span>
      )}
    </div>
  );
}
