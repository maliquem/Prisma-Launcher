import { useEffect, useRef, useState } from "react";
import { useT } from "../../data/i18n";
import { useLibrary } from "../../desktop/LibraryContext";
import { useFocus } from "../focus/Focus";
import { TvCard } from "../screens/Home";
import { HintBar } from "../ui/HintBar";
import { Keyboard, KeyboardHints } from "../ui/Keyboard";
import { useLayer } from "./layer";

/** Busca: teclado na tela e cartões que se atualizam ao digitar. Ao fechar, a busca some. */
export function Search({ onClose, onOpenGame }: { onClose(): void; onOpenGame(id: number): void }) {
  const t = useT();
  const lib = useLibrary();
  const focus = useFocus();
  const [q, setQ] = useState(lib.state.search);
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose);
  // A identidade de setSearch muda a cada render da biblioteca; limpar só ao desmontar.
  const setSearch = useRef(lib.setSearch);
  setSearch.current = lib.setSearch;
  useEffect(() => () => setSearch.current(""), []);

  const results = q.trim() ? lib.visible.slice(0, 15) : [];
  return (
    <div ref={ref} className="tv-ov tv-search">
      <div className="tv-bgx" />
      <div className="tv-swrap">
        <div className="tv-lbl">{t("tv.menu.search")}</div>
        <div className="tv-field">
          {q ? q : <span className="tv-ph">{t("tv.search.placeholder")}</span>}
          <i />
        </div>
        <Keyboard
          value={q}
          onChange={(v) => {
            setQ(v);
            lib.setSearch(v);
          }}
          onDone={() => focus.setFocus(ref.current?.querySelector<HTMLElement>(".tv-res [data-f]"))}
        />
        <div className="tv-res">
          {q.trim() && results.length === 0 && <p className="tv-note">{t("tv.search.none")}</p>}
          <div className="tv-resg">
            {results.map((g) => (
              <TvCard key={g.id} game={g} onOpen={onOpenGame} />
            ))}
          </div>
        </div>
      </div>
      {focus.focused?.closest(".tv-kb") ? (
        <KeyboardHints back={t("tv.close")} />
      ) : (
        <HintBar
          items={[
            ["confirm", t("tv.play")],
            ["details", t("tv.details")],
            ["back", t("tv.close")],
          ]}
        />
      )}
    </div>
  );
}
