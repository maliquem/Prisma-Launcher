import { motion } from "motion/react";
import { useT } from "../data/i18n";
import { useScreenMode } from "../data/screenMode";
import { GameColorScope } from "../data/theme";
import { useChromePalette, useLibrary } from "./LibraryContext";
import { activeNav, DEFAULT_SORT, navTarget, type NavItem } from "./library";
import Button from "../ui/Button";
import { FriendsNavButton } from "./friends/FriendsNav";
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

function TvIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="M2 5V2.5h3M11 2.5h3V5M14 11v2.5h-3M5 13.5H2V11" />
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

/** Tela do miolo: biblioteca (com as abas de filtro), Configurações ou a aba Conquistas. */
export type ShellPage = "library" | "settings" | "achievements" | "friends";

export default function TopBar({
  page = "library",
  onPage,
}: {
  page?: ShellPage;
  /** As abas também saem das Configurações e da aba Conquistas. */
  onPage?: (p: ShellPage) => void;
}) {
  const t = useT();
  const lib = useLibrary();
  const palette = useChromePalette();
  const screen = useScreenMode();

  const current = page !== "library" ? null : activeNav(lib.state, SAVED_SORT);

  /** Todo botão que leva a outra tela sai da atual: Configurações, Busca avançada e página do jogo. */
  function leave() {
    if (page !== "library") onPage?.("library");
    if (lib.state.advanced) lib.closeAdvanced();
    if (lib.state.pageOpen) lib.closePage();
  }

  function go(item: NavItem) {
    leave();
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
          <button
            type="button"
            className="topnav-item"
            aria-current={page === "achievements" ? "page" : undefined}
            onClick={() => {
              leave();
              onPage?.("achievements");
            }}
          >
            {t("nav.achievements")}
            {page === "achievements" && (
              <motion.span
                layoutId="topnav-underline"
                className="topnav-underline"
                aria-hidden
                transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
              />
            )}
          </button>
          {onPage && (
            <FriendsNavButton
              active={page === "friends"}
              onClick={() => {
                leave();
                onPage("friends");
              }}
            />
          )}
        </nav>

        <div className="topbar-spacer" />

        <label className="search" title={`${t("topbar.search")} (/)`}>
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
            onClick={() => {
              if (page !== "library") onPage?.("library");
              lib.openAdvanced();
            }}
          >
            <SearchIcon />
            <span aria-hidden>+</span>
          </button>
        </label>

        <Segmented
          label={t("topbar.mode.label")}
          value={lib.mode}
          onChange={(m) => {
            leave();
            lib.setMode(m);
          }}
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
          aria-label={t("tv.enter")}
          title={t("tv.enter")}
          onClick={() => void screen.enter()}
        >
          <TvIcon />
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
