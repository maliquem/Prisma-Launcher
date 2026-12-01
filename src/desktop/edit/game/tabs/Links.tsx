import { AnimatePresence, motion } from "motion/react";
import { useT } from "../../../../data/i18n";
import Button from "../../../../ui/Button";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from "../../../../ui/icons";
import { DUR, EASE_SMOOTH } from "../../../../ui/motion";
import type { EditDraft } from "../useEditDraft";
import { useRows } from "../useRows";

/** Links do jogo: adicionar, subir, descer e remover. */
export default function Links({ draft }: { draft: EditDraft }) {
  const t = useT();
  const links = draft.draft.links;
  const rows = useRows(links, (v) => draft.set("links", v));
  const edit = rows.edit;

  return (
    <div className="ge-links">
      <ul className="ge-list">
        <AnimatePresence initial={false}>
          {links.map((l, i) => {
            const bad = draft.errors.links.includes(`link${i}`);
            return (
              <motion.li
                key={rows.keys[i]}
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
                <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.links.up", { n: i + 1 })} disabled={i === 0} onClick={() => rows.move(i, i - 1)}>
                  <ChevronUpIcon />
                </Button>
                <Button variant="outline" className="edit-btn" aria-label={t("gameEdit.links.down", { n: i + 1 })} disabled={i === links.length - 1} onClick={() => rows.move(i, i + 1)}>
                  <ChevronDownIcon />
                </Button>
                <Button
                  variant="outline"
                  className="edit-btn"
                  aria-label={t("gameEdit.links.remove", { n: i + 1 })}
                  onClick={() => rows.remove(i)}
                >
                  <CloseIcon />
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
        onClick={() => rows.add({ name: "", url: "" })}
      >
        {t("gameEdit.links.add")}
      </Button>
    </div>
  );
}
