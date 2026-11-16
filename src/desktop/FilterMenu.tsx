import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import Popover from "../ui/Popover";
import { normalize } from "./library";

export interface FilterOption {
  value: string;
  label: string;
  count: number;
}

/** Acima disso o menu ganha uma busca. */
export const SEARCH_FROM = 8;

/** Texto da pílula: "Gênero", "Gênero: JRPG" ou "Gênero: JRPG +1". */
export function pillText(label: string, options: readonly FilterOption[], selected: readonly string[]) {
  if (selected.length === 0) return label;
  const first = options.find((o) => o.value === selected[0])?.label ?? selected[0];
  return `${label}: ${first}${selected.length > 1 ? ` +${selected.length - 1}` : ""}`;
}

/**
 * Lista de um grupo de filtros: busca (acima de `SEARCH_FROM`), caixas com a contagem, "Só estes" e
 * "Limpar grupo". Teclado: setas, Home/End, Enter/Espaço marcam, letras vão para a busca (ou pulam
 * para a opção com essa inicial, sem busca).
 */
export function FilterList({
  label,
  options,
  selected,
  onChange,
  extra,
  autoFocus = false,
}: {
  label: string;
  options: readonly FilterOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  extra?: ReactNode;
  autoFocus?: boolean;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const hasSearch = options.length > SEARCH_FROM;
  const q = normalize(query.trim());
  const shown = q ? options.filter((o) => normalize(o.label).includes(q)) : options;

  const items = () => [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const focusAt = (i: number) => {
    const all = items();
    all[Math.max(0, Math.min(i, all.length - 1))]?.focus();
  };

  useEffect(() => {
    if (!autoFocus) return;
    if (hasSearch) searchRef.current?.focus();
    else focusAt(0);
    // Só ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (v: string) =>
    onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const inSearch = document.activeElement === searchRef.current;
    if (e.key === "ArrowDown") focusAt(inSearch ? 0 : i + 1);
    else if (e.key === "ArrowUp") {
      if (i <= 0 && hasSearch) searchRef.current?.focus();
      else focusAt(i - 1);
    } else if (inSearch || i < 0) return;
    else if (e.key === "Home") focusAt(0);
    else if (e.key === "End") focusAt(all.length - 1);
    else if (e.key === "Enter" || e.key === " ") toggle(all[i].dataset.value!);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (hasSearch) {
        setQuery((s) => s + e.key);
        searchRef.current?.focus();
      } else {
        const k = normalize(e.key);
        const next = [...all.slice(i + 1), ...all.slice(0, i + 1)].find((el) =>
          normalize(el.textContent ?? "").startsWith(k),
        );
        next?.focus();
      }
    } else return;
    e.preventDefault();
  };

  return (
    <div className="filter-menu" onKeyDown={onKeyDown}>
      {hasSearch && (
        <input
          ref={searchRef}
          className="filter-search"
          type="search"
          value={query}
          placeholder={t("filters.searchIn", { group: label })}
          aria-label={t("filters.searchIn", { group: label })}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {extra}
      <div ref={listRef} className="filter-options" role="listbox" aria-label={label} aria-multiselectable>
        {shown.map((o) => {
          const on = selected.includes(o.value);
          return (
            <div
              key={o.value}
              role="option"
              aria-selected={on}
              tabIndex={-1}
              data-value={o.value}
              className="filter-option tx-color"
              onClick={() => toggle(o.value)}
            >
              <i className="filter-box" aria-hidden />
              <span className="filter-name">{o.label}</span>
              <span className="filter-count">{formatCount(o.count)}</span>
            </div>
          );
        })}
        {shown.length === 0 && <p className="filter-none">{t("filters.none")}</p>}
      </div>
      {((q && shown.length > 0) || selected.length > 0) && (
        <div className="filter-foot">
          {q && shown.length > 0 && (
            <button type="button" className="filter-link" onClick={() => onChange(shown.map((o) => o.value))}>
              {t("filters.only")}
            </button>
          )}
          {selected.length > 0 && (
            <button type="button" className="filter-link" onClick={() => onChange([])}>
              {t("filters.clearGroup")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Pílula de um grupo de filtros com o menu dele. */
export default function FilterMenu(props: {
  label: string;
  options: readonly FilterOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <span className="chip-anchor">
      <button
        ref={ref}
        type="button"
        className="chip"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-pressed={props.selected.length > 0}
        data-open={open}
        onClick={() => setOpen((o) => !o)}
      >
        {pillText(props.label, props.options, props.selected)}
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref}>
        <FilterList {...props} autoFocus />
      </Popover>
    </span>
  );
}
