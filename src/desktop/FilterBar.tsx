import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useT } from "../data/i18n";
import { useCollections } from "../data/queries";
import { DUR, EASE_SMOOTH } from "../ui/motion";
import Popover from "../ui/Popover";
import FilterMenu, { FilterList, type FilterOption } from "./FilterMenu";
import { useLibrary, type FlagFilter } from "./LibraryContext";
import { activeFilterCount, SOURCES, type Filters } from "./library";
import { CloseIcon } from "../ui/icons";

interface Group {
  key: string;
  label: string;
  options: FilterOption[];
  selected: string[];
  set: (next: string[]) => void;
  extra?: ReactNode;
}

const FLAGS: FlagFilter[] = ["installed", "favorites", "hidden", "needsConfirm"];
const byLabel = (a: FilterOption, b: FilterOption) => a.label.localeCompare(b.label);

/** Os grupos do menu de filtros, só com as opções que têm jogo ou estão marcadas. */
export function useGroups(): Group[] {
  const t = useT();
  const lib = useLibrary();
  const collections = useCollections().data ?? [];
  const { counts } = lib;
  const f = lib.state.filters;
  const patch = (p: Partial<Filters>) => lib.patchFilters((x) => ({ ...x, ...p }));
  const keep = (sel: readonly string[]) => (o: FilterOption) => o.count > 0 || sel.includes(o.value);
  const fromCounts = (c: Record<string, number>, sel: string[]) =>
    Object.entries(c)
      .map(([value, count]) => ({ value, label: value, count }))
      .filter(keep(sel))
      .sort(byLabel);

  const flagsOn = FLAGS.filter((k) => f[k]);
  const collSel = f.collections.map(String);
  const groups: Group[] = [
    {
      key: "source",
      label: t("filters.source"),
      options: SOURCES.map((s) => ({ value: s, label: t(`source.${s}`), count: counts.sources[s] })).filter(
        keep(f.sources),
      ),
      selected: f.sources,
      set: (v) => patch({ sources: v as Filters["sources"] }),
    },
    {
      key: "platform",
      label: t("filters.platform"),
      options: fromCounts(counts.platforms, f.platforms),
      selected: f.platforms,
      set: (platforms) => patch({ platforms }),
    },
    {
      key: "genre",
      label: t("filters.genre"),
      options: fromCounts(counts.genres, f.genres),
      selected: f.genres,
      set: (genres) => patch({ genres }),
    },
    {
      key: "tags",
      label: t("filters.tags"),
      options: fromCounts(counts.tags, f.tags),
      selected: f.tags,
      set: (tags) => patch({ tags }),
      extra: (
        <div className="filter-mode" role="radiogroup" aria-label={t("filters.tagsMode")}>
          {(["any", "all"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={f.tagsMode === m}
              className="filter-mode-item tx-color"
              onClick={() => patch({ tagsMode: m })}
            >
              {t(`filters.tags_${m}`)}
            </button>
          ))}
        </div>
      ),
    },
    {
      key: "collections",
      label: t("filters.collections"),
      options: collections
        .map((c) => ({ value: String(c.id), label: c.name, count: counts.collections[c.id] ?? 0 }))
        .filter(keep(collSel)),
      selected: collSel,
      set: (v) => patch({ collections: v.map(Number) }),
    },
    {
      key: "state",
      label: t("filters.state"),
      options: FLAGS.map((k) => ({ value: k, label: t(`filters.${k}`), count: counts[k] })).filter(
        keep(flagsOn),
      ),
      selected: flagsOn,
      set: (v) => patch(Object.fromEntries(FLAGS.map((k) => [k, v.includes(k)]))),
    },
  ];
  return groups.filter((g) => g.options.length > 0);
}

/** Quantas linhas os filhos ocupam (pelo topo de cada um). */
function rowsOf(el: HTMLElement): number {
  return new Set([...el.children].map((c) => (c as HTMLElement).offsetTop)).size;
}

/**
 * Pílulas dos grupos de filtros. Na coluna do Detalhe (`side`), se passarem de duas linhas,
 * viram um botão "Filtros" com os grupos empilhados; as pílulas ficam escondidas, só para medir.
 */
export function FilterBar({ side = false }: { side?: boolean }) {
  const t = useT();
  const lib = useLibrary();
  const groups = useGroups();
  const pillsRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const labels = groups.map((g) => g.label + g.selected.join()).join("|");

  useLayoutEffect(() => {
    const el = pillsRef.current;
    if (!side || !el) return setCollapsed(false);
    const measure = () => setCollapsed(rowsOf(el) > 2);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [side, labels]);

  const n = activeFilterCount(lib.state.filters);
  return (
    <>
      <div
        ref={pillsRef}
        className="filter-pills"
        data-measure={collapsed || undefined}
        aria-hidden={collapsed || undefined}
        inert={collapsed || undefined}
      >
        {groups.map(({ key, set, ...g }) => (
          <FilterMenu key={key} {...g} onChange={set} />
        ))}
      </div>
      {collapsed && (
        <span className="chip-anchor">
          <button
            ref={btnRef}
            type="button"
            className="chip"
            aria-expanded={open}
            data-open={open}
            onClick={() => setOpen((o) => !o)}
          >
            {t("topbar.filters")}
            {n > 0 ? ` ${n}` : ""}
          </button>
          <Popover open={open} onClose={() => setOpen(false)} anchorRef={btnRef}>
            <div className="filter-stack" role="group" aria-label={t("filters.title")}>
              {groups.map(({ key, set, ...g }) => (
                <section key={key}>
                  <h3>{g.label}</h3>
                  <FilterList {...g} onChange={set} />
                </section>
              ))}
            </div>
          </Popover>
        </span>
      )}
    </>
  );
}

/** Fileira dos filtros ativos, um chip removível por valor, e "Limpar tudo". */
export function ActiveFilters() {
  const t = useT();
  const lib = useLibrary();
  const groups = useGroups();
  const chips = groups.flatMap((g) =>
    g.selected.map((v) => {
      const label = g.options.find((o) => o.value === v)?.label ?? v;
      return { id: `${g.key}:${v}`, text: `${g.label}: ${label}`, remove: () => g.set(g.selected.filter((x) => x !== v)) };
    }),
  );
  const pop = {
    layout: "position" as const,
    initial: { opacity: 0, scale: 0.94 },
    animate: { opacity: 1, scale: 1, transition: { duration: DUR.enter, ease: EASE_SMOOTH } },
    exit: { opacity: 0, scale: 0.94, transition: { duration: DUR.exit, ease: EASE_SMOOTH } },
  };
  return (
    <div className="active-filters" aria-live="polite">
      <AnimatePresence initial={false} mode="popLayout">
        {chips.map((c) => (
          <motion.button
            key={c.id}
            {...pop}
            type="button"
            className="active-chip"
            aria-label={t("filters.remove", { name: c.text })}
            onClick={c.remove}
          >
            {c.text} <CloseIcon />
          </motion.button>
        ))}
        {chips.length > 0 && (
          <motion.button key="clear" {...pop} type="button" className="filter-link" onClick={lib.clearFilters}>
            {t("filters.clear")}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
