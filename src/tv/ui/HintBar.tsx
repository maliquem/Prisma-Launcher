import { useT } from "../../data/i18n";
import { PAD_NAMES, type GlyphAction } from "../glyphs";
import type { Action } from "../input/pad";
import { usePadKind, usePress } from "../input/useInput";
import { Glyph, type HintAction } from "./Glyph";

const PRESS: Record<GlyphAction, Action> = {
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
 * Barra de dicas: ações da tela à esquerda, controle em uso à direita. Clicar numa dica aperta o
 * botão dela; nos pares (LB/RB), cada ícone é o seu botão.
 */
export function HintBar({ items }: { items: [HintAction, string][] }) {
  const t = useT();
  const kind = usePadKind();
  const press = usePress();
  return (
    <footer className="tv-hints">
      <div className="tv-hl">
        {items.map(([a, label], i) => {
          const pair = a === "lbrb" || a === "ltrt";
          return (
            <span
              key={`${a}-${label}`}
              className="tv-hint"
              role={pair ? undefined : "button"}
              style={{ "--i": i } as React.CSSProperties}
              onClick={(e) => {
                const g = pair ? (e.target as Element).closest<HTMLElement>("[data-btn]")?.dataset.btn : a;
                if (g) press(PRESS[g as GlyphAction]);
              }}
            >
              <Glyph action={a} />
              <span>{label}</span>
            </span>
          );
        })}
      </div>
      <span key={kind} className="tv-who">
        {t("tv.pad", { name: PAD_NAMES[kind] })}
      </span>
    </footer>
  );
}
