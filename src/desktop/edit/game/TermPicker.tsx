import { useId, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../../../data/i18n";
import { DUR } from "../../../ui/motion";
import { CloseIcon } from "../../../ui/icons";

/**
 * Lista de valores com sugestões e "+" para criar na hora (termos e tags). Em lista de um valor
 * (`single`), escolher troca o valor em vez de somar.
 */
export default function TermPicker({
  suggestions,
  label,
  value,
  single,
  onChange,
  id,
  invalid,
}: {
  suggestions: string[];
  label: string;
  value: string[];
  single?: boolean;
  onChange(v: string[]): void;
  id?: string;
  invalid?: boolean;
}) {
  const t = useT();
  const listId = useId();
  const [text, setText] = useState("");
  const options = suggestions.filter((x) => !value.includes(x));

  function add(raw = text) {
    const name = raw.trim();
    setText("");
    if (!name || value.some((v) => v.toLowerCase() === name.toLowerCase())) return;
    onChange(single ? [name] : [...value, name]);
  }

  return (
    <div className="term-picker">
      {value.length > 0 && (
        <div className="chip-list">
          <AnimatePresence initial={false}>
            {value.map((v) => (
              <motion.span
                key={v}
                className="tag-chip mono"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9, transition: { duration: DUR.quick } }}
              >
                {v}
                <button
                  type="button"
                  aria-label={t("gameEdit.termRemove", { value: v })}
                  onClick={() => onChange(value.filter((x) => x !== v))}
                >
                  <CloseIcon />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      )}
      <div className="edit-inline">
        <input
          id={id}
          type="text"
          list={listId}
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-err` : undefined}
          placeholder={single && value.length ? t("gameEdit.termReplace") : t("gameEdit.termAdd")}
          value={text}
          onChange={(e) => {
            const v = e.target.value;
            // Escolher uma sugestão da lista já seleciona.
            if (options.includes(v)) add(v);
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <datalist id={listId}>
          {options.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <button
          type="button"
          className="ge-plus"
          aria-label={t("gameEdit.termCreate", { field: label })}
          disabled={!text.trim()}
          onClick={() => add()}
        >
          +
        </button>
      </div>
    </div>
  );
}
