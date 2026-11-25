import { useT } from "../../data/i18n";
import { PAD_NAMES } from "../glyphs";
import { usePadKind, usePress } from "../input/useInput";
import { Glyph, PRESS, type HintAction } from "./Glyph";

/**
 * Barra de dicas: ações da tela à esquerda; à direita, o controle em uso (ou o
 * fixado em Ícones dos botões). Clicar numa dica aperta o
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
              onClick={pair ? undefined : () => press(PRESS[a])}
            >
              <Glyph action={a} pressable={pair} />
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
