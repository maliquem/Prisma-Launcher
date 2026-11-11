import { useEffect } from "react";
import { dismissLaunchTimeout, useActivity } from "../data/activity";
import { useT } from "../data/i18n";
import { ToastProvider, useToast } from "../ui/Toast";
import Filters from "./Filters";
import GridView from "./grid/GridView";
import Skeleton from "../ui/Skeleton";
import { LibraryProvider, useLibrary } from "./LibraryContext";
import StatusBar from "./StatusBar";
import TopBar from "./TopBar";
import "./shell.css";

/**
 * Área central: a Grade (Task 6); o Detalhe e a página do jogo vêm na Task 7.
 * No Detalhe, por enquanto só mostra o carregamento.
 */
function LibraryArea() {
  const t = useT();
  const lib = useLibrary();
  return (
    <main
      className="library-area"
      data-mode={lib.mode}
      aria-label={t("library.area")}
    >
      {lib.mode === "grid" ? (
        <GridView />
      ) : (
        lib.isLoading && <Skeleton height={120} />
      )}
    </main>
  );
}

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  );
}

function ShellInner() {
  const t = useT();
  const lib = useLibrary();
  const toast = useToast();
  const activity = useActivity();
  const { searchRef, openSettings, closeFilters, mode, filtersOpen } = lib;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isTyping(e.target)) return;
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "," && e.ctrlKey) {
        e.preventDefault();
        openSettings();
      } else if (e.key === "Escape" && mode === "detail" && filtersOpen) {
        closeFilters();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchRef, openSettings, closeFilters, mode, filtersOpen]);

  // Lançamento que passou do tempo sem o processo aparecer: avisa e limpa.
  const timedOut = activity.launchTimedOut;
  const games = lib.games;
  useEffect(() => {
    for (const id of timedOut) {
      const name = games.find((g) => g.id === id)?.name ?? "";
      toast.show(t("activity.launchTimedOut", { name }), { tone: "error" });
      dismissLaunchTimeout(id);
    }
  }, [timedOut, games, toast, t]);

  return (
    <div className="shell" data-mode={lib.mode}>
      <TopBar />
      <div className="shell-body">
        {lib.filtersOpen && (
          <Filters variant={lib.mode === "grid" ? "column" : "popover"} />
        )}
        <LibraryArea />
      </div>
      <StatusBar />
    </div>
  );
}

export default function Shell({
  onOpenSettings,
  onAddGame,
}: {
  onOpenSettings?: () => void;
  onAddGame?: () => void;
}) {
  return (
    <ToastProvider>
      <LibraryProvider onOpenSettings={onOpenSettings} onAddGame={onAddGame}>
        <ShellInner />
      </LibraryProvider>
    </ToastProvider>
  );
}
