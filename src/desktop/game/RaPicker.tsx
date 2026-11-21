import { useEffect, useState } from "react";
import { useT } from "../../data/i18n";
import { useRaSearch } from "../../data/queries";
import type { RaGameView } from "../../data/types";
import Button from "../../ui/Button";
import LoadError from "../../ui/LoadError";
import DialogFrame from "../edit/DialogFrame";
import "./ra.css";

/** Um jogo do RetroAchievements na lista: ícone, título e quantas conquistas e pontos tem. */
export function RaGameRow({ g, onPick }: { g: RaGameView; onPick?: () => void }) {
  const t = useT();
  const body = (
    <>
      <span className="ra-icon" aria-hidden>
        {g.iconUrl && <img src={g.iconUrl} alt="" loading="lazy" />}
      </span>
      <span className="ra-game-text">
        <span className="ra-game-title">{g.title}</span>
        {g.achievements > 0 && (
          <span className="ra-game-meta mono">
            {t("ra.meta", { count: g.achievements, points: g.points })}
          </span>
        )}
      </span>
    </>
  );
  return onPick ? (
    <button type="button" className="ra-game" onClick={onPick}>
      {body}
    </button>
  ) : (
    <div className="ra-game">{body}</div>
  );
}

/**
 * Diálogo com busca para escolher o jogo do RetroAchievements (o mesmo na página do jogo e na edição).
 * Começa mostrando o que se parece com o título do jogo; Enter escolhe o primeiro da lista.
 */
export default function RaPicker({
  id,
  onPick,
  onClose,
}: {
  id: number;
  onPick: (raId: number) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [typed, setTyped] = useState("");
  // A busca espera a pessoa parar de digitar: cada letra não vira um pedido.
  useEffect(() => {
    const h = setTimeout(() => setTyped(text.trim()), 250);
    return () => clearTimeout(h);
  }, [text]);
  const q = useRaSearch(id, typed);
  const list = q.data ?? [];

  return (
    <DialogFrame title={t("ra.pickerTitle")} onClose={onClose} testId="ra-picker">
      <div className="ra-picker">
        <label className="label" htmlFor="ra-search">
          {t("ra.search")}
        </label>
        <input
          id="ra-search"
          type="text"
          className="field"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && list[0]) onPick(list[0].id);
          }}
        />
        {q.isError ? (
          <LoadError error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <p className="ra-state" aria-busy="true">
            {t("ra.searching")}
          </p>
        ) : list.length === 0 ? (
          <p className="ra-state">{t("ra.empty")}</p>
        ) : (
          <ul className="ra-list" aria-label={t("ra.results")}>
            {list.map((g) => (
              <li key={g.id}>
                <RaGameRow g={g} onPick={() => onPick(g.id)} />
              </li>
            ))}
          </ul>
        )}
        <div className="edit-actions">
          <Button variant="outline" className="edit-btn" onClick={onClose}>
            {t("common.cancel")}
          </Button>
        </div>
      </div>
    </DialogFrame>
  );
}
