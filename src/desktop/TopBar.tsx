import { motion } from "motion/react";
import { useT } from "../data/i18n";
import { useScreenMode } from "../data/screenMode";
import { GameColorScope } from "../data/theme";
import { useChromePalette, useLibrary, useLibrarySearch } from "./LibraryContext";
import { activeNav, navTarget, type NavItem } from "./library";
import Button from "../ui/Button";
import { GearIcon, PlusIcon, PrismaMark } from "../ui/icons";
import { NavIcon } from "../ui/NavIcon";
import { FriendsNavButton } from "./friends/FriendsNav";
import Segmented from "../ui/Segmented";
import { DUR, EASE_SMOOTH } from "../ui/motion";
import WindowControls from "../ui/WindowControls";

const NAV: NavItem[] = ["library", "recent", "favorites"];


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

/** Caixa de busca isolada para digitação não re-renderizar a barra inteira nem a biblioteca. */
function TopBarSearch({ page, onPage }: { page: ShellPage; onPage?: (p: ShellPage) => void }) {
  const t = useT();
  const lib = useLibrary();
  const [search, setSearch] = useLibrarySearch();
  return (
    <label className="search" title={`${t("topbar.search")} (/, Ctrl+F)`}>
      <span className="search-bg" aria-hidden />
      <input
        ref={lib.searchRef}
        type="text"
        value={search}
        placeholder={t("topbar.search")}
        aria-label={t("topbar.searchLabel")}
        spellCheck={false}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          if (search) setSearch("");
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
  );
}

/** Tela do miolo: biblioteca (com as abas de filtro), Configurações, Conquistas ou Sessões. */
export type ShellPage = "library" | "settings" | "achievements" | "sessions" | "saves";

export default function TopBar({
  page = "library",
  onPage,
  onOpenFriends,
}: {
  page?: ShellPage;
  /** As abas também saem das Configurações e da aba Conquistas. */
  onPage?: (p: ShellPage) => void;
  /** Abre a janela de Amigos (a tela atual fica como está). */
  onOpenFriends?: () => void;
}) {
  const t = useT();
  const lib = useLibrary();
  const palette = useChromePalette();
  const screen = useScreenMode();

  const current = page !== "library" ? null : activeNav(lib.state, lib.savedSort);

  /** Todo botão que leva a outra tela sai da atual: Configurações, Busca avançada e página do jogo. */
  function leave() {
    if (page !== "library") onPage?.("library");
    if (lib.state.advanced) lib.closeAdvanced();
    if (lib.state.pageOpen) lib.closePage();
  }

  function go(item: NavItem) {
    leave();
    const target = navTarget(item, lib.savedSort, lib.state.sort);
    lib.clearFilters();
    if (target.filters.favorites) lib.toggleFlag("favorites");
    lib.setSort(target.sort, false);
  }

  return (
    <GameColorScope palette={palette}>
      {/* Sem a moldura do Windows, esta barra é a da janela: arrasta pelo vazio, duplo clique maximiza. */}
      <header className="topbar" data-tauri-drag-region>
        <span className="brand" data-tauri-drag-region>
          <PrismaMark />
          <span className="brand-text">{t("nav.brand")}</span>
        </span>

        <nav className="topnav" aria-label={t("nav.label")}>
          {NAV.map((item) => (
            <button
              key={item}
              type="button"
              className="topnav-item"
              aria-current={current === item ? "page" : undefined}
              title={t(`nav.${item}`)}
              onClick={() => go(item)}
            >
              <NavIcon name={item} />
              <span className="topnav-label">{t(`nav.${item}`)}</span>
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
          {(["achievements", "sessions", "saves"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              className="topnav-item"
              aria-current={page === tab ? "page" : undefined}
              title={t(`nav.${tab}`)}
              onClick={() => {
                leave();
                onPage?.(tab);
              }}
            >
              <NavIcon name={tab} />
              <span className="topnav-label">{t(`nav.${tab}`)}</span>
              {page === tab && (
                <motion.span
                  layoutId="topnav-underline"
                  className="topnav-underline"
                  aria-hidden
                  transition={{ duration: DUR.fast, ease: EASE_SMOOTH }}
                />
              )}
            </button>
          ))}
          {onOpenFriends && (
            <FriendsNavButton onClick={onOpenFriends} />
          )}
        </nav>

        <div className="topbar-spacer" data-tauri-drag-region />

        <TopBarSearch page={page} onPage={onPage} />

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
          <PlusIcon size={16} />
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
          <GearIcon size={16} />
        </Button>
        <WindowControls className="topbar-win" />
      </header>
    </GameColorScope>
  );
}
