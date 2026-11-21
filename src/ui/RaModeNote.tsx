import { useT } from "../data/i18n";
import { useRaMatch, useRaMode } from "../data/queries";
import "./components.css";

/** Selo "Hardcore" / "Softcore" / "desligadas no emulador" com a linha que explica; some quando o jogo
 *  não tem conjunto do RA ou o launcher não sabe ler a config do emulador. */
export default function RaModeNote({ id }: { id: number }) {
  const t = useT();
  const matched = useRaMatch(id).data?.state === "matched";
  const mode = useRaMode(id, matched).data;
  if (!matched || !mode) return null;
  return (
    <p className={`ra-mode is-${mode}`} data-testid="ra-mode">
      <span className="ra-mode-badge mono">
        <i aria-hidden />
        {t(`ra.hc.${mode}`)}
      </span>
      <span className="ra-mode-hint">{t(`ra.hc.${mode}.hint`)}</span>
    </p>
  );
}
