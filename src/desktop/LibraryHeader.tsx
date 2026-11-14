import { useRef, useState } from "react";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import Popover from "../ui/Popover";
import Filters from "./Filters";
import { useLibrary, type FlagFilter } from "./LibraryContext";
import { activeFilterCount, SORTS, sortValue } from "./library";

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button type="button" className="chip" aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
}

/** Título da biblioteca com a contagem, chips dos filtros mais usados, o painel Filtros e o chip Ordem. */
export default function LibraryHeader() {
  const t = useT();
  const lib = useLibrary();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const filtersRef = useRef<HTMLButtonElement>(null);
  const sortRef = useRef<HTMLButtonElement>(null);

  const f = lib.state.filters;
  const filterCount = activeFilterCount(f);
  const flags: FlagFilter[] = ["installed", "favorites"];
  if (lib.counts.needsConfirm > 0) flags.push("needsConfirm");
  const current = sortValue(lib.state.sort);

  return (
    <div className="library-header">
      <h1 className="library-title">
        {t("nav.library")}
        <span className="library-count">
          {t("library.count", { games: formatCount(lib.games.filter((g) => !g.hidden).length) })}
        </span>
      </h1>

      <div className="chips">
        <Chip active={filterCount === 0} onClick={lib.clearFilters}>
          {t("library.all")}
        </Chip>
        {flags.map((flag) => (
          <Chip key={flag} active={f[flag]} onClick={() => lib.toggleFlag(flag)}>
            {t(`filters.${flag}`)}
          </Chip>
        ))}

        <span className="chip-anchor">
          <button
            ref={filtersRef}
            type="button"
            className="chip"
            aria-expanded={filtersOpen}
            data-open={filtersOpen}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            {t("topbar.filters")}
            {filterCount > 0 ? ` ${filterCount}` : ""}
          </button>
          <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} anchorRef={filtersRef}>
            <Filters />
          </Popover>
        </span>

        <span className="chip-spacer" />

        <span className="chip-anchor">
          <button
            ref={sortRef}
            type="button"
            className="chip"
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            data-open={sortOpen}
            onClick={() => setSortOpen((o) => !o)}
          >
            {t("topbar.sortLabel")} {t(`sort.${current}`)}
          </button>
          <Popover
            open={sortOpen}
            onClose={() => setSortOpen(false)}
            anchorRef={sortRef}
            placement="bottom-end"
          >
            <div className="sort-menu" role="menu" aria-label={t("topbar.sortLabel")}>
              {SORTS.map((s) => (
                <button
                  key={sortValue(s)}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortValue(s) === current}
                  className="sort-item"
                  onClick={() => {
                    lib.setSort(s);
                    setSortOpen(false);
                    sortRef.current?.focus();
                  }}
                >
                  {t(`sort.${sortValue(s)}`)}
                </button>
              ))}
            </div>
          </Popover>
        </span>
      </div>
    </div>
  );
}
