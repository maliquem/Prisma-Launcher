import { GLYPHS, type GlyphAction } from "../glyphs";
import { usePadKind } from "../input/useInput";

export type HintAction = GlyphAction | "lbrb" | "ltrt";

/** Ícone do botão de `action` no controle em uso; o `key` faz o ícone entrar de novo ao trocar. */
export function Glyph({ action }: { action: HintAction }) {
  const kind = usePadKind();
  if (action === "lbrb" || action === "ltrt") {
    const [a, b] = action === "lbrb" ? (["lb", "rb"] as const) : (["lt", "rt"] as const);
    return (
      <span className="tv-glyphs">
        <Glyph action={a} />
        <Glyph action={b} />
      </span>
    );
  }
  const g = GLYPHS[kind][action];
  return (
    <span
      key={kind}
      role="img"
      aria-label={g.label}
      data-btn={action}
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
