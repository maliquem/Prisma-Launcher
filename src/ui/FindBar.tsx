import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useT } from "../data/i18n";
import Button from "./Button";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from "./icons";
import { DUR, EASE_SMOOTH } from "./motion";
import { clearRanges, findRanges, paintRanges } from "./findInPage";
import "./fields.css";
import "./findbar.css";

/** Barra de "procurar na página" (Ctrl+Shift+F): Enter e Shift+Enter andam, Esc fecha. */
export default function FindBar({ onClose }: { onClose: () => void }) {
  const t = useT();
  const root = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [total, setTotal] = useState(0);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    input.current?.focus();
    return clearRanges;
  }, []);

  /** Procura de novo (a página pode ter mudado) e pinta; `at` é a ocorrência atual. */
  function search(at: number) {
    const found = findRanges(document.body, query, root.current);
    const i = found.length === 0 ? 0 : ((at % found.length) + found.length) % found.length;
    setTotal(found.length);
    setIndex(i);
    paintRanges(found, i);
    found[i]?.startContainer.parentElement?.scrollIntoView({ block: "center" });
  }

  useEffect(() => {
    search(0);
    // Só a pergunta recomeça a busca; `search` lê o que precisa de `query`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "Enter") {
      e.preventDefault();
      search(index + (e.shiftKey ? -1 : 1));
    }
  }

  return (
    <motion.div
      ref={root}
      className="findbar"
      role="search"
      aria-label={t("find.label")}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0, transition: { duration: DUR.fast, ease: EASE_SMOOTH } }}
      exit={{ opacity: 0, y: -4, transition: { duration: DUR.exit, ease: EASE_SMOOTH } }}
      onKeyDown={onKeyDown}
    >
      <input
        ref={input}
        type="text"
        className="field"
        value={query}
        placeholder={t("find.placeholder")}
        aria-label={t("find.label")}
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
      />
      <span className="findbar-count mono" role="status">
        {query ? (total > 0 ? t("find.count", { current: index + 1, total }) : t("find.none")) : ""}
      </span>
      <Button variant="icon" size="sm" aria-label={t("find.prev")} disabled={total === 0} onClick={() => search(index - 1)}>
        <ChevronUpIcon />
      </Button>
      <Button variant="icon" size="sm" aria-label={t("find.next")} disabled={total === 0} onClick={() => search(index + 1)}>
        <ChevronDownIcon />
      </Button>
      <Button variant="icon" size="sm" aria-label={t("common.close")} onClick={onClose}>
        <CloseIcon />
      </Button>
    </motion.div>
  );
}
