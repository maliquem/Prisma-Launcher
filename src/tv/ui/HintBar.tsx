import { useT } from "../../data/i18n";
import { PAD_NAMES } from "../glyphs";
import { usePadKind } from "../input/useInput";
import { Glyph, type HintAction } from "./Glyph";

/** Barra de dicas: ações da tela à esquerda, controle em uso à direita. */
export function HintBar({ items }: { items: [HintAction, string][] }) {
  const t = useT();
  const kind = usePadKind();
  return (
    <footer className="tv-hints">
      <div className="tv-hl">
        {items.map(([a, label], i) => (
          <span key={`${a}-${label}`} className="tv-hint" style={{ "--i": i } as React.CSSProperties}>
            <Glyph action={a} />
            <span>{label}</span>
          </span>
        ))}
      </div>
      <span key={kind} className="tv-who">
        {t("tv.pad", { name: PAD_NAMES[kind] })}
      </span>
    </footer>
  );
}
