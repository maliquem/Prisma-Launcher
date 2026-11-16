import { useState } from "react";
import { motion } from "motion/react";
import { useT } from "../data/i18n";
import { GameColorScope } from "../data/theme";
import { useChromePalette, useLibrary } from "./LibraryContext";
import { activeNav, DEFAULT_SORT, navTarget, type NavItem } from "./library";
import Button from "../ui/Button";
import Segmented from "../ui/Segmented";
import { DUR, EASE_SMOOTH } from "../ui/motion";

const NAV: NavItem[] = ["library", "recent", "favorites"];
// shortcut: a ordem não é gravada, então a "ordem salva" é a padrão; trocar quando houver preferência de ordem.
const SAVED_SORT = DEFAULT_SORT;


function GearIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" />
    </svg>
  );
}

function PrismIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <path d="M9 2 16 15H2Z" strokeLinejoin="round" />
      <path d="M9 2v13" opacity="0.55" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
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

export default function TopBar({
  settingsOpen = false,
  onCloseSettings,
}: {
  settingsOpen?: boolean;
  /** As abas também saem das Configurações. */
  onCloseSettings?: () => void;
}) {
  const t = useT();
  const lib = useLibrary();
  const [searchFocused, setSearchFocused] = useState(false);
  const palette = useChromePalette();

  const current = settingsOpen ? null : activeNav(lib.state, SAVED_SORT);
  const searchOpen = searchFocused || lib.state.search !== "";

  function go(item: NavItem) {
    if (settingsOpen) onCloseSettings?.();
    if (lib.state.advanced) lib.closeAdvanced();
    const target = navTarget(item, SAVED_SORT, lib.state.sort);
    lib.clearFilters();
    if (target.filters.favorites) lib.toggleFlag("favorites");
    lib.setSort(target.sort);
  }

  return (
    <GameColorScope palette={palette}>
      <header className="topbar">
        <span className="brand">
          <PrismIcon />
          {t("nav.brand")}
        </span>

        <nav className="topnav" aria-label={t("nav.label")}>
          {NAV.map((item) => (
            <button
              key={item}
              type="button"
              className="topnav-item"
              aria-current={current === item ? "page" : undefined}
              onClick={() => go(item)}
            >
              {t(`nav.${item}`)}
              {current === item && (
                <motion.span
                  layoutId="topnav-underline"
                  className="topnav-underline"
                  aria-hidden
                  transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
                />
              )}
            </button>
          ))}
        </nav>

        <div className="topbar-spacer" />

        <label
          className="search"
          data-open={searchOpen}
          title={`${t("topbar.search")} (/)`}
          onFocus={() => setSearchFocused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setSearchFocused(false);
          }}
        >
          <span className="search-bg" aria-hidden />
          <input
            ref={lib.searchRef}
            type="text"
            value={lib.state.search}
            placeholder={t("topbar.search")}
            aria-label={t("topbar.searchLabel")}
            spellCheck={false}
            onChange={(e) => lib.setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              if (lib.state.search) lib.setSearch("");
              else e.currentTarget.blur();
            }}
          />
          <button
            type="button"
            className="search-adv tx-color"
            aria-label={t("advanced.title")}
            title={t("advanced.title")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => lib.openAdvanced()}
          >
            <SearchIcon />
            <span aria-hidden>+</span>
          </button>
          <span className="search-icon">
            <SearchIcon />
          </span>
        </label>

        <Segmented
          label={t("topbar.mode.label")}
          value={lib.mode}
          onChange={lib.setMode}
          options={[
            { value: "grid", label: t("topbar.mode.grid") },
            { value: "detail", label: t("topbar.mode.detail") },
          ]}
        />

        <Button
          variant="icon"
          className="icon-button tx-color"
          aria-label={t("topbar.add")}
          title={t("topbar.add")}
          onClick={lib.addGame}
        >
          <PlusIcon />
        </Button>
        <Button
          variant="icon"
          className="icon-button tx-color"
          aria-label={t("topbar.settings")}
          title={`${t("topbar.settings")} (Ctrl+,)`}
          onClick={lib.openSettings}
        >
          <GearIcon />
        </Button>
      </header>
    </GameColorScope>
  );
}
