import { useState } from "react";
import { formatCount } from "../data/format";
import { useT } from "../data/i18n";
import { useLibrary } from "./LibraryContext";
import { activeFilterCount, type Sort } from "./library";
import Corners, { CornerButton } from "../ui/Corners";
import Readout from "../ui/Readout";

const SORTS: Sort[] = [
  { key: "last_played", dir: "desc" },
  { key: "last_played", dir: "asc" },
  { key: "name", dir: "asc" },
  { key: "name", dir: "desc" },
  { key: "playtime", dir: "desc" },
  { key: "playtime", dir: "asc" },
];

const sortValue = (s: Sort) => `${s.key}_${s.dir}`;

function GearIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

export default function TopBar() {
  const t = useT();
  const lib = useLibrary();
  const [searchFocused, setSearchFocused] = useState(false);

  const installed = lib.games.filter((g) => g.installed).length;
  const filterCount = activeFilterCount(lib.state.filters);

  return (
    <header className="topbar">
      <span className="topbar-name mono">{t("app.name")}</span>

      <div className="segmented mono" role="group" aria-label={t("topbar.mode.label")}>
        {(["grid", "detail"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="tx-color"
            aria-pressed={lib.mode === m}
            data-active={lib.mode === m}
            onClick={() => lib.setMode(m)}
          >
            {t(`topbar.mode.${m}`)}
          </button>
        ))}
      </div>

      <label className="search mono">
        <input
          ref={lib.searchRef}
          type="text"
          value={lib.state.search}
          placeholder={t("topbar.search")}
          aria-label={t("topbar.searchLabel")}
          spellCheck={false}
          onChange={(e) => lib.setSearch(e.target.value)}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            if (lib.state.search) lib.setSearch("");
            else e.currentTarget.blur();
          }}
        />
        {!searchFocused && <kbd className="search-key">/</kbd>}
        {searchFocused && <Corners size={6} />}
      </label>

      <CornerButton
        className="topbar-button mono tx-color"
        aria-pressed={lib.filtersOpen}
        data-active={lib.filtersOpen}
        onClick={lib.toggleFilters}
      >
        {t("topbar.filters")}
        {filterCount > 0 ? ` ${filterCount}` : ""}
      </CornerButton>

      <div className="topbar-spacer" />

      <Readout>
        {t("topbar.count", {
          games: formatCount(lib.games.filter((g) => !g.hidden).length),
          installed: formatCount(installed),
        })}
      </Readout>

      <label className="sort mono">
        <span>{t("topbar.sortLabel")}</span>
        <select
          value={sortValue(lib.state.sort)}
          onChange={(e) => {
            const next = SORTS.find((s) => sortValue(s) === e.target.value);
            if (next) lib.setSort(next);
          }}
        >
          {SORTS.map((s) => (
            <option key={sortValue(s)} value={sortValue(s)}>
              {t(`sort.${sortValue(s)}`)}
            </option>
          ))}
        </select>
      </label>

      <CornerButton
        className="icon-button tx-color"
        aria-label={t("topbar.add")}
        title={t("topbar.add")}
        onClick={lib.addGame}
      >
        <PlusIcon />
      </CornerButton>
      <CornerButton
        className="icon-button tx-color"
        aria-label={t("topbar.settings")}
        title={`${t("topbar.settings")} (Ctrl+,)`}
        onClick={lib.openSettings}
      >
        <GearIcon />
      </CornerButton>
    </header>
  );
}
