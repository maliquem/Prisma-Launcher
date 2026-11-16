import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../../../../data/i18n";
import type { Link } from "../../../../data/types";
import Button from "../../../../ui/Button";
import { DUR, EASE_SMOOTH } from "../../../../ui/motion";
import type { EditDraft } from "../useEditDraft";

/** Links do jogo: adicionar, subir, descer e remover. */
export default function Links({ draft }: { draft: EditDraft }) {
  const t = useT();
  const links = draft.draft.links;
  // Chaves estáveis para a animação de `layout` acompanhar a linha ao trocar de lugar.
  const next = useRef(links.length);
  const [ids, setIds] = useState(() => links.map((_, i) => i));
  const keys = ids.length === links.length ? ids : links.map((_, i) => i);

  const apply = (l: Link[], k: number[]) => {
    draft.set("links", l);
    setIds(k);
  };
  const swap = (i: number, j: number) => {
    const l = [...links];
    const k = [...keys];
    [l[i], l[j]] = [l[j], l[i]];
    [k[i], k[j]] = [k[j], k[i]];
    apply(l, k);
  };
  const edit = (i: number, p: Partial<Link>) => apply(links.map((l, n) => (n === i ? { ...l, ...p } : l)), keys);

  return (
    <div className="ge-links">
      <ul className="ge-list">
        <AnimatePresence initial={false}>
          {links.map((l, i) => {
            const bad = draft.errors.links.includes(`link${i}`);
            return (
              <motion.li
                key={keys[i]}
                layout
                className="ge-list-row"
                data-invalid={bad || undefined}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
              >
                <input
                  aria-label={t("gameEdit.links.name", { n: i + 1 })}
                  placeholder={t("gameEdit.links.namePh")}
                  value={l.name}
                  aria-invalid={(bad && !l.name.trim()) || undefined}
                  onChange={(e) => edit(i, { name: e.target.value })}
                />
                <input
                  aria-label={t("gameEdit.links.url", { n: i + 1 })}
                  placeholder="https://"
                  value={l.url}
                  aria-invalid={bad || undefined}
                  onChange={(e) => edit(i, { url: e.target.value })}
                />
                <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.links.up", { n: i + 1 })} disabled={i === 0} onClick={() => swap(i, i - 1)}>
                  ↑
                </Button>
                <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.links.down", { n: i + 1 })} disabled={i === links.length - 1} onClick={() => swap(i, i + 1)}>
                  ↓
                </Button>
                <Button
                  variant="outline"
                  className="edit-btn"
                  aria-label={t("gameEdit.links.remove", { n: i + 1 })}
                  onClick={() => apply(links.filter((_, n) => n !== i), keys.filter((_, n) => n !== i))}
                >
                  ✕
                </Button>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      {links.length === 0 && <p className="dialog-note">{t("gameEdit.links.empty")}</p>}
      <Button
        variant="outline"
        className="edit-btn"
        onClick={() => apply([...links, { name: "", url: "" }], [...keys, next.current++])}
      >
        {t("gameEdit.links.add")}
      </Button>
    </div>
  );
}
