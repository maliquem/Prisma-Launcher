import { GLYPHS, type GlyphAction } from "../glyphs";
import type { Action } from "../input/pad";
import { usePadKind, usePress } from "../input/useInput";

export type HintAction = GlyphAction | "lbrb" | "ltrt";

/** A ação que cada botão desenhado manda. */
export const PRESS: Record<GlyphAction, Action> = {
  confirm: "confirm",
  back: "back",
  details: "details",
  filters: "filters",
  menu: "menu",
  view: "view",
  lb: "prev",
  rb: "next",
  lt: "prevGame",
  rt: "nextGame",
};

/**
 * Ícone do botão de `action` no controle em uso; o `key` faz o ícone entrar de novo ao trocar.
 * `pressable`: clicar no ícone aperta o botão (num par, cada ícone o seu).
 */
export function Glyph({ action, pressable }: { action: HintAction; pressable?: boolean }) {
  const kind = usePadKind();
  const press = usePress();
  if (action === "lbrb" || action === "ltrt") {
    const [a, b] = action === "lbrb" ? (["lb", "rb"] as const) : (["lt", "rt"] as const);
    return (
      <span className="tv-glyphs">
        <Glyph action={a} pressable={pressable} />
        <Glyph action={b} pressable={pressable} />
      </span>
    );
  }
  const g = GLYPHS[kind][action];
  return (
    <span
      key={kind}
      role={pressable ? "button" : "img"}
      aria-label={g.label}
      onClick={pressable ? () => press(PRESS[action]) : undefined}
      className={`tv-gl tv-gl-${kind}${g.wide ? " wide" : ""}`}
      style={g.color ? { color: g.color } : undefined}
    >
      {g.path ? (
        <svg viewBox="0 0 20 20" aria-hidden>
          <path d={g.path} />
        </svg>
      ) : (
        g.label
      )}
    </span>
  );
}
